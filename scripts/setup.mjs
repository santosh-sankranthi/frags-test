// Builds the FML compiler into ./bin (needs Go). Run: npm run setup
import { spawnSync } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const bin = path.resolve("bin"); fs.mkdirSync(bin, { recursive: true });
const r = spawnSync("go", ["install", "github.com/fragshq/fml@latest"], { stdio: "inherit", env: { ...process.env, GOBIN: bin } });
if (r.status) { console.error("\nCould not build fml. Install Go (https://go.dev/dl/) and retry, or set FML_BIN."); process.exit(1); }
const built = path.join(bin, "fml");
console.log(fs.existsSync(built) ? "FML compiler ready: " + built : "Built, but " + built + " is missing. Check GOBIN.");
