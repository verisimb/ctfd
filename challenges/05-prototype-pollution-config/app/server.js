const http = require("node:http");
const vm = require("node:vm");

const PORT = Number(process.env.PORT) || 8000;
const FLAG = process.env.FLAG || "<conceptual_placeholder>";
const MAX_BODY_BYTES = 16 * 1024;

const PREFS_SCRIPT = new vm.Script(`
  (() => {
    const isContainer = (v) =>
      v !== null && (typeof v === "object" || typeof v === "function") && !Array.isArray(v);

    function merge(target, source) {
      for (const key of Object.keys(source)) {
        if (isContainer(source[key])) {
          if (!isContainer(target[key])) {
            target[key] = {};
          }
          merge(target[key], source[key]);
        } else {
          target[key] = source[key];
        }
      }
      return target;
    }

    const input = JSON.parse(rawBody);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Expected JSON object");
    }

    const defaults = { theme: "dark", layout: "grid" };
    const config = merge(defaults, input);
    const isAdmin = ({}).isAdmin === true;

    return JSON.stringify({
      theme: String(config.theme),
      layout: String(config.layout),
      isAdmin,
    });
  })()
`);

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", (err) => reject(err));
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

const PORTAL_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Developer Settings</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; background: #0f172a; color: #e2e8f0; }
    h1 { font-size: 1.5rem; margin-bottom: 0.4rem; }
    p { color: #94a3b8; line-height: 1.5; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; color: #38bdf8; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 16px; margin-top: 16px; }
    textarea, pre { width: 100%; box-sizing: border-box; background: #020617; color: #e2e8f0; border: 1px solid #334155; border-radius: 6px; padding: 10px; font-family: ui-monospace, monospace; font-size: 0.85rem; }
    textarea { min-height: 120px; margin-top: 8px; }
    button { margin-top: 12px; background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 9px 14px; cursor: pointer; font-size: 0.9rem; }
    button:hover { background: #1d4ed8; }
    pre { min-height: 80px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <h1>Developer Preferences</h1>
  <p>Edit your workspace JSON preferences and render the server-side configuration via <code>POST /api/preferences</code>.</p>
  <div class="card">
    <label for="prefs-input"><strong>Preferences JSON</strong></label>
    <textarea id="prefs-input">{
  "theme": "dark",
  "layout": "grid"
}</textarea>
    <button id="btn-save">Save &amp; Render</button>
  </div>
  <div class="card">
    <strong>Rendered Config</strong>
    <pre id="output">Ready.</pre>
  </div>
  <script>
    const inputEl = document.getElementById("prefs-input");
    const outEl = document.getElementById("output");

    document.getElementById("btn-save").addEventListener("click", async () => {
      const r = await fetch("/api/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: inputEl.value,
      });
      const text = await r.text();
      outEl.textContent = "POST /api/preferences -> " + r.status + "\\n" + text;
    });
  </script>
</body>
</html>
`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(PORTAL_HTML),
    });
    return res.end(PORTAL_HTML);
  }

  if (req.method === "POST" && url.pathname === "/api/preferences") {
    let rawBody;
    try {
      rawBody = await readRawBody(req);
    } catch (err) {
      return sendJson(res, err.status || 400, { error: err.message });
    }

    let result;
    try {
      const context = vm.createContext({ rawBody });
      const rawResult = PREFS_SCRIPT.runInContext(context, { timeout: 200 });
      result = JSON.parse(rawResult);
    } catch {
      return sendJson(res, 400, { error: "Invalid JSON preferences payload" });
    }

    if (result.isAdmin) {
      return sendJson(res, 200, {
        theme: result.theme,
        layout: result.layout,
        role: "admin",
        flag: FLAG,
      });
    }

    return sendJson(res, 200, {
      theme: result.theme,
      layout: result.layout,
      role: "user",
    });
  }

  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`prototype-pollution-config listening on 0.0.0.0:${PORT}`);
});
