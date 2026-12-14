const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 8000;
const FLAG = process.env.FLAG || "<conceptual_placeholder>";
const MAX_BODY_BYTES = 16 * 1024;
const FLAG_PRICE = 150;
const VOUCHER_CODE = "WELCOME50";
const VOUCHER_AMOUNT = 50;

/** @type {Map<string, { balance: number, redeemed: boolean }>} */
const sessions = new Map();

function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== "string" || cookieHeader.length === 0) {
    return cookies;
  }
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function getSession(req, res) {
  const headerId = req.headers["x-session-id"];
  const cookies = parseCookies(req.headers.cookie);

  let sid =
    typeof headerId === "string" && headerId.trim().length > 0
      ? headerId.trim().slice(0, 128)
      : cookies.sid;

  if (!sid) {
    sid = crypto.randomUUID();
    res.setHeader("Set-Cookie", `sid=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax`);
  }

  let state = sessions.get(sid);
  if (!state) {
    state = { balance: 50, redeemed: false };
    sessions.set(sid, state);
  }
  return { sid, state };
}

function readJsonBody(req) {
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
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { status: 400 }));
      }
    });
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
  <title>Credit Ledger Store</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; background: #0f172a; color: #e2e8f0; }
    h1 { font-size: 1.5rem; margin-bottom: 0.4rem; }
    p { color: #94a3b8; line-height: 1.5; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; color: #38bdf8; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 16px; margin-top: 16px; }
    .balance { font-size: 2rem; font-weight: 700; color: #34d399; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 9px 14px; cursor: pointer; font-size: 0.9rem; }
    button:hover { background: #1d4ed8; }
    button.secondary { background: #475569; }
    button.secondary:hover { background: #334155; }
    pre { background: #020617; color: #e2e8f0; border: 1px solid #334155; border-radius: 6px; padding: 10px; font-family: ui-monospace, monospace; font-size: 0.85rem; white-space: pre-wrap; }
  </style>
</head>
<body>
  <h1>Store Credit Ledger</h1>
  <p>Redeem promotional vouchers and purchase items from the Flag Vault.</p>
  <div class="card">
    <div>Current Balance</div>
    <div class="balance" id="balance">-- credits</div>
    <div id="voucher-status"></div>
    <div class="actions">
      <button id="btn-redeem">Redeem WELCOME50 (+50)</button>
      <button id="btn-buy">Buy Flag Vault (150 credits)</button>
      <button id="btn-reset" class="secondary">Reset Session</button>
    </div>
  </div>
  <div class="card">
    <strong>Response</strong>
    <pre id="output">Loading state...</pre>
  </div>
  <script>
    const balEl = document.getElementById("balance");
    const statusEl = document.getElementById("voucher-status");
    const outEl = document.getElementById("output");

    async function refreshState() {
      const r = await fetch("/api/state");
      const data = await r.json();
      balEl.textContent = data.balance + " credits";
      statusEl.textContent = "WELCOME50 redeemed: " + data.redeemed;
      return data;
    }

    document.getElementById("btn-redeem").addEventListener("click", async () => {
      const r = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "WELCOME50" }),
      });
      const data = await r.json();
      outEl.textContent = "POST /api/redeem -> " + r.status + "\\n" + JSON.stringify(data, null, 2);
      await refreshState();
    });

    document.getElementById("btn-buy").addEventListener("click", async () => {
      const r = await fetch("/api/buy-flag", { method: "POST" });
      const data = await r.json();
      outEl.textContent = "POST /api/buy-flag -> " + r.status + "\\n" + JSON.stringify(data, null, 2);
      await refreshState();
    });

    document.getElementById("btn-reset").addEventListener("click", async () => {
      const r = await fetch("/api/reset", { method: "POST" });
      const data = await r.json();
      outEl.textContent = "POST /api/reset -> " + r.status + "\\n" + JSON.stringify(data, null, 2);
      await refreshState();
    });

    refreshState().then((data) => {
      outEl.textContent = "GET /api/state -> 200\\n" + JSON.stringify(data, null, 2);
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

  const { sid, state } = getSession(req, res);

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(PORTAL_HTML),
    });
    return res.end(PORTAL_HTML);
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    return sendJson(res, 200, { balance: state.balance, redeemed: state.redeemed });
  }

  if (req.method === "POST" && url.pathname === "/api/redeem") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err.status || 400, { error: err.message });
    }

    if (!body || body.code !== VOUCHER_CODE) {
      return sendJson(res, 400, { error: "Invalid voucher code" });
    }

    if (state.redeemed) {
      return sendJson(res, 409, {
        error: "Voucher already redeemed",
        balance: state.balance,
        redeemed: state.redeemed,
      });
    }

    // Intentional TOCTOU window between checking redeemed state and persisting the credit update.
    await new Promise((resolve) => setTimeout(resolve, 60));

    state.balance += VOUCHER_AMOUNT;
    state.redeemed = true;
    return sendJson(res, 200, { balance: state.balance, redeemed: state.redeemed });
  }

  if (req.method === "POST" && url.pathname === "/api/buy-flag") {
    if (state.balance < FLAG_PRICE) {
      return sendJson(res, 402, {
        error: "Insufficient credits",
        balance: state.balance,
        required: FLAG_PRICE,
      });
    }
    return sendJson(res, 200, { flag: FLAG });
  }

  if (req.method === "POST" && url.pathname === "/api/reset") {
    const fresh = { balance: 50, redeemed: false };
    sessions.set(sid, fresh);
    return sendJson(res, 200, fresh);
  }

  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`race-condition-balance listening on 0.0.0.0:${PORT}`);
});
