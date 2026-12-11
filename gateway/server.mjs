// frags-ui gateway: the only thing the browser talks to.
// Keeps frags private (localhost, random API key), stores plans and run history in SQLite,
// relays frags' structured events, and decides run success from frags' final event (never an exit code).
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parse as parseYaml } from "yaml";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const PORT = Number(env.GATEWAY_PORT || 3001);
const UI_PORT = Number(env.UI_PORT || 3000);
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(ROOT, "data"));
const MAX_BODY = 30 * 1024 * 1024;
const RUN_CAP_MS = 16 * 60 * 1000; // frags itself caps runs at 15 minutes
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://localhost:${UI_PORT}`, `http://127.0.0.1:${UI_PORT}`, ...(env.EXTRA_ORIGINS ? env.EXTRA_ORIGINS.split(",") : [])]);

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- tools discovery ----------
function findBin(name, envVar, extra = []) {
  const cands = [env[envVar], ...extra, path.join(ROOT, "bin", name)].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return path.resolve(c);
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [name], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n")[0].trim() : null;
}
const FRAGS_BIN = findBin("frags", "FRAGS_BIN", [path.join(ROOT, "..", "frags-bin", "frags")]);
const FML_BIN = findBin("fml", "FML_BIN");

// ---------- database ----------
const db = new DatabaseSync(path.join(DATA_DIR, "frags-ui.db"));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, name TEXT NOT NULL, format TEXT NOT NULL, source TEXT NOT NULL, plan_yaml TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, plan_yaml TEXT NOT NULL, params_json TEXT NOT NULL, resource_names TEXT NOT NULL, status TEXT NOT NULL, error TEXT, result_json TEXT, started_at TEXT NOT NULL, ended_at TEXT);
CREATE TABLE IF NOT EXISTS run_events (run_id TEXT NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (run_id, seq));
`);
// anything still "running" from a previous gateway process cannot be running now
db.prepare("UPDATE runs SET status='failed', error='Gateway restarted during the run', ended_at=? WHERE status='running'").run(new Date().toISOString());

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

// ---------- plan parsing ----------
class PlanError extends Error { constructor(message, extra = {}) { super(message); this.extra = extra; } }

function validatePlan(plan) {
  if (!plan || typeof plan !== "object" || !plan.sessions || typeof plan.sessions !== "object" || !Object.keys(plan.sessions).length)
    throw new PlanError("Not a frags plan: needs a top-level `sessions` with at least one session.");
  const names = Object.keys(plan.sessions);
  for (const n of names)
    for (const d of plan.sessions[n]?.dependsOn ?? [])
      if (d.session && !plan.sessions[d.session]) throw new PlanError(`Session "${n}" depends on unknown session "${d.session}".`);
  // cycle check
  const state = {};
  const visit = (n, stack) => {
    if (state[n] === 2) return;
    if (state[n] === 1) throw new PlanError(`Dependency cycle: ${[...stack, n].join(" -> ")}`);
    state[n] = 1;
    for (const d of plan.sessions[n]?.dependsOn ?? []) if (d.session) visit(d.session, [...stack, n]);
    state[n] = 2;
  };
  names.forEach((n) => visit(n, []));
}

function compileFml(source) {
  if (!FML_BIN) throw new PlanError("This looks like FML, but the `fml` compiler was not found. Run `npm run setup` (needs Go) or set FML_BIN.");
  const tmp = path.join(os.tmpdir(), `frags-ui-${uid()}.fml`);
  fs.writeFileSync(tmp, source);
  try {
    const r = spawnSync(FML_BIN, ["compile", tmp], { encoding: "utf8", timeout: 15000 });
    if (r.status !== 0) {
      const msg = (r.stdout + r.stderr).replace(tmp, "plan.fml").trim() || "FML compile failed";
      const m = msg.match(/plan\.fml:(\d+):(\d+)/) || msg.match(/:(\d+):(\d+)/);
      throw new PlanError(msg, m ? { line: Number(m[1]), column: Number(m[2]) } : {});
    }
    return r.stdout;
  } finally { fs.rmSync(tmp, { force: true }); }
}

function compilePlan(source, format) {
  if (typeof source !== "string" || !source.trim()) throw new PlanError("The plan is empty.");
  let yamlErr = null, asYaml = null;
  if (format !== "fml") {
    try { const o = parseYaml(source); if (o && typeof o === "object" && o.sessions) asYaml = o; }
    catch (e) { yamlErr = e; }
  }
  let planYaml, plan, fmt;
  if (asYaml) { fmt = "yaml"; planYaml = source; plan = asYaml; }
  else if (format === "yaml") {
    const l = yamlErr?.linePos?.[0];
    throw new PlanError(yamlErr ? yamlErr.message.split("\n")[0] : "Not a frags plan: missing `sessions`.", l ? { line: l.line, column: l.col } : {});
  } else {
    fmt = "fml";
    planYaml = compileFml(source);
    plan = parseYaml(planYaml);
  }
  validatePlan(plan);
  return { format: fmt, planYaml, plan };
}

// ---------- frags process ----------
let fragsUrl = env.FRAGS_URL || null;
let fragsKey = env.FRAGS_API_KEY || null;
let fragsChild = null;
let fragsLog = [];

function waitForPort(port, ms = 15000) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const s = net.connect(port, "127.0.0.1");
      s.once("connect", () => { s.destroy(); resolve(); });
      s.once("error", () => { s.destroy(); Date.now() - t0 > ms ? reject(new Error("frags did not start")) : setTimeout(tryOnce, 150); });
    };
    tryOnce();
  });
}
async function freePort() {
  return new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
}

async function startFrags() {
  if (fragsUrl) return;
  if (!FRAGS_BIN) { console.error("! frags binary not found. Set FRAGS_BIN=/path/to/frags (see README)."); return; }
  const port = await freePort();
  fragsKey = crypto.randomBytes(24).toString("hex");
  const childEnv = { ...env };
  if (env.FRAGS_ENGINE) childEnv.AI_ENGINE = env.FRAGS_ENGINE; // e.g. "dummy" for runs that call no LLM
  fragsChild = spawn(FRAGS_BIN, ["web", "execute", "--port", String(port), "--api-key", fragsKey], { cwd: DATA_DIR, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
  const keep = (b) => { fragsLog.push(...b.toString().split("\n").filter(Boolean)); fragsLog = fragsLog.slice(-50); };
  fragsChild.stdout.on("data", keep); fragsChild.stderr.on("data", keep);
  fragsChild.on("exit", (code) => { console.error(`! frags exited (${code}). Last output:\n${fragsLog.slice(-8).join("\n")}`); fragsChild = null; fragsUrl = null; });
  await waitForPort(port);
  fragsUrl = `http://127.0.0.1:${port}`;
  console.log(`frags running privately on ${fragsUrl} (${FRAGS_BIN})`);
}
const stopFrags = () => { try { fragsChild?.kill(); } catch {} };
process.on("exit", stopFrags);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stopFrags(); process.exit(0); });

