import json
import os
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8000"))
INTERNAL_PORT = int(os.environ.get("INTERNAL_PORT", "9000"))
FLAG = os.environ.get("FLAG", "<conceptual_placeholder>")
MAX_BODY_BYTES = 65536


def send_json(handler: BaseHTTPRequestHandler, status: int, payload: dict) -> None:
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def validate_preview_url(url: str) -> str | None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        return "only http and https URLs are supported"
    if parsed.hostname.lower() in ("localhost", "127.0.0.1"):
        return "blocked internal host"
    return None


INDEX_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Link Preview Service</title>
  <style>
    :root { color-scheme: light; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #f5f7fa; color: #161b22; }
    .wrap { max-width: 780px; margin: 40px auto; padding: 0 20px; }
    .card { background: #fff; border: 1px solid #d0d7de; border-radius: 10px; padding: 20px; margin-bottom: 18px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .muted { color: #57606a; font-size: 14px; margin-bottom: 14px; }
    .row { display: flex; gap: 10px; }
    input { flex: 1; border: 1px solid #d0d7de; border-radius: 6px; padding: 9px 12px; font-size: 14px; }
    button { background: #0969da; color: #fff; border: 0; border-radius: 6px; padding: 9px 16px; font-size: 14px; cursor: pointer; }
    pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 12px; white-space: pre-wrap; word-break: break-word; font-size: 13px; margin: 14px 0 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Webhook &amp; Link Preview Tester</h1>
      <div class="muted">Enter an external HTTP or HTTPS URL to inspect the response snippet.</div>
      <form id="preview-form" class="row">
        <input id="url-input" type="text" placeholder="https://example.com" required>
        <button type="submit">Fetch Preview</button>
      </form>
      <pre id="result">Waiting for URL...</pre>
    </div>
  </div>
  <script>
    const form = document.getElementById("preview-form");
    const input = document.getElementById("url-input");
    const result = document.getElementById("result");

    form.onsubmit = async (e) => {
      e.preventDefault();
      result.textContent = "Fetching...";
      try {
        const res = await fetch("/api/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: input.value.trim() }),
        });
        const data = await res.json();
        result.textContent = "HTTP " + res.status + "\\n" + JSON.stringify(data, null, 2);
      } catch (err) {
        result.textContent = "Request failed: " + err;
      }
    };
  </script>
</body>
</html>
"""


class InternalMetadataHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def do_GET(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path == "/internal/secret":
            send_json(self, 200, {"service": "internal-metadata", "flag": FLAG})
            return
        send_json(self, 404, {"error": "not found"})


class PreviewHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def do_GET(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path == "/health":
            send_json(self, 200, {"ok": True})
            return
        if path == "/":
            body = INDEX_HTML.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        send_json(self, 404, {"error": "not found"})

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path != "/api/preview":
            send_json(self, 404, {"error": "not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            send_json(self, 400, {"error": "invalid content-length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            send_json(self, 400, {"error": "invalid request body size"})
            return

        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            send_json(self, 400, {"error": "invalid json"})
            return

        url = payload.get("url") if isinstance(payload, dict) else None
        if not isinstance(url, str) or not url.strip():
            send_json(self, 400, {"error": "url is required"})
            return

        rejection = validate_preview_url(url.strip())
        if rejection:
            status = 403 if rejection == "blocked internal host" else 400
            send_json(self, status, {"error": rejection})
            return

        req = urllib.request.Request(
            url.strip(),
            headers={"User-Agent": "LinkPreview/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=3) as resp:
                text = resp.read(2000).decode("utf-8", errors="replace")
                send_json(self, 200, {"status": resp.status, "body": text[:2000]})
        except urllib.error.HTTPError as err:
            text = err.read(2000).decode("utf-8", errors="replace")
            send_json(self, 200, {"status": err.code, "body": text[:2000]})
        except (urllib.error.URLError, OSError, ValueError) as exc:
            send_json(self, 502, {"error": f"fetch failed: {exc}"})


def start_internal_server() -> ThreadingHTTPServer:
    internal = ThreadingHTTPServer(("127.0.0.1", INTERNAL_PORT), InternalMetadataHandler)
    thread = threading.Thread(target=internal.serve_forever, daemon=True)
    thread.start()
    return internal


if __name__ == "__main__":
    start_internal_server()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), PreviewHandler)
    print(f"Listening on 0.0.0.0:{PORT} (internal 127.0.0.1:{INTERNAL_PORT})", flush=True)
    server.serve_forever()
