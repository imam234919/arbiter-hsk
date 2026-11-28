// Arbiter control server — tiny local HTTP server (Node built-ins only).
// Serves the dashboard (dashboard/index.html + dashboard/data.json) and the
// control API the dashboard talks to:
//
//   GET  /api/control      -> current control state (data/control.json)
//   POST /api/control      -> { paused?, driftThresholdPct?, tradeSizeBase?, override? }
//                            validated; out-of-range values are REJECTED with
//                            400 (never silently clamped at the API boundary).
//                            A change is appended to the operator command log.
//   GET  /api/control-log  -> last 20 command-log entries
//   POST /api/note         -> { text } — operator note, logged only (the
//                            loop reads controls, not free text; the note is
//                            the "chat" side of the panel).
//
// The trading loop (src/loop.ts) reads data/control.json at the start of
// every cycle, so controls take effect on the next cycle (≤ interval seconds).
// The server binds ONLY to 127.0.0.1 — it is a local demo control plane, not
// a public service. Testnet only. $0.
// Usage: npm run control [-- --port 8080]

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import {
  loadControl,
  saveControl,
  clampControl,
  validateControlPatch,
  appendControlLog,
  loadControlLog,
  describeControl,
  VAULT_MAX_TRADE_SIZE,
  type ControlState,
} from "./control.js";

const PORT = Number(process.argv.find((a, i) => process.argv[i - 1] === "--port" && a) ?? 8080);
const HOST = "127.0.0.1";
const DASHBOARD_DIR = "dashboard";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function sendJson(res: ServerResponse, status: number, obj: unknown): void {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  let urlPath = decodeURIComponent(new URL(req.url ?? "/", `http://${HOST}`).pathname);
  if (urlPath === "/") urlPath = "/index.html";
  const file = normalize(join(DASHBOARD_DIR, urlPath));
  if (!file.startsWith(DASHBOARD_DIR + "/") && file !== DASHBOARD_DIR) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  if (!existsSync(file)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${HOST}`);
    if (url.pathname === "/api/control" && req.method === "GET") {
      sendJson(res, 200, { control: loadControl(), vaultMaxTradeSize: VAULT_MAX_TRADE_SIZE });
      return;
    }
    if (url.pathname === "/api/control" && req.method === "POST") {
      let patch: Record<string, unknown>;
      try {
        patch = JSON.parse(await readBody(req)) as Record<string, unknown>;
      } catch {
        sendJson(res, 400, { ok: false, errors: ["body must be valid JSON"] });
        return;
      }
      const errors = validateControlPatch(patch);
      if (errors.length > 0) {
        sendJson(res, 400, { ok: false, errors });
        return;
      }
      const current = loadControl();
      const next: ControlState = clampControl({
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
        updatedBy: "operator",
      });
      saveControl(next);
      appendControlLog({
        ts: next.updatedAt,
        actor: "operator",
        kind: "control",
        summary: describeControl(next),
      });
      console.log(`[control] ${describeControl(next)}`);
      sendJson(res, 200, { ok: true, control: next });
      return;
    }
    if (url.pathname === "/api/control-log" && req.method === "GET") {
      sendJson(res, 200, { log: loadControlLog(20) });
      return;
    }
    if (url.pathname === "/api/note" && req.method === "POST") {
      let body: { text?: unknown };
      try {
        body = JSON.parse(await readBody(req)) as { text?: unknown };
      } catch {
        sendJson(res, 400, { ok: false, errors: ["body must be valid JSON"] });
        return;
      }
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 280) {
        sendJson(res, 400, { ok: false, errors: ["note must be 1–280 characters"] });
        return;
      }
      appendControlLog({ ts: new Date().toISOString(), actor: "operator", kind: "note", summary: text });
      console.log(`[note] ${text}`);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET") {
      serveStatic(req, res);
      return;
    }
    res.writeHead(405);
    res.end("method not allowed");
  } catch (e) {
    console.error("server error:", e);
    sendJson(res, 500, { ok: false, errors: [e instanceof Error ? e.message : String(e)] });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Arbiter control server listening on http://${HOST}:${PORT}`);
  console.log(`Dashboard: http://${HOST}:${PORT}/  (controls live when served from here)`);
  console.log(`Current control: ${describeControl(loadControl())}`);
  console.log(`Vault max trade size (hard on-chain cap): ${VAULT_MAX_TRADE_SIZE} WHSK`);
});
