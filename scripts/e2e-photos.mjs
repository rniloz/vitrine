/**
 * Sends photos the way a phone does, through the real page in a headless Edge,
 * and answers them on the island:
 *   node scripts/e2e-photos.mjs path\to\vitrine.exe [--shots dir]
 * The test copy only listens on this PC itself and saves to its own folder.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect as dial } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const PORT = 9339, WEB = 9340, tmp = mkdtempSync(join(tmpdir(), "vitrine-photos-")), data = join(tmp, "data"), saved = join(data, "Pictures", "Vitrine");
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
async function until(f, what, ms = 15000) {
  for (const end = Date.now() + ms; ; await sleep(80)) {
    const v = await Promise.resolve().then(f).catch(() => false);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
  }
}
const start = async () => {
  const p = spawn(process.argv[2], { env: { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_ISOLATE: "1", VITRINE_DATA_DIR: data }, stdio: "ignore" });
  const c = await connect(PORT);
  await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "launcher");
  await skipShow(c);
  return [p, c];
};
// A large photo that a camera held sideways would make, and a small picture.
const big = join(tmp, "IMG_0042.jpg"), small = join(tmp, "Sunrise.png"), fake = join(tmp, "trick.jpg");
execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Drawing
$b=New-Object Drawing.Bitmap 4000,3000;$g=[Drawing.Graphics]::FromImage($b);$r=New-Object Random 7
$g.FillRectangle((New-Object Drawing.Drawing2D.LinearGradientBrush([Drawing.Point]::Empty,(New-Object Drawing.Point 0,3000),[Drawing.Color]::SkyBlue,[Drawing.Color]::Coral)),0,0,4000,3000)
1..4000|%{$g.FillEllipse((New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(120,$r.Next(255),$r.Next(255),$r.Next(255)))),$r.Next(4000),1500+$r.Next(1500),60,60)}
$p=[Runtime.Serialization.FormatterServices]::GetUninitializedObject([Drawing.Imaging.PropertyItem]);$p.Id=274;$p.Type=3;$p.Len=2;$p.Value=[byte[]](6,0);$b.SetPropertyItem($p)
$b.Save('${big}',[Drawing.Imaging.ImageFormat]::Jpeg)
$s=New-Object Drawing.Bitmap 400,300;$h=[Drawing.Graphics]::FromImage($s);$h.Clear([Drawing.Color]::Gold);$s.Save('${small}')`]);
writeFileSync(fake, "MZ this is a program, not a photo, whatever its name says");

let proc, c, web, edge, code = 0;
try {
  [proc, c] = await start();
  const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
  ok(!(await inv("photos_state")).listening, "off until it is turned on");
  await inv("plugin:event|emit", { event: "hotkey", payload: "settings" });
  await until(() => c.js(`!!document.querySelector(".settings")`), "settings");
  await c.click(c.text("iPhone")); await sleep(300);
  await c.click('[role=switch][aria-label="Receive photos"]');
  const st = await until(async () => { const s = await inv("photos_state"); return s.listening && s; }, "listening");
  ok(await until(() => c.js(`!!document.querySelector(".qr path")`), "code"), "shows a code to scan");
  await c.js(`document.querySelector(".qr").scrollIntoView({ block: "center" })`); await sleep(400);
  if (shots) await c.shot(join(shots, "photos-settings.png"));
  await c.click(`(document.querySelector(".settings").closest(".win").querySelector(".win__close"))`);

  const status = (u, o) => fetch(u, o).then((r) => r.status);
  const wrong = st.url.replace(/s\/\w+/, `s/${"0".repeat(32)}`);
  ok((await status(wrong)) === 404 && (await status(`${wrong}photo`, { method: "POST", body: "x" })) === 404 && (await status(new URL("/", st.url))) === 404, "answers only with the right code");

  const browser = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
  edge = spawn(browser, ["--headless=new", `--remote-debugging-port=${WEB}`, `--user-data-dir=${join(tmp, "edge")}`, "--no-first-run", "--window-size=390,844", st.url], { stdio: "ignore" });
  web = await connect(WEB, (u) => u.startsWith("http://127.0.0.1"));
  await web.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await web.send("DOM.enable");
  await until(() => web.js(`document.readyState === "complete"`), "page");
  if (shots) await web.shot(join(shots, "photos-page.png"));
  const choose = async (files) => { const { root } = await web.send("DOM.getDocument"); const { nodeId } = await web.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#files" }); await web.send("DOM.setFileInputFiles", { nodeId, files }); };
  const says = (t) => until(() => web.js(`document.getElementById("title").textContent === ${JSON.stringify(t)}`), `the phone to say "${t}"`);
  const island = (t) => until(() => c.js(`document.querySelector('.isl[data-view=photos]')?.textContent.includes(${JSON.stringify(t)})`), `the island to say "${t}"`);
  const tap = async (t) => { await sleep(450); await c.click(c.text(t, ".isl button")); };

  await web.send("Network.enable");
  await web.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 1_500_000 });
  await choose([big, small]);
  await island("Receiving from"); await sleep(500);
  if (shots) await c.shot(join(shots, "photos-receiving.png"), { x: 560, y: 0, width: 800, height: 220 });
  await island("2 photos from"); await says("Accept on your PC");
  await web.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  ok(!existsSync(saved), "nothing is saved before the answer");
  const [w, h] = await until(() => c.js(`(() => { const i = document.querySelector(".isl__photo img"); return i?.naturalWidth && [i.naturalWidth, i.naturalHeight]; })()`), "preview");
  ok(h > w, "the preview is upright");
  await sleep(400);
  if (shots) { await c.shot(join(shots, "photos-offer.png"), { x: 560, y: 0, width: 800, height: 220 }); await web.shot(join(shots, "photos-page-waiting.png")); }
  await tap("Accept"); await says("Saved on your PC"); await island("2 photos saved"); await sleep(400);
  if (shots) { await c.shot(join(shots, "photos-saved.png"), { x: 560, y: 0, width: 800, height: 220 }); await web.shot(join(shots, "photos-page-saved.png")); }
  ok(readdirSync(saved).sort().join() === "IMG_0042.jpg,Sunrise.png" && hash(join(saved, "IMG_0042.jpg")) === hash(big), "accepting saves the exact originals");

  await choose([small]); await island("1 photo from"); await tap("Decline"); await says("Declined on your PC");
  ok(readdirSync(saved).length === 2 && !readdirSync(join(data, "media", "incoming")).length, "declining keeps nothing");
  await choose([fake]); await says("That didn't work");
  ok(!(await inv("photos_list")).length && readdirSync(saved).length === 2, "refuses a program that calls itself a photo");

  // What the Share button's shortcut does: one plain request per photo.
  const post = (name, body) => fetch(`${st.url}photo${name}`, { method: "POST", body, headers: { "User-Agent": "BackgroundShortcutRunner/1 CFNetwork/1 Darwin/25" } });
  await post("?name=Sunrise.jpeg", readFileSync(small)); await post("", readFileSync(small));
  await island("2 photos from iPhone"); await tap("Accept");
  await until(() => readdirSync(saved).length === 4, "saved");
  ok(readdirSync(saved).sort().join() === "IMG_0042.jpg,Photo.png,Sunrise (2).png,Sunrise.png", "the Share button works and never replaces a file");

  // A phone that disappears halfway.
  const u = new URL(st.url), s = dial(Number(u.port), u.hostname);
  s.on("error", () => {});
  s.write(`POST ${u.pathname}photo HTTP/1.1\r\nHost: x\r\nContent-Length: 900000\r\n\r\n`); s.write(readFileSync(big).subarray(0, 200000));
  await island("Receiving from"); s.destroy();
  await until(async () => !(await inv("photos_list")).length, "half a photo to go away");
  ok(!readdirSync(join(data, "media", "incoming")).flatMap((d) => readdirSync(join(data, "media", "incoming", d))).length, "half a photo leaves nothing behind");
  ok((await status(`${st.url}batch?count=5000&total=1`, { method: "POST" })) === 409 && (await status(`${st.url}batch?count=1&total=99999999999`, { method: "POST" })) === 409, "refuses floods");
  const smuggle = await new Promise((r) => { const k = dial(Number(u.port), u.hostname); let t = ""; k.on("data", (b) => (t += b)).on("close", () => r(t)).on("error", () => r(t)); k.write(`POST ${u.pathname}photo HTTP/1.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 4\r\n\r\n`); });
  ok(smuggle.startsWith("HTTP/1.1 400"), "refuses ambiguous requests");

  await inv("photos_renew");
  ok((await status(st.url)) === 404 && (await status((await inv("photos_state")).url)) === 200, "a new code replaces the old one");
  const kept = (await inv("photos_state")).url;
  const gone = new Promise((r) => proc.once("exit", r));
  inv("quit").catch(() => {}); await Promise.race([gone, sleep(5000)]); c.close(); await sleep(500);
  [proc, c] = await start();
  const again = await until(async () => { const x = await c.js(`window.__TAURI_INTERNALS__.invoke("photos_state")`); return x.listening && x; }, "listening after a restart");
  ok(again.url === kept, "the code still works after a restart");
  await c.js(`window.__TAURI_INTERNALS__.invoke("photos_set", { on: false })`); await sleep(400);
  const off = await c.js(`window.__TAURI_INTERNALS__.invoke("photos_state")`);
  // The user's own Vitrine may listen as well; it doesn't know this code.
  ok(!off.listening && (await fetch(kept, { signal: AbortSignal.timeout(3000) }).then((r) => r.status, () => 0)) !== 200, "turning it off closes the door");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
  if (shots) await c?.shot(join(shots, "photos-fail.png")).catch(() => {});
} finally {
  c?.js(`window.__TAURI_INTERNALS__.invoke("quit")`).catch(() => {});
  await web?.send("Browser.close").catch(() => {});
  await sleep(1200);
  proc?.kill(); edge?.kill();
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);