// ---------- runs ----------
const active = new Map(); // runId -> { ac, bus, seq, done }

function coerceParams(plan, raw) {
  const types = Object.fromEntries((plan.parameters ?? []).map((p) => [p.name, p.schema?.type]));
  const out = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (v === "" || v == null) continue; // empty means "not provided" so plan defaults apply
    const t = types[k];
    if (t === "integer" || t === "number") { const n = Number(v); if (Number.isNaN(n)) throw new PlanError(`Parameter "${k}" must be a number.`); out[k] = n; }
    else if (t === "boolean") out[k] = v === true || v === "true";
    else out[k] = v;
  }
  return out;
}

function recordEvent(run, ev) {
  run.seq += 1;
  db.prepare("INSERT INTO run_events (run_id, seq, json) VALUES (?,?,?)").run(run.id, run.seq, JSON.stringify(ev));
  run.bus.emit("event", run.seq, ev);
}

function finishRun(run, status, error, result) {
  if (run.done) return;
  run.done = true;
  db.prepare("UPDATE runs SET status=?, error=?, result_json=?, ended_at=? WHERE id=?").run(status, error ?? null, result === undefined ? null : JSON.stringify(result), now(), run.id);
  run.bus.emit("end", { status, error });
  active.delete(run.id);
}

function parseSseBlock(block) {
  let event = "message", data = "";
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data += line.slice(5).trimStart();
  }
  return data ? { event, data } : null;
}

