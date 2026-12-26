/**
 * Runs a real in-app update between two debug builds, served from this PC.
 *   node scripts/e2e-update.mjs old\vitrine.exe new\vitrine.exe [--shots dir]
 * Works on copies in a temporary folder with its own data.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const [oldExe, newExe] = process.argv.slice(2);
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const V = "99.0.0", PORT = 9334, tmp = mkdtempSync(join(tmpdir(), "vitrine-up-"));
const exe = join(tmp, "vitrine.exe"), old = join(tmp, "vitrine.old.exe");
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
async function until(f, what, ms = 20000) {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    const v = await Promise.resolve().then(f).catch(() => false);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
  }
}
copyFileSync(oldExe, exe);
execFileSync(process.execPath, ["scripts/pack-update.mjs", newExe, V, tmp]);
const name = `Vitrine_${V}_x64-update.zip`, zip = readFileSync(join(tmp, name));
let digest = "0".repeat(64);
const server = createServer(async (q, r) => {
  const base = `http://127.0.0.1:${server.address().port}`;
  if (q.url === `/tags/v${V}`) return r.end(JSON.stringify({ assets: [{ name, size: zip.length, digest: `sha256:${digest}`, browser_download_url: `${base}/download/v${V}/${name}` }] }));
  if (q.url !== `/download/v${V}/${name}`) return r.writeHead(404).end();
  for (let i = 0; i < 10; i++) { r.write(zip.subarray(Math.floor((zip.length * i) / 10), Math.floor((zip.length * (i + 1)) / 10))); await sleep(60); }
  r.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const proc = spawn(exe, { env: { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_ISOLATE: "1", VITRINE_DATA_DIR: join(tmp, "data"), VITRINE_UPDATE_SOURCE: `http://127.0.0.1:${server.address().port}` }, stdio: "ignore" });
let c, code = 0;
/** Vitrine looks for updates soon after it starts, so the made-up release must be ready by then. */
const pretend = async () => {
  c.on("Fetch.requestPaused", (p) => void c.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }], body: Buffer.from(JSON.stringify({ tag_name: `v${V}`, body: "", assets: [{ browser_download_url: `https://github.com/rniloz/vitrine/releases/download/v${V}/${name}` }] })).toString("base64") }));
  await c.send("Fetch.enable", { patterns: [{ urlPattern: "https://api.github.com/*" }] });
};
const attach = async () => { c = await connect(PORT); await pretend(); await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "launcher"); await skipShow(c); };
const card = (t) => c.js(`document.querySelector(".update")?.textContent.includes(${JSON.stringify(t)})`);
const version = () => c.js(`window.__TAURI_INTERNALS__.invoke("plugin:app|version")`);
try {
  await attach();
  const before = await version(), was = hash(exe);
  await until(() => card("is available"), "update card");
  if (shots) await c.shot(join(shots, "update-offer.png"));
  await sleep(500);
  await c.click(c.text("Update now"));
  await until(() => card("Downloading"), "progress");
  if (shots) { await sleep(200); await c.shot(join(shots, "update-progress.png")); }
  await until(() => card("is available"), "offer after a damaged download");
  ok(hash(exe) === was && !existsSync(old), "a damaged download changes nothing");
  digest = createHash("sha256").update(zip).digest("hex");
  await c.click(c.text("Update now"));
  const gone = new Promise((r) => proc.once("exit", r));
  await Promise.race([gone, sleep(20000).then(() => { throw new Error("The old version didn't quit"); })]);
  c.close();
  await sleep(500);
  await attach();
  ok((await version()) === V && before !== V, `restarted by itself, ${before} to ${V}`);
  ok(hash(exe) === hash(newExe), "the program file is the new one");
  ok(!existsSync(old), "the old file is cleaned up");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
} finally {
  await c?.js(`window.__TAURI_INTERNALS__.invoke("quit")`).catch(() => {});
  c?.close();
  if (code) proc.kill();
  server.close();
  await sleep(1500);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);