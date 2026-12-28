/**
 * Checks the dock's "..." button: apps that don't fit, or go over the chosen
 * number, wait in its popup. Also that programs outside the app list show up
 * while they are open. Opens charmap.exe, a tiny program it builds and a script:
 *   node scripts/e2e-dock.mjs path\\to\\vitrine.exe [--shots dir]
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const PORT = 9343, tmp = mkdtempSync(join(tmpdir(), "vitrine-dock-"));
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const env = { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_DATA_DIR: join(tmp, "data"), VITRINE_ISOLATE: "1" };
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
let proc, c, code = 0;
const extras = [];
const until = async (f, what, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await f().catch(() => false)) return; throw new Error(`Timed out: ${what}`); };
const MORE = '.dock__item[aria-label*=" more app"]';
try {
  proc = spawn(process.argv[2], { env, stdio: "ignore" });
  c = await connect(PORT);
  await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "start", 20000);
  await skipShow(c);
  const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
  await sleep(800);
  const boot = await inv("boot"), profile = boot.profiles.at(-1).id, base = boot.sections.dock;
  const apps = (await inv("apps_scan")).filter((a) => a.category !== "Documents & Links").map((a) => a.id);
  const set = async (value, section = "dock", from = base) => {
    await inv("config_save", { profile, section, value: { ...from, ...value } });
    await c.js("location.reload()");
    await sleep(1200);
    await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "reload", 15000);
    await sleep(900);
  };
  const saved = async () => (await inv("boot")).sections.dock.items;
  const shown = () => c.js(`document.querySelectorAll('.dock__item[data-kind="app"]').length`);
  const hidden = () => c.js(`[...document.querySelectorAll(".more__app")].map((b) => b.getAttribute("aria-label"))`);
  const inScreen = (sel) => c.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`);
  const open = async () => { await c.click(MORE); await until(async () => (await hidden()).length > 0, "popup"); await sleep(350); };

  // Which open windows the dock has no icon for (never fails the test).
  await set({ items: apps.slice(0, 6) });
  if (process.argv.includes("--windows")) for (const w of await inv("windows_list")) console.log(`  note  ${w.exe.split("\\").pop()} ${w.aumid ?? ""}`);
  await set({ items: apps.slice(0, 9), maxApps: 5 });
  ok((await shown()) === 5, "the dock keeps the chosen number of apps");
  await open();
  const list = await hidden();
  ok(list.length >= 4 && (await c.js(`document.querySelector(${JSON.stringify(MORE)}).getAttribute("aria-label")`)) === `${list.length} more apps`, `the rest is in the popup (${list.length})`);
  ok(await inScreen(".more"), "the popup is on the screen");
  if (shots) await c.shot(join(shots, "more.png"));
  await c.key("ArrowRight");
  ok(await c.js(`document.activeElement === document.querySelectorAll(".more__app")[1]`), "arrow keys move through it");
  await c.key("Escape");
  await until(async () => !(await hidden()).length, "Escape closes it");
  await open(); await c.click(MORE); await until(async () => !(await hidden()).length, "a second click closes it");
  await open(); await c.mouse("mousePressed", 900, 300); await c.mouse("mouseReleased", 900, 300); await until(async () => !(await hidden()).length, "a click elsewhere closes it");
  console.log("  ok    closes with Escape, a second click and a click elsewhere");

  await open();
  const [from, to] = [await c.at(".more__app"), await c.at('.dock__item[data-kind="app"]')], before = await saved();
  await c.drag(from, { x: from.x + 12, y: from.y + 4 }, 4);
  await sleep(500);
  ok((await saved()).join() === before.join(), "a small slip inside the popup changes nothing");
  if (!(await hidden()).length) await open();
  await c.drag(await c.at(".more__app"), { x: to.x - to.w / 2 + 3, y: to.y }, 14, 200);
  await until(async () => (await saved())[0] === before[5], "dragging an app out puts it in the dock");
  console.log("  ok    dragging an app out puts it in the dock");

  const all = await inv("apps_scan"), charmap = all.find((a) => /charmap\.exe$/i.test(a.path ?? ""));
  if (charmap) {
    const mine = async () => (await inv("windows_list")).filter((w) => /charmap\.exe$/i.test(w.exe));
    const had = (await mine()).map((w) => w.hwnd);
    await set({ items: [...apps.slice(0, 5), charmap.id], maxApps: 5 });
    await open();
    await c.click(`.more__app[aria-label=${JSON.stringify(charmap.name)}]`);
    await until(async () => (await mine()).length > had.length, "a click opens the app", 9000);
    await until(() => c.js(`!!document.querySelector(${JSON.stringify(`${MORE} .dock__dots`)})`), "the button shows that one is running");
    console.log("  ok    a click opens the app, and the button shows it is running");
    for (const w of await mine()) if (!had.includes(w.hwnd)) await inv("window_action", { hwnd: w.hwnd, action: "close" });
  } else console.log("  note  charmap isn't listed, so opening an app wasn't checked");

  // A portable program and a script: neither is in the Start menu.
  const src = join(tmp, "p.cs"), portable = join(tmp, "portable-tool.exe"), script = join(tmp, "s.vbs");
  writeFileSync(src, `using System.Drawing;using System.Windows.Forms;[assembly:System.Reflection.AssemblyTitle("Portable Tool")]class P{static void Main(){var f=new Form{Text="Portable window",Size=new Size(260,140),Icon=SystemIcons.Shield};Application.Run(f);}}`);
  writeFileSync(script, `MsgBox "Closes by itself", 0, "Script window"`);
  execFileSync("C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe", ["/nologo", "/target:winexe", "/r:System.Windows.Forms.dll,System.Drawing.dll", `/out:${portable}`, src]);
  await set({ items: apps.slice(0, 3), maxApps: 0 });
  const names = () => c.js(`[...document.querySelectorAll('.dock__item[data-kind="app"]')].map((b) => b.getAttribute("aria-label"))`);
  const art = (n) => c.js(`document.querySelector('.dock__item[aria-label=${JSON.stringify(n)}] :is(img, .ico__mask)') !== null`);
  extras.push(spawn(portable, { stdio: "ignore" }), spawn("wscript", [script], { stdio: "ignore" }));
  await until(async () => { const l = await names(); return l.includes("Portable Tool") && l.includes("Script window"); }, "programs outside the app list show up", 9000);
  ok((await art("Portable Tool")) && (await art("Script window")), "programs outside the app list show up with name and icon");
  if (shots) await c.shot(join(shots, "strays.png"));
  const labels = async (n) => { const p = await c.at(`.dock__item[aria-label=${JSON.stringify(n)}]`); for (const t of ["mousePressed", "mouseReleased"]) await c.mouse(t, p.x, p.y, { button: "right" }); await until(() => c.js(`!!document.querySelector("[role=menuitem]")`), "menu"); return c.js(`[...document.querySelectorAll("[role=menuitem]")].map((b) => b.textContent.trim())`); };
  const own = await labels("Script window");
  ok(!own.some((l) => /Pin to dock|Open another|administrator/.test(l)) && own.includes("Close window"), "a script can't be pinned or started again, only closed");
  await c.key("Escape"); await sleep(300);
  ok((await labels("Portable Tool")).includes("Pin to dock"), "a portable program can be pinned");
  await c.click(c.text("Pin to dock", "[role=menuitem]"));
  await until(async () => (await saved()).some((i) => i.startsWith("imp:")), "pinned");
  await sleep(600);
  ok((await names()).filter((n) => n === "Portable Tool").length === 1, "pinning keeps its name and adds no double");
  extras.forEach((p) => p.kill());
  await until(async () => { const l = await names(); return l.includes("Portable Tool") && !l.includes("Script window"); }, "closed apps leave, pinned ones stay", 6000);
  console.log("  ok    closed apps leave, pinned ones stay");

  for (const edge of ["bottom", "top", "left", "right"]) {
    await set({ items: apps.slice(0, 60), maxApps: 0, edge });
    const n = await shown(), s = await c.js(`document.querySelector('.dock__item[data-kind="app"]').offsetWidth`);
    ok(n < 60 && n > 5 && s >= base.iconSize * 0.84 && (await inScreen(".dock__pill")), `${edge}: keeps ${n} of 60 apps at a readable size (${s} px)`);
    await open();
    ok((await hidden()).length >= 60 - n && (await inScreen(".more")), `${edge}: the rest is in a popup that fits`);
    if (shots) await c.shot(join(shots, `more-${edge}.png`));
  }
  await set({ items: apps.slice(0, 5), maxApps: 0 });
  ok((await c.js(`!document.querySelector(${JSON.stringify(MORE)})`)), "no button while everything fits");
  ok(!c.errors.length, `no errors ${c.errors.join(" ")}`);
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
  if (shots) await c?.shot(join(shots, "more-fail.png")).catch(() => {});
} finally {
  extras.forEach((p) => p.kill());
  const gone = new Promise((r) => proc?.once("exit", r));
  c?.js(`window.__TAURI_INTERNALS__.invoke("quit")`).catch(() => {});
  await Promise.race([gone, sleep(4000).then(() => proc?.kill())]);
  c?.close();
  await sleep(400);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);