async function executeRun(run, wf, params, resources) {
  const timer = setTimeout(() => run.ac.abort(new Error("timeout")), RUN_CAP_MS);
  let result, failure, sawResult = false;
  try {
    const res = await fetch(`${fragsUrl}/execute?streaming=true&level=info`, {
      method: "POST", signal: run.ac.signal,
      headers: { "content-type": "application/json", "x-api-key": fragsKey },
      // NOTE: we never forward a `tools` field. frags would let it define MCP servers to launch (remote code execution).
      body: JSON.stringify({ plan: wf.plan_yaml, parameters: params, resources }),
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = text; try { const j = JSON.parse(text); msg = typeof j.error === "string" ? j.error : JSON.stringify(j.error); } catch {}
      throw new Error(`frags answered HTTP ${res.status}: ${msg.slice(0, 500)}`);
    }
    const dec = new TextDecoder(); let buf = "";
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const blk = parseSseBlock(buf.slice(0, i)); buf = buf.slice(i + 2);
        if (!blk) continue;
        let ev; try { ev = JSON.parse(blk.data); } catch { continue; }
        recordEvent(run, ev);
        if (ev.type === "result") { sawResult = true; result = ev.content; }
        else if (ev.type === "error" && ev.component === "app") failure = ev.error || ev.message || "Run failed";
      }
    }
    if (sawResult) finishRun(run, "succeeded", null, result);
    else finishRun(run, "failed", failure || "frags ended the stream without a result");
  } catch (e) {
    if (run.cancelled) finishRun(run, "cancelled", null);
    else if (run.ac.signal.aborted) finishRun(run, "failed", "Run exceeded the time limit");
    else finishRun(run, "failed", /fetch failed|ECONNREFUSED/.test(String(e.message)) ? "Cannot reach frags. Is it running? (see /api/health)" : String(e.message));
  } finally { clearTimeout(timer); }
}

// ---------- http ----------
const send = (res, code, body, extra = {}) => { res.writeHead(code, { "content-type": "application/json", ...extra }); res.end(JSON.stringify(body)); };
const fail = (res, code, message, extra = {}) => send(res, code, { error: { code: String(code), message, ...extra } });
async function readJson(req) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw new PlanError("Request too large (30 MB max)."); parts.push(c); }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new PlanError("Body is not valid JSON."); }
}
const wfRow = (r) => r && { id: r.id, name: r.name, format: r.format, source: r.source, planYaml: r.plan_yaml, plan: parseYaml(r.plan_yaml), createdAt: r.created_at, updatedAt: r.updated_at };
const runRow = (r, full) => r && { id: r.id, workflowId: r.workflow_id, status: r.status, error: r.error, params: JSON.parse(r.params_json), resourceNames: JSON.parse(r.resource_names), startedAt: r.started_at, endedAt: r.ended_at, ...(full ? { result: r.result_json ? JSON.parse(r.result_json) : undefined } : { resultBytes: r.result_json ? r.result_json.length : 0 }) };

