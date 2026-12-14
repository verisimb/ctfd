import base64
import hashlib
import hmac
import json
import os
import sqlite3
import threading
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("PORT", "8000"))
FLAG = os.environ.get("FLAG", "<conceptual_placeholder>")
SESSION_SECRET = (
    os.environ.get("SESSION_SECRET", "").encode("utf-8") or os.urandom(32)
)


def init_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    with conn:
        conn.execute(
            "CREATE TABLE tenants (id INTEGER PRIMARY KEY, org TEXT NOT NULL)"
        )
        conn.execute(
            "CREATE TABLE artifacts ("
            "id INTEGER PRIMARY KEY, "
            "tenant_id INTEGER NOT NULL, "
            "title TEXT NOT NULL, "
            "content TEXT NOT NULL)"
        )
        conn.executemany(
            "INSERT INTO tenants (id, org) VALUES (?, ?)",
            [(101, "acme-dev"), (1, "platform-ops")],
        )
        conn.executemany(
            "INSERT INTO artifacts (id, tenant_id, title, content) VALUES (?, ?, ?, ?)",
            [
                (
                    1041,
                    101,
                    "CI Pipeline Summary",
                    "Build #884 passed on main. Unit suite: 142/142 passed. Digest: sha256:9f82a1c4.",
                ),
                (
                    1042,
                    101,
                    "Release Checklist",
                    "Release v2.4.1 staging verification complete. Pending change-board approval.",
                ),
                (
                    1001,
                    1,
                    "Root Signing Audit",
                    f"Root KMS rotation audit record. Signing verification token: {FLAG}",
                ),
            ],
        )
    return conn


DB_LOCK = threading.Lock()
DB = init_db()


