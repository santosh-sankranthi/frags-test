#!/usr/bin/env node
// A stand-in for `frags web execute`, used only to test the gateway where the real binary can't run.
// It mimics the HTTP/SSE shapes read from frags' cli/cmd_web.go and log/streamer_logger.go.
import http from "node:http";
import { parse } from "yaml";
const a = process.argv.slice(2);
const port = Number(a[a.indexOf("--port") + 1]); const key = a[a.indexOf("--api-key") + 1];
let n = 0;
const ev = (type, component, extra = {}) => ({ level: "info", component, id: `e${++n}`, type, time: new Date().toISOString(), ...extra });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
http.createServer(async (req, res) => {
  if (req.headers["x-api-key"] !== key) { res.writeHead(403, { "content-type": "application/json" }); return res.end('{"error":"Forbidden"}'); }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (body.tools) { res.writeHead(500); return res.end('{"error":"tools must not be forwarded"}'); }
  const plan = parse(body.plan);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const w = (e) => res.write(`id: ${e.id}\nevent:${e.type}\ndata:${JSON.stringify(e)}\n\n`);
  let aborted = false; req.on("close", () => { aborted = true; });
  const names = Object.keys(plan.sessions); const done = new Set(); const out = { params: body.parameters };
  while (done.size < names.length && !aborted) {
    const layer = names.filter((s) => !done.has(s) && (plan.sessions[s].dependsOn ?? []).every((d) => done.has(d.session)));
    if (!layer.length) break;
    const skipped = layer.filter((s) => (plan.sessions[s].dependsOn ?? []).some((d) => d.expression && /animal3/.test(d.expression)));
    skipped.forEach((s) => done.add(s));
    const run = layer.filter((s) => !skipped.includes(s));
    let failed = null;
    await Promise.all(run.map(async (s) => {
      w(ev("start", "session", { session: s }));
      const its = plan.sessions[s].iterateOn ? 2 : 1;
      for (let i = 0; i < its; i++) {
        w(ev("progress", "computeUnit", { session: s, iteration: i }));
        w(ev("start", "prompt", { session: s, iteration: i })); await sleep(250);
        if ((plan.sessions[s].prompt || "").includes("FAIL")) { w(ev("error", "worker", { session: s, error: "boom" })); w(ev("end", "session", { session: s })); failed = "session " + s + " failed: boom"; return; }
        w(ev("end", "prompt", { session: s, iteration: i }));
      }
      out[s] = "ok"; w(ev("end", "session", { session: s }));
    }));
    run.forEach((s) => done.add(s));
    if (failed) { w(ev("error", "app", { error: failed, level: "err" })); return res.end(); }
  }
  if (!aborted) w(ev("result", "app", { content: out }));
  res.end();
}).listen(port, "127.0.0.1");
