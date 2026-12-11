// One-command start: gateway (which starts frags privately) + the Next.js UI.
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import fs from "node:fs"; import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const dev = process.argv.includes("--dev");

// A port counts as free only if nothing answers on IPv4 or IPv6 (on macOS "localhost" can mean either).
const busy = (port, host) => new Promise(res => { const s = net.connect({ port, host }); s.setTimeout(500); s.once("connect", () => { s.destroy(); res(true); }); s.once("timeout", () => { s.destroy(); res(false); }); s.once("error", () => res(false)); });
const isBusy = async port => (await busy(port, "127.0.0.1")) || (await busy(port, "::1"));
const gwPort = Number(process.env.GATEWAY_PORT || 3001);
let uiPort = Number(process.env.UI_PORT || 3000);
while (uiPort === gwPort || (await isBusy(uiPort))) { console.log(`Port ${uiPort} is already in use by another program, trying ${uiPort + 1}…`); uiPort++; }
if (await isBusy(gwPort)) { console.error(`\nPort ${gwPort} (the gateway) is already in use. Stop whatever uses it, or run with GATEWAY_PORT=<other>, then run \`npm run build\` first so the UI knows the new port:\n  NEXT_PUBLIC_API=http://127.0.0.1:<other> npm run build\n`); process.exit(1); }

if (!fs.existsSync("node_modules")) { console.log("Installing dependencies…"); if (spawnSync("npm", ["install", "--no-audit", "--no-fund"], { stdio: "inherit" }).status) process.exit(1); }
if (!dev && !fs.existsSync(".next/BUILD_ID")) { console.log("Building the UI (first run only, about 30 seconds)…"); if (spawnSync("npx", ["next", "build"], { stdio: "inherit" }).status) process.exit(1); }

const env = { ...process.env, UI_PORT: String(uiPort), GATEWAY_PORT: String(gwPort) };
const kids = [
  spawn("node", ["gateway/server.mjs"], { stdio: "inherit", env }),
  spawn("npx", ["next", dev ? "dev" : "start", "-p", String(uiPort), "-H", "127.0.0.1"], { stdio: "inherit", env }),
];
const quit = () => kids.forEach(k => { try { k.kill(); } catch {} });
process.on("SIGINT", () => { quit(); process.exit(0); }); process.on("SIGTERM", quit); process.on("exit", quit);
kids.forEach(k => k.on("exit", c => { if (c) { console.error("A process exited with code " + c); quit(); process.exit(c); } }));

// Say "open this" only once the page really answers.
const url = `http://127.0.0.1:${uiPort}`;
(async () => { for (let i = 0; i < 120; i++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); if (r.ok) { console.log(`\n  READY. Open ${url}\n  (use 127.0.0.1 exactly as shown; "localhost" can resolve to IPv6 on a Mac)\n`); if (!process.env.NO_OPEN && process.platform === "darwin") spawn("open", [url], { stdio: "ignore" }); return; } } catch {} await new Promise(r => setTimeout(r, 1000)); } console.error("The UI did not answer after 2 minutes. See the output above."); })();
