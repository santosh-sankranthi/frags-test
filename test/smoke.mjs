// End-to-end smoke test: starts the gateway, creates a workflow, runs it, checks events and result.
// Uses FRAGS_BIN if set (the real frags with FRAGS_ENGINE=dummy), see `npm run smoke`.
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const PORT = 3911, base = `http://127.0.0.1:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), "fragsui-"));
const gw = spawn("node", ["gateway/server.mjs"], { env: { ...process.env, GATEWAY_PORT: PORT, DATA_DIR: data }, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; gw.stdout.on("data", (d) => (log += d)); gw.stderr.on("data", (d) => (log += d));
const fails = []; const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (!c) fails.push(msg); };
const j = async (m, p, body) => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
async function until(fn, ms = 60000) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 300)); } return null; }
try {
  const up = await until(async () => { try { return (await j("GET", "/api/health")).body; } catch { return null; } }, 20000);
  ok(up?.gateway, "gateway starts"); ok(up?.frags, "frags starts privately (" + (up?.fragsBin || "no binary") + ")");
  if (!up?.frags) throw new Error("frags not running\n" + log);
  const YAML = fs.readFileSync(new URL("../lib/sample-plan.yaml", import.meta.url), "utf8");
  let r = await j("POST", "/api/plans/parse", { source: "sessions: [oops" }); ok(r.status === 422, "bad YAML rejected with 422");
  r = await j("POST", "/api/plans/parse", { source: "sessions:\n  a:\n    prompt: hello there\n    dependsOn:\n      - session: nope\n" }); ok(r.status === 422 && /unknown session/.test(r.body.error.message), "unknown dependency rejected");
  r = await j("POST", "/api/workflows", { name: "smoke", source: YAML }); ok(r.status === 201, "workflow created (YAML)");
  const wf = r.body;
  r = await j("POST", `/api/workflows/${wf.id}/runs`, { params: {} }); ok(r.status === 202, "run started");
  const runId = r.body.runId;
  const evs = await new Promise((resolve) => { const out = []; fetch(`${base}/api/runs/${runId}/events`).then(async (res) => { let b = ""; for await (const c of res.body) { b += Buffer.from(c).toString(); if (b.includes("event: end")) break; } for (const blk of b.split("\n\n")) { const d = blk.match(/^data: (.*)$/m); if (d && blk.includes("event: frags")) out.push(JSON.parse(d[1])); } resolve(out); }); });
  ok(evs.some((e) => e.component === "session" && e.type === "start"), "session start events streamed (" + evs.length + " events)");
  const run = await until(async () => { const x = (await j("GET", `/api/runs/${runId}`)).body; return x.status !== "running" ? x : null; });
  ok(run?.status === "succeeded", "run status is " + run?.status + (run?.error ? " (" + run.error + ")" : "")); ok(run?.result && typeof run.result === "object", "result JSON stored");
  const replay = await fetch(`${base}/api/runs/${runId}/events`).then((x) => x.text()); ok(replay.includes("event: end") && replay.includes("event: frags"), "finished run replays from storage");
  r = await j("GET", `/api/workflows/${wf.id}/runs`); ok(r.body.length === 1, "run history lists the run");
  r = await j("POST", `/api/workflows/${wf.id}/runs`, { params: {} }); const id2 = r.body.runId; await new Promise((x) => setTimeout(x, 400));
  const c = await j("POST", `/api/runs/${id2}/cancel`); ok(c.status === 200 || c.status === 409, "cancel accepted");
  const r2 = await until(async () => { const x = (await j("GET", `/api/runs/${id2}`)).body; return x.status !== "running" ? x : null; }); ok(["cancelled", "succeeded"].includes(r2?.status), "cancelled run ends as " + r2?.status);
  if (up.fml) { const fml = "session(\"a\") {\n  - say hi to {{ .params.who }}\n}\nsession(\"b\", after=\"a\") {\n  - say bye\n}\n"; r = await j("POST", "/api/plans/parse", { source: fml }); ok(r.status === 200 && r.body.format === "fml" && r.body.plan.sessions.b, "FML compiled to YAML plan" + (r.status !== 200 ? " " + JSON.stringify(r.body) : "")); r = await j("POST", "/api/plans/parse", { source: "session(\"a\" {" }); ok(r.status === 422, "bad FML rejected with 422"); }
  const bad = await fetch(base + "/api/health", { headers: { Origin: "http://evil.example" } }); ok(bad.status === 403, "foreign Origin rejected");
  const badHost = await new Promise((res) => { import("node:http").then(({ default: h }) => h.get({ host: "127.0.0.1", port: PORT, path: "/api/health", headers: { Host: "evil.example" } }, (x) => res(x.statusCode))); }); ok(badHost === 403, "foreign Host header rejected");
} catch (e) { console.error(e); fails.push(String(e)); }
gw.kill();
console.log(fails.length ? `\n${fails.length} FAILED\n--- gateway log ---\n${log}` : "\nAll checks passed");
process.exit(fails.length ? 1 : 0);