def sign_session(payload: dict) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(SESSION_SECRET, encoded.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def verify_session(token: str) -> dict | None:
    if "." not in token:
        return None
    encoded, sig = token.rsplit(".", 1)
    expected = hmac.new(
        SESSION_SECRET, encoded.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    padding = "=" * (-len(encoded) % 4)
    try:
        data = base64.urlsafe_b64decode(encoded + padding)
        parsed = json.loads(data.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(parsed, dict) or not isinstance(parsed.get("tenant_id"), int):
        return None
    return parsed


INDEX_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BuildVault Portal</title>
  <style>
    :root { color-scheme: light; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #f5f7fa; color: #161b22; }
    .wrap { max-width: 820px; margin: 40px auto; padding: 0 20px; }
    .card { background: #fff; border: 1px solid #d0d7de; border-radius: 10px; padding: 20px; margin-bottom: 18px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    h2 { margin: 0 0 12px; font-size: 16px; }
    .muted { color: #57606a; font-size: 14px; }
    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    button { background: #0969da; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; font-size: 14px; cursor: pointer; }
    button.secondary { background: #eaeef2; color: #24292f; }
    input { border: 1px solid #d0d7de; border-radius: 6px; padding: 8px 10px; font-size: 14px; width: 140px; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid #eaeef2; }
    li:last-child { border-bottom: 0; }
    pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 12px; white-space: pre-wrap; font-size: 13px; margin: 12px 0 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>BuildVault Multi-Tenant Portal</h1>
      <div class="muted" id="session-status">Not signed in.</div>
      <div class="row" style="margin-top: 12px;">
        <button id="login-btn" type="button">Sign in as acme-dev demo user</button>
        <button id="refresh-btn" class="secondary" type="button">Load Tenant Artifacts</button>
      </div>
    </div>

    <div class="card">
      <h2>Tenant Artifacts</h2>
      <ul id="artifact-list"><li class="muted">Sign in to list your organization's artifacts.</li></ul>
    </div>

    <div class="card">
      <h2>Inspect Artifact</h2>
      <form id="inspect-form" class="row">
        <input id="artifact-id" type="number" placeholder="Artifact ID" required>
        <button type="submit">Fetch Artifact</button>
      </form>
      <pre id="artifact-detail">Select an artifact or enter an ID.</pre>
    </div>
  </div>
  <script>
    const statusEl = document.getElementById("session-status");
    const listEl = document.getElementById("artifact-list");
    const detailEl = document.getElementById("artifact-detail");
    const idInput = document.getElementById("artifact-id");

    async function loadArtifacts() {
      const res = await fetch("/api/artifacts");
      if (!res.ok) {
        statusEl.textContent = "Not signed in (HTTP " + res.status + ").";
        listEl.innerHTML = '<li class="muted">Sign in to list your organization\\'s artifacts.</li>';
        return;
      }
      const data = await res.json();
      statusEl.textContent = "Signed in as org " + data.org + " (tenant " + data.tenant_id + ")";
      listEl.innerHTML = "";
      for (const item of data.artifacts) {
        const li = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = "#" + item.id + " — " + item.title;
        const btn = document.createElement("button");
        btn.className = "secondary";
        btn.type = "button";
        btn.textContent = "Inspect";
        btn.onclick = () => fetchArtifact(item.id);
        li.appendChild(label);
        li.appendChild(btn);
        listEl.appendChild(li);
      }
    }

    async function fetchArtifact(id) {
      idInput.value = id;
      const res = await fetch("/api/artifact?id=" + encodeURIComponent(id));
      const data = await res.json();
      detailEl.textContent = JSON.stringify(data, null, 2);
    }

    document.getElementById("login-btn").onclick = async () => {
      const res = await fetch("/api/login", { method: "POST" });
      if (res.ok) {
        await loadArtifacts();
      }
    };
    document.getElementById("refresh-btn").onclick = loadArtifacts;
    document.getElementById("inspect-form").onsubmit = async (e) => {
      e.preventDefault();
      if (idInput.value) await fetchArtifact(idInput.value);
    };
    loadArtifacts();
  </script>
</body>
</html>
"""


class PortalHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_html(self, status: int, html: str) -> None:
        body = html.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _drain_body(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length > 0:
            self.rfile.read(min(length, 65536))

    def _current_session(self) -> dict | None:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        cookie = SimpleCookie()
        try:
            cookie.load(raw_cookie)
        except Exception:
            return None
        morsel = cookie.get("session")
        if not morsel:
            return None
        return verify_session(morsel.value)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/":
            self._send_html(200, INDEX_HTML)
            return

        if parsed.path == "/api/artifacts":
            session = self._current_session()
            if not session:
                self._send_json(401, {"error": "authentication required"})
                return
            with DB_LOCK:
                rows = DB.execute(
                    "SELECT id, tenant_id, title FROM artifacts WHERE tenant_id = ? ORDER BY id",
                    (session["tenant_id"],),
                ).fetchall()
            self._send_json(
                200,
                {
                    "tenant_id": session["tenant_id"],
                    "org": session.get("org", ""),
                    "artifacts": [dict(row) for row in rows],
                },
            )
            return

        if parsed.path == "/api/artifact":
            session = self._current_session()
            if not session:
                self._send_json(401, {"error": "authentication required"})
                return
            query = parse_qs(parsed.query)
            raw_id = query.get("id", [""])[0]
            try:
                artifact_id = int(raw_id)
            except ValueError:
                self._send_json(400, {"error": "invalid artifact id"})
                return
            with DB_LOCK:
                row = DB.execute(
                    "SELECT id, tenant_id, title, content FROM artifacts WHERE id = ?",
                    (artifact_id,),
                ).fetchone()
            if row is None:
                self._send_json(404, {"error": "artifact not found"})
                return
            self._send_json(200, dict(row))
            return

        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        self._drain_body()
        if parsed.path == "/api/login":
            session_data = {"tenant_id": 101, "org": "acme-dev", "user": "dev"}
            token = sign_session(session_data)
            body = json.dumps({"ok": True, **session_data}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header(
                "Set-Cookie",
                f"session={token}; HttpOnly; Path=/; SameSite=Lax",
            )
            self.end_headers()
            self.wfile.write(body)
            return

        self._send_json(404, {"error": "not found"})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), PortalHandler)
    print(f"Listening on 0.0.0.0:{PORT}", flush=True)
    server.serve_forever()
