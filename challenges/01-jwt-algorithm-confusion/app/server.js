const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 8000;
const FLAG = process.env.FLAG || "<conceptual_placeholder>";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function b64urlEncode(input) {
  return Buffer.from(input).toString("base64url");
}

function b64urlDecodeJson(segment) {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}

function signGuestToken() {
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    sub: "dev",
    role: "guest",
    iat: Math.floor(Date.now() / 1000),
  };
  const signingInput = `${b64urlEncode(JSON.stringify(header))}.${b64urlEncode(JSON.stringify(payload))}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey);
  return `${signingInput}.${signature.toString("base64url")}`;
}

function verifyToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { ok: false, status: 401, error: "Malformed JWT" };
  }

  let header;
  let payload;
  try {
    header = b64urlDecodeJson(parts[0]);
    payload = b64urlDecodeJson(parts[1]);
  } catch {
    return { ok: false, status: 401, error: "Invalid JWT encoding" };
  }

  if (!header || typeof header !== "object" || !payload || typeof payload !== "object") {
    return { ok: false, status: 401, error: "Invalid JWT structure" };
  }

  const signingInput = `${parts[0]}.${parts[1]}`;
  const signature = Buffer.from(parts[2], "base64url");

  let verified = false;
  if (header.alg === "RS256") {
    verified = crypto.verify("RSA-SHA256", Buffer.from(signingInput), publicKey, signature);
  } else if (header.alg === "HS256") {
    const expected = crypto.createHmac("sha256", publicKey).update(signingInput).digest();
    verified =
      signature.length === expected.length && crypto.timingSafeEqual(signature, expected);
  } else {
    return { ok: false, status: 401, error: "Unsupported algorithm" };
  }

  if (!verified) {
    return { ok: false, status: 401, error: "Invalid token signature" };
  }

  if (payload.role !== "admin") {
    return { ok: false, status: 403, error: "Admin role required" };
  }

  return { ok: true, payload };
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
  <title>API Gateway Developer Portal</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; background: #0f172a; color: #e2e8f0; }
    h1 { font-size: 1.5rem; margin-bottom: 0.4rem; }
    p, li { color: #94a3b8; line-height: 1.5; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; color: #38bdf8; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 16px; margin-top: 16px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; cursor: pointer; font-size: 0.9rem; }
    button:hover { background: #1d4ed8; }
    textarea, pre { width: 100%; box-sizing: border-box; background: #020617; color: #e2e8f0; border: 1px solid #334155; border-radius: 6px; padding: 10px; font-family: ui-monospace, monospace; font-size: 0.85rem; }
    textarea { min-height: 68px; margin-top: 10px; }
    pre { min-height: 90px; white-space: pre-wrap; word-break: break-all; }
  </style>
</head>
<body>
  <h1>Stateless API Gateway</h1>
  <p>Developer portal for inspecting gateway token issuance and verification endpoints.</p>
  <div class="card">
    <strong>Available routes</strong>
    <ul>
      <li><code>GET /public-key</code> returns the RSA SPKI public key in PEM format.</li>
      <li><code>GET /api/token</code> or <code>POST /api/token</code> issues an RS256 guest JWT.</li>
      <li><code>GET /api/admin</code> requires <code>Authorization: Bearer &lt;token&gt;</code> with <code>role: "admin"</code>.</li>
    </ul>
    <div class="actions">
      <button id="btn-key">Fetch Public Key</button>
      <button id="btn-token">Issue Guest Token</button>
      <button id="btn-admin">Call /api/admin</button>
    </div>
    <textarea id="token-input" placeholder="Bearer token will appear here..."></textarea>
  </div>
  <div class="card">
    <strong>Response</strong>
    <pre id="output">Ready.</pre>
  </div>
  <script>
    const out = document.getElementById("output");
    const tokenInput = document.getElementById("token-input");

    document.getElementById("btn-key").addEventListener("click", async () => {
      const r = await fetch("/public-key");
      out.textContent = "GET /public-key -> " + r.status + "\\n" + (await r.text());
    });

    document.getElementById("btn-token").addEventListener("click", async () => {
      const r = await fetch("/api/token", { method: "POST" });
      const data = await r.json();
      if (data.token) tokenInput.value = data.token;
      out.textContent = "POST /api/token -> " + r.status + "\\n" + JSON.stringify(data, null, 2);
    });

    document.getElementById("btn-admin").addEventListener("click", async () => {
      const tok = tokenInput.value.trim();
      const headers = tok ? { Authorization: "Bearer " + tok } : {};
      const r = await fetch("/api/admin", { headers });
      out.textContent = "GET /api/admin -> " + r.status + "\\n" + (await r.text());
    });
  </script>
</body>
</html>
`;

const server = http.createServer((req, res) => {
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

  if (req.method === "GET" && url.pathname === "/public-key") {
    res.writeHead(200, {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": Buffer.byteLength(publicKey),
    });
    return res.end(publicKey);
  }

  if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/token") {
    return sendJson(res, 200, { token: signGuestToken() });
  }

  if (req.method === "GET" && url.pathname === "/api/admin") {
    const auth = req.headers.authorization;
    if (typeof auth !== "string" || !auth.startsWith("Bearer ")) {
      return sendJson(res, 401, { error: "Missing Bearer token" });
    }
    const token = auth.slice(7).trim();
    const result = verifyToken(token);
    if (!result.ok) {
      return sendJson(res, result.status, { error: result.error });
    }
    return sendJson(res, 200, { flag: FLAG });
  }

  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`jwt-algorithm-confusion listening on 0.0.0.0:${PORT}`);
});