const server = http.createServer(async (req, res) => {
  try {
    // localhost-only hardening: reject DNS-rebinding hosts and foreign browser origins
    if (!ALLOWED_HOSTS.has(req.headers.host || "")) return fail(res, 403, "Bad Host header");
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) return fail(res, 403, "Origin not allowed");
    const cors = origin ? { "access-control-allow-origin": origin, vary: "Origin", "access-control-allow-headers": "content-type, last-event-id", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" } : {};
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);

    const url = new URL(req.url, "http://x");
    const p = url.pathname.replace(/\/+$/, "");
    let m;

    if (req.method === "GET" && p === "/api/health")
      return send(res, 200, { gateway: true, frags: !!fragsUrl, fragsBin: FRAGS_BIN, fml: !!FML_BIN, engine: env.FRAGS_ENGINE || "from frags config", fragsLog: fragsUrl ? [] : fragsLog.slice(-5) });

    if (req.method === "POST" && p === "/api/plans/parse") {
      const b = await readJson(req);
      const c = compilePlan(b.source, b.format);
      return send(res, 200, c);
    }
    if (req.method === "GET" && p === "/api/workflows") {
      const rows = db.prepare("SELECT * FROM workflows WHERE deleted_at IS NULL ORDER BY updated_at DESC").all();
      return send(res, 200, rows.map((r) => {
        const last = db.prepare("SELECT status, started_at FROM runs WHERE workflow_id=? ORDER BY started_at DESC LIMIT 1").get(r.id);
        return { id: r.id, name: r.name, format: r.format, updatedAt: r.updated_at, lastRun: last ? { status: last.status, startedAt: last.started_at } : null };
      }));
    }
    if (req.method === "POST" && p === "/api/workflows") {
      const b = await readJson(req);
      const c = compilePlan(b.source, b.format);
      const id = uid(), t = now();
      db.prepare("INSERT INTO workflows VALUES (?,?,?,?,?,?,?,NULL)").run(id, String(b.name || "untitled-workflow").slice(0, 120), c.format, b.source, c.planYaml, t, t);
      return send(res, 201, wfRow(db.prepare("SELECT * FROM workflows WHERE id=?").get(id)));
    }
    if ((m = p.match(/^\/api\/workflows\/([\w-]+)$/))) {
      const row = db.prepare("SELECT * FROM workflows WHERE id=? AND deleted_at IS NULL").get(m[1]);
      if (!row) return fail(res, 404, "Workflow not found");
      if (req.method === "GET") return send(res, 200, wfRow(row));
      if (req.method === "PUT") {
        const b = await readJson(req); const c = compilePlan(b.source ?? row.source, b.format);
        db.prepare("UPDATE workflows SET name=?, format=?, source=?, plan_yaml=?, updated_at=? WHERE id=?").run(String(b.name || row.name), c.format, b.source ?? row.source, c.planYaml, now(), row.id);
        return send(res, 200, wfRow(db.prepare("SELECT * FROM workflows WHERE id=?").get(row.id)));
      }
      if (req.method === "DELETE") { db.prepare("UPDATE workflows SET deleted_at=? WHERE id=?").run(now(), row.id); return send(res, 200, { ok: true }); }
    }
    if ((m = p.match(/^\/api\/workflows\/([\w-]+)\/runs$/))) {
      const row = db.prepare("SELECT * FROM workflows WHERE id=? AND deleted_at IS NULL").get(m[1]);
      if (!row) return fail(res, 404, "Workflow not found");
      if (req.method === "GET")
        return send(res, 200, db.prepare("SELECT * FROM runs WHERE workflow_id=? ORDER BY started_at DESC LIMIT 50").all(row.id).map((r) => runRow(r, false)));
      if (req.method === "POST") {
        if (!fragsUrl) return fail(res, 503, "frags is not running. " + (FRAGS_BIN ? "Check the gateway log." : "Set FRAGS_BIN (see README)."));
        const b = await readJson(req);
        const plan = parseYaml(row.plan_yaml);
        const params = coerceParams(plan, b.params);
        const declared = (plan.parameters ?? []).filter((x) => x.schema?.default === undefined).map((x) => x.name);
        const missing = declared.filter((n) => params[n] === undefined);
        if (missing.length) return fail(res, 400, `Missing required parameter(s): ${missing.join(", ")}`);
        const resources = b.resources && typeof b.resources === "object" ? b.resources : {};
        const needed = [...new Set(Object.values(plan.sessions).flatMap((s) => (s.resources ?? []).map((r) => r.identifier)))];
        const noFile = needed.filter((n) => !(n in resources));
        if (noFile.length) return fail(res, 400, `Missing file(s): ${noFile.join(", ")}`);
        const id = uid();
        db.prepare("INSERT INTO runs (id, workflow_id, plan_yaml, params_json, resource_names, status, started_at) VALUES (?,?,?,?,?,'running',?)").run(id, row.id, row.plan_yaml, JSON.stringify(params), JSON.stringify(Object.keys(resources)), now());
        const run = { id, ac: new AbortController(), bus: new EventEmitter(), seq: 0, done: false, cancelled: false };
        run.bus.setMaxListeners(50);
        active.set(id, run);
        executeRun(run, row, params, resources); // runs in the background; closing the tab does not cancel it
        return send(res, 202, { runId: id });
      }
    }
    if ((m = p.match(/^\/api\/runs\/([\w-]+)$/)) && req.method === "GET") {
      const r = db.prepare("SELECT * FROM runs WHERE id=?").get(m[1]);
      return r ? send(res, 200, runRow(r, true)) : fail(res, 404, "Run not found");
    }
    if ((m = p.match(/^\/api\/runs\/([\w-]+)\/cancel$/)) && req.method === "POST") {
      const run = active.get(m[1]);
      if (!run) return fail(res, 409, "Run is not active");
      run.cancelled = true; run.ac.abort(new Error("cancelled"));
      return send(res, 200, { ok: true });
    }
    if ((m = p.match(/^\/api\/runs\/([\w-]+)\/events$/)) && req.method === "GET") {
      const r = db.prepare("SELECT status, error FROM runs WHERE id=?").get(m[1]);
      if (!r) return fail(res, 404, "Run not found");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "x-accel-buffering": "no" });
      let last = Number(req.headers["last-event-id"] || url.searchParams.get("after") || 0);
      const write = (seq, ev) => { if (seq > last) { last = seq; res.write(`id: ${seq}\nevent: frags\ndata: ${JSON.stringify(ev)}\n\n`); } };
      const run = active.get(m[1]);
      const onEvent = (seq, ev) => write(seq, ev);
      const onEnd = (e) => { res.write(`event: end\ndata: ${JSON.stringify(e)}\n\n`); res.end(); };
      if (run) { run.bus.on("event", onEvent); run.bus.once("end", onEnd); }
      for (const row of db.prepare("SELECT seq, json FROM run_events WHERE run_id=? AND seq>? ORDER BY seq").all(m[1], last)) write(row.seq, JSON.parse(row.json));
      if (!run) { const fin = db.prepare("SELECT status, error FROM runs WHERE id=?").get(m[1]); res.write(`event: end\ndata: ${JSON.stringify(fin)}\n\n`); return res.end(); }
      req.on("close", () => { run.bus.off("event", onEvent); run.bus.off("end", onEnd); });
      return;
    }
    return fail(res, 404, "Not found");
  } catch (e) {
    if (e instanceof PlanError) return fail(res, 422, e.message, e.extra);
    console.error(e);
    if (!res.headersSent) return fail(res, 500, "Internal error: " + e.message); else res.end();
  }
});

await startFrags();
server.listen(PORT, "127.0.0.1", () => console.log(`gateway on http://127.0.0.1:${PORT}  (frags: ${FRAGS_BIN || "not found"}, fml: ${FML_BIN || "not found"}, db: ${DATA_DIR})`));
