/**
 * End-to-end acceptance tests against a real debug build.
 *   npx tauri build --debug --no-bundle
 *   node scripts/e2e.mjs path\to\vitrine.exe [--shots dir]
 * Uses its own data folder, launches only charmap.exe, and restores volume and
 * brightness. It never changes the Windows wallpaper, radios or taskbar.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const exe = process.argv[2];
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const PORT = 9333, tmp = mkdtempSync(join(tmpdir(), "vitrine-e2e-"));
let c, proc, shown, pass = 0;
const failed = [];
const start = async () => {
  proc = spawn(exe, { env: { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_ISOLATE: "1", VITRINE_DATA_DIR: join(tmp, "data") }, stdio: "ignore" });
  c = await connect(PORT);
  await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "launcher to start", 15000);
  shown = await skipShow(c);
};
const stop = async () => {
  const gone = new Promise((r) => proc.once("exit", r));
  await c.js(`window.__TAURI_INTERNALS__.invoke("quit")`).catch(() => {});
  c.close();
  await Promise.race([gone, sleep(4000).then(() => proc.kill())]);
  await sleep(300);
};
async function until(f, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve(f()).catch(() => false);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(60);
  }
}
const ok = (v, msg) => { if (!v) throw new Error(msg); };
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
async function test(name, f) {
  const t = Date.now();
  try {
    await f();
    pass++;
    console.log(`  ok    ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failed.push(name);
    console.log(`  FAIL  ${name}: ${e.message}`);
    if (shots) await c.shot(join(shots, `fail-${failed.length}.png`)).catch(() => {});
  }
}
const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const saved = async (s) => (await inv("boot")).sections[s];
const btn = (t, tag) => c.text(t, tag);
const dockIds = () => c.js(`[...document.querySelectorAll('.dock__item[data-kind="app"]')].map((b) => b.getAttribute("aria-label"))`);
const right = (p) => c.mouse("mouseMoved", p.x, p.y).then(() => c.mouse("mousePressed", p.x, p.y, { button: "right" })).then(() => c.mouse("mouseReleased", p.x, p.y, { button: "right" })).then(() => sleep(180));
const menu = async (label) => { await until(() => c.js(`!!${btn(label, "[role=menuitem]")}`), `menu item ${label}`); await sleep(60); await c.click(btn(label, "[role=menuitem]")); };
const tile = (name) => `([...document.querySelectorAll(".tile")].find((t) => t.textContent.trim() === ${JSON.stringify(name)}))`;
const dockItem = (name) => `.dock__item[aria-label=${JSON.stringify(name)}]`;
/** Second app in the dock: the first is the one the tests keep using. */
const SECOND = `(document.querySelectorAll('.dock__item[data-kind="app"]')[1])`;
const openLib = async () => { if (!(await c.js(`!!document.querySelector(".library") && !document.querySelector('.win:has(.library)').inert`))) await c.click(dockItem("App Library")); await until(() => c.js(`document.querySelectorAll(".tile").length > 5`), "library tiles"); await sleep(350); };
const openStudio = async (page) => { await inv("plugin:event|emit", { event: "hotkey", payload: "studio" }); await until(() => c.js(`!!document.querySelector(".studio")`), "studio"); await c.click(btn(page)); await sleep(300); };
const closeWin = async (kind) => { await c.click(`(document.querySelector(${JSON.stringify(kind)})?.closest(".win")?.querySelector(".win__close"))`); await sleep(260); };
const slide = async (label, f) => { const p = await c.at(`([...document.querySelectorAll('[role=slider]')].find((s) => s.getAttribute("aria-label") === ${JSON.stringify(label)}))`); ok(p, `slider ${label}`); await c.drag({ x: p.x, y: p.y }, { x: p.l + p.w * f, y: p.y }, 5, 30); };
const CHARMAP = "C:\\Windows\\System32\\charmap.exe";
let original, profile;

await start();
const firstShow = shown;
original = (await inv("boot")).profile;
await inv("profile_create", { name: "E2E", copyFrom: null });
profile = (await inv("boot")).profiles.at(-1).id;
await inv("profile_activate", { id: profile });
// Someone may be using this PC meanwhile; don't let their clicks hide windows.
await inv("config_save", { profile, section: "windows", value: { stepAside: false } });
await inv("config_save", { profile, section: "general", value: { replaceTaskbar: false } });
// Messages go to plain notifications until the island has its own test.
await inv("config_save", { profile, section: "island", value: { on: false, calls: false } }); // someone may really be in a call
await c.js(`location.reload()`);
await sleep(900);
await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "fresh profile", 15000);
const running = async () => (await inv("windows_list")).filter((w) => w.exe.toLowerCase().endsWith("charmap.exe"));

try {
  console.log("Presentation");
  await test("introduces itself on the first start only", async () => {
    same(firstShow, "Introduction", "first start");
    ok(!(await c.js(`!!document.querySelector(".show")`)), "not after a reload");
  });
  await test("walks through every new feature", async () => {
    await inv("plugin:event|emit", { event: "hotkey", payload: "settings" }); await until(() => c.js(`!!document.querySelector(".settings")`), "settings"); await c.click(btn("About"));
    await c.click(btn("What's new")); await until(() => c.js(`document.querySelector(".show")?.getAttribute("aria-label") === "What's new"`), "presentation");
    const title = () => c.js(`document.querySelector(".show h2")?.textContent`), n = await c.js(`document.querySelectorAll(".show__dots i").length`), seen = [];
    for (let i = 0; i < n; i++) {
      await sleep(900); seen.push(await title());
      if (shots) await c.shot(join(shots, `news-${i + 1}.png`));
      await c.click(".show__next");
    }
    same(seen, ["Widgets.", "Clock.", "Music."], "slides");
    await until(() => c.js(`!document.querySelector(".show")`), "closed");
    await c.click(btn("Tour")); await until(() => c.js(`document.querySelector(".show h2")?.textContent === "This is Vitrine."`), "tour");
    if (shots) for (let i = 0; i < 7; i++) { await sleep(900); await c.shot(join(shots, `intro-${i + 1}.png`)); if (i < 6) await c.click(".show__next"); }
    await c.key("Escape"); await until(() => c.js(`!document.querySelector(".show")`), "Esc closes"); await closeWin(".settings");
  });

  console.log("Application library");
  await test("detects real installed apps with icons", async () => {
    const l = await inv("apps_scan");
    ok(l.length > 20, `only ${l.length} apps`);
    await until(async () => (await inv("apps_scan")).every((a) => a.icon), "icons", 20000);
  });
  await test("imports a program dropped from Explorer", async () => {
    await openLib();
    const p = await c.at(".grid-scroll");
    await inv("plugin:event|emit", { event: "tauri://drag-drop", payload: { paths: [CHARMAP], position: { x: p.x, y: p.y } } });
    await until(async () => (await saved("library"))?.imported?.length === 1, "import");
    same((await saved("library")).imported[0].path, CHARMAP, "path");
  });
  await test("refuses files that aren't programs", async () => {
    const p = await c.at(".grid-scroll");
    await inv("plugin:event|emit", { event: "tauri://drag-drop", payload: { paths: ["C:\\Windows\\win.ini"], position: { x: p.x, y: p.y } } });
    await until(() => c.js(`document.querySelector(".toasts").textContent.includes("Only programs")`), "error message");
    same((await saved("library")).imported.length, 1, "imports");
  });
  await test("searches instantly", async () => {
    await c.click(".searchbox input");
    await c.type("charm");
    await until(() => c.js(`document.querySelector(".tile")?.textContent.trim() === "charmap"`), "result");
  });
  await test("adds favorites and pins from the menu", async () => {
    await right(await c.at(tile("charmap")));
    await menu("Add to favorites");
    await right(await c.at(tile("charmap")));
    await menu("Pin to dock");
    await until(async () => (await saved("library")).favorites.length === 1 && (await saved("dock")).items.some((i) => i.startsWith("imp:")), "saved state");
  });
  await test("sorts by category", async () => {
    await c.click('[aria-label="Search apps"]'); await c.key("Escape"); await sleep(250);
    await c.click('[aria-label="Sort by"]'); await menu("Category");
    await until(() => c.js(`document.querySelectorAll(".grid__title").length > 2`), "category headings");
    await c.click('[aria-label="Sort by"]'); await menu("Name");
    await sleep(350);
  });
  await test("makes a folder by dropping one app on another", async () => {
    const [a, b] = await c.js(`[...document.querySelectorAll(".tile[data-drop^='app:']")].slice(0, 2).map((t) => { const r = t.getBoundingClientRect(); return { x: r.x + r.width * 0.55, y: r.y + 40 }; })`);
    await c.drag(a, b);
    await until(async () => (await saved("library")).folders[0]?.apps.length === 2, "folder");
  });
  await test("renames an app everywhere", async () => {
    await right(await c.at(dockItem("charmap")));
    await menu("Name, category");
    await until(() => c.js(`!!document.querySelector(".details")`), "details window");
    await c.click('.details [aria-label="Name"]', { n: 3 });
    await c.type("Glyph Map"); await c.key("Enter");
    await until(async () => (await dockIds()).includes("Glyph Map"), "dock label");
    await closeWin(".details");
  });

  console.log("Dock");
  await test("magnifies icons and their neighbours", async () => {
    await openLib(); await closeWin(".library");
    const p = await c.at(dockItem("Glyph Map"));
    await c.mouse("mouseMoved", p.x, p.y);
    await sleep(450);
    const s = await c.js(`[...document.querySelectorAll('.dock__item[data-kind="app"] .dock__zoom')].map((z) => +z.style.transform.slice(6, -1))`);
    const m = Math.max(...s), rest = Math.min(...s);
    ok(m > rest * 1.3 && s.some((v) => v > rest * 1.05 && v < m * 0.97), `scales ${s}`);
    await c.mouse("mouseMoved", 900, 200); await c.js(`window.dispatchEvent(new Event("vitrine:pointer-out"))`); await sleep(400);
  });
  await test("reorders by dragging and saves the order", async () => {
    const before = (await saved("dock")).items;
    const p = await c.at(dockItem("Glyph Map")), first = await c.at('.dock__item[data-kind="app"]');
    await c.drag(p, { x: first.l + 4, y: first.y }, 18, 160);
    await until(async () => (await saved("dock")).items[0] === before.at(-1), "new order");
    same((await saved("dock")).items.length, before.length, "count");
  });
  await test("removes an app dragged off the dock", async () => {
    const n = (await saved("dock")).items.length, p = await c.at(SECOND);
    const name = await c.js(`${SECOND}.getAttribute("aria-label")`);
    await c.drag(p, { x: p.x, y: p.y - 420 }, 18);
    await until(async () => (await saved("dock")).items.length === n - 1, `${name} removed`);
  });

  console.log("Launching");
  await test("launches a program from the dock", async () => {
    await sleep(300);
    await c.click(dockItem("Glyph Map"));
    await until(async () => (await running()).length === 1, "charmap window", 9000);
    await until(() => c.js(`!!document.querySelector('${dockItem("Glyph Map")} .dock__dots')`), "running indicator", 5000);
  });
  await test("focuses, minimizes and closes real windows", async () => {
    const [w] = await running();
    await inv("window_action", { hwnd: w.hwnd, action: "minimize" });
    await until(async () => (await running())[0].minimized, "minimized");
    await inv("window_action", { hwnd: w.hwnd, action: "close" });
    await until(async () => !(await running()).length, "closed");
  });
  await test("lets you choose between two windows of one app", async () => {
    for (let n = 1; n <= 2; n++) {
      await right(await c.at(dockItem("Glyph Map"))); await menu(n === 1 ? "Open" : "Open another window");
      await until(async () => (await running()).length === n, `window ${n}`, 9000);
      await until(() => c.js(`document.querySelectorAll('${dockItem("Glyph Map")} .dock__dots i').length === ${n}`), "dots", 5000);
    }
    await until(() => c.js(`document.querySelectorAll('${dockItem("Glyph Map")} .dock__dots i').length === 2`), "two dots", 5000);
    await sleep(300); await c.click(dockItem("Glyph Map"));
    await until(() => c.js(`document.querySelectorAll(".pick").length === 2`), "picker with both windows");
    await until(() => c.js(`document.querySelectorAll(".pick img").length === 2`), "previews");
    if (shots) { await sleep(300); await c.shot(join(shots, "picker.png")); }
    await c.click(dockItem("Glyph Map")); await sleep(300);
    ok(!(await c.js(`!!document.querySelector(".pick")`)), "a second click closes the picker");
    for (const w of await running()) await inv("window_action", { hwnd: w.hwnd, action: "minimize" });
    await until(async () => (await running()).every((w) => w.minimized), "both minimized");
    const wheel = async (d) => { const p = await c.at(dockItem("Glyph Map")); await c.mouse("mouseMoved", p.x, p.y); await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: p.x, y: p.y, deltaX: 0, deltaY: d }); await sleep(350); };
    const picked = () => c.js(`[...document.querySelectorAll(".pick")].findIndex((p) => p.dataset.sel)`);
    await c.mouse("mouseMoved", 900, 200); await c.js(`window.dispatchEvent(new Event("vitrine:pointer-out"))`); await sleep(400);
    await wheel(120); await until(async () => (await picked()) >= 0, "a scrolled window"); const one = await picked();
    await wheel(120); same(await picked(), 1 - one, "next window"); await sleep(700); same(await picked(), 1 - one, "kept while resting");
    if (shots) await c.shot(join(shots, "dock-scroll.png"));
    await wheel(-120); same(await picked(), one, "and back");
    const aim = (await running()).map((w) => w.hwnd).sort((a, b) => a - b)[one];
    await c.click(dockItem("Glyph Map")); await until(async () => (await running()).some((w) => w.hwnd === aim && !w.minimized), "the scrolled window opened");
    same((await running()).filter((w) => !w.minimized).length, 1, "only that one"); ok(!(await c.js(`!!document.querySelector(".pick")`)), "previews closed");
    await inv("window_action", { hwnd: aim, action: "minimize" }); await until(async () => (await running()).every((w) => w.minimized), "minimized again"); await sleep(300);
    const chosen = (await running()).map((w) => w.hwnd).sort((a, b) => a - b)[1];
    await c.click(dockItem("Glyph Map")); await until(() => c.js(`document.querySelectorAll(".pick").length === 2`), "picker again"); await sleep(300);
    await c.click(`(document.querySelectorAll(".pick__open")[1])`);
    await until(async () => (await running()).some((w) => w.hwnd === chosen && !w.minimized), "chosen window opened");
    same((await running()).filter((w) => !w.minimized).length, 1, "only the chosen one");
    await c.click(dockItem("Glyph Map")); await until(() => c.js(`document.querySelectorAll(".pick").length === 2`), "picker for closing"); await sleep(300);
    await c.click(`(document.querySelector(".pick__close"))`);
    await until(async () => (await running()).length === 1, "one closed from the picker");
    await c.key("Escape");
    for (const w of await running()) await inv("window_action", { hwnd: w.hwnd, action: "close" });
    await until(async () => !(await running()).length, "all closed");
  });
  await test("previews windows on hover and hides them again", async () => {
    await right(await c.at(dockItem("Glyph Map"))); await menu("Open");
    await until(() => c.js(`!!document.querySelector('${dockItem("Glyph Map")} .dock__dots')`), "running", 9000);
    await c.mouse("mouseMoved", 900, 300); await sleep(300);
    const p = await c.at(dockItem("Glyph Map")); await c.mouse("mouseMoved", p.x, p.y);
    await until(() => c.js(`document.querySelectorAll(".pick").length === 1`), "preview on hover", 3000);
    await c.mouse("mouseMoved", 900, 300);
    await until(() => c.js(`!document.querySelector(".pick")`), "preview gone", 2000);
    for (const w of await running()) await inv("window_action", { hwnd: w.hwnd, action: "close" });
    await until(async () => !(await running()).length, "closed");
  });
  await test("blocks unsafe launch targets", async () => {
    for (const t of ["javascript:alert(1)", "file:///C:/Windows", "C:\\Windows\\..\\x.exe", "shell:startup"]) ok(await inv("open_target", { target: t }).then(() => false, () => true), t);
    ok(await inv("app_launch", { target: { id: "x", aumid: null, path: "C:\\Windows\\win.ini", args: null } }).then(() => false, () => true), "ini file");
  });

  console.log("Universal search");
  const search = async (q) => { if (!(await c.js(`!!document.querySelector(".search")`))) await inv("plugin:event|emit", { event: "hotkey", payload: "search" }); await until(() => c.js(`document.activeElement?.closest(".search") !== null && !!document.querySelector(".search")`), "search focus"); await c.type(q); };
  const titles = () => c.js(`[...document.querySelectorAll('.search [role=option] b')].map((b) => b.textContent)`);
  await test("finds apps, files and settings live", async () => {
    await search("glyph");
    await until(async () => (await titles())[0] === "Glyph Map", "app result");
    await c.key("Escape"); await c.type("bluetooth");
    await until(async () => (await titles()).some((t) => t.startsWith("Bluetooth")), "setting");
    await c.key("Escape"); await c.type("windows"); await c.click(btn("Files", "[role=tab]"));
    await until(() => c.js(`document.querySelectorAll('.search [role=option]').length > 0 || document.querySelector(".search .empty")?.textContent.startsWith("Nothing")`), "file results", 6000);
  });
  await test("calculates and navigates by keyboard", async () => {
    await c.click(btn("All", "[role=tab]")); await c.key("Escape"); await c.type("12*12");
    await until(async () => (await titles())[0] === "144", "sum");
    await c.key("Escape"); await c.type("set");
    await until(async () => (await titles()).length > 3, "results");
    const at = () => c.js(`[...document.querySelectorAll('.search [role=option]')].findIndex((o) => o.ariaSelected === "true")`);
    await c.key("ArrowDown"); await c.key("ArrowDown"); same(await at(), 2, "after two downs");
    await c.key("ArrowUp"); same(await at(), 1, "after up");
  });
  await test("opens the result with Enter and remembers the search", async () => {
    await c.key("Escape"); await c.type("glyph map"); await until(async () => (await titles())[0] === "Glyph Map", "result"); await c.key("Enter");
    const [w] = await until(async () => { const r = await running(); return r.length && r; }, "charmap window", 9000);
    await inv("window_action", { hwnd: w.hwnd, action: "close" });
    ok((await inv("history_list")).includes("glyph map"), "history");
    ok(!(await c.js(`!!document.querySelector(".search")`)), "search closed");
  });

  console.log("Icon editor");
  const styleOf = (sel) => c.js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); return i && [i.style.getPropertyValue("--plate"), i.style.getPropertyValue("--ir"), i.style.getPropertyValue("--logo")]; })()`);
  await test("styles one app and updates dock, library and search", async () => {
    await sleep(500);
    await right(await c.at(dockItem("Glyph Map"))); await menu("Customize icon");
    await until(() => c.js(`!!document.querySelector(".iconed")`), "editor"); await sleep(300);
    await c.click(`([...document.querySelectorAll(".iconed .presets button")].find((b) => b.textContent === "Neon"))`);
    await c.click(btn("Apply")); await sleep(500);
    const dock = await styleOf(`${dockItem("Glyph Map")} .ico`);
    ok(dock[0].includes("12 13 20"), `dock ${dock}`);
    await openLib(); await c.click(".searchbox input"); await c.type("glyph"); await until(() => c.js(`document.querySelectorAll(".tile").length === 1`), "one tile");
    same(await styleOf(".tile .ico"), dock, "library");
    await c.key("Escape"); await closeWin(".library");
    await search("glyph map"); await until(async () => (await titles())[0] === "Glyph Map", "result");
    same(await styleOf(".search .ico"), dock, "search"); await c.key("Escape"); await c.key("Escape");
  });
  await test("uses an uploaded image as an icon", async () => {
    await sleep(200);
    const svg = join(tmp, "logo.svg"); writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#0a8"/></svg>`);
    await right(await c.at(dockItem("Glyph Map"))); await menu("Customize icon"); await until(() => c.js(`!!document.querySelector(".iconed")`), "editor"); await sleep(350);
    const p = await c.at(".iconed__stage");
    await inv("plugin:event|emit", { event: "tauri://drag-drop", payload: { paths: [svg], position: { x: p.x, y: p.y } } });
    await until(() => c.js(`!!document.querySelector(".iconed .thumbs button[aria-pressed=true]")`), "upload");
    await c.click(btn("Apply"));
    await until(async () => Object.values((await saved("icons")).overrides)[0]?.source?.kind === "asset", "saved asset");
  });

  console.log("Appearance Studio");
  await test("applies a global icon style but keeps individual ones", async () => {
    const mine = await styleOf(`${dockItem("Glyph Map")} .ico`);
    await openStudio("Icons");
    await c.click(`([...document.querySelectorAll(".studio .presets button")].find((b) => b.textContent === "Liquid Glass"))`); await c.click(btn("Apply"));
    await until(async () => (await saved("icons")).global.preset === "liquid", "global style");
    same(await styleOf(`${dockItem("Glyph Map")} .ico`), mine, "override");
    ok((await c.js(`[...document.querySelectorAll('.dock__item[data-kind="app"] .ico')].filter((i) => i.style.getPropertyValue("--plate").includes("246 247 251")).length`)) > 2, "others changed");
  });
  const others = (v) => c.js(`[...document.querySelectorAll('.dock__item[data-kind="app"] .ico')].slice(1, 6).map((i) => i.style.getPropertyValue(${JSON.stringify(v)}))`);
  await test("recolors every icon in one click, then goes dark", async () => {
    await openStudio("Icons");
    await c.click('.swatches [aria-label="Green"]'); await sleep(300);
    ok((await others("--plate")).every((p) => p.includes("linear-gradient") && p === p.replace("246 247 251", "")), "green plates");
    same(new Set(await others("--logo")).size, 1, "one shared logo color");
    await c.click(`([...document.querySelectorAll(".looks button")].find((b) => b.textContent === "Dark"))`);
    await until(async () => new Set(await others("--logo")).size > 2, "each app's own color on dark tiles");
    if (shots) await c.shot(join(shots, "icons-dark.png"));
    await c.click(btn("Circle", "[role=radio]")); await sleep(200);
    ok((await others("--ir")).every((r) => r === "50%"), "round icons");
    await c.click(btn("Reset")); await sleep(200);
  });
  await test("adds a menu bar with a working calendar", async () => {
    await openStudio("Menu bar"); await c.click('[role=switch][aria-label="Show the menu bar"]'); await sleep(500);
    await c.click(btn("24-hour", "[role=radio]")); await c.click(btn("Apply"));
    await until(async () => (await saved("bar"))?.on && (await saved("bar")).hours === "24", "saved bar");
    const r = await c.at(".bar"); ok(r.t === 0 && r.h === 30 && r.w > 1000, JSON.stringify(r));
    await until(() => c.js(`document.querySelector('.bar [aria-label="Mute"], .bar [aria-label="Unmute"]') !== null`), "volume in the bar", 6000);
    await c.click(".bar__clock"); await until(() => c.js(`document.querySelectorAll(".cal [data-today]").length === 1`), "today marked");
    const month = await c.js(`document.querySelector(".cal h3").textContent`); await c.click(btn("Next month")); ok((await c.js(`document.querySelector(".cal h3").textContent`)) !== month, "month changes");
    await sleep(300); if (shots) await c.shot(join(shots, "bar-calendar.png"));
    await c.key("Escape"); await sleep(250); ok(!(await c.js(`!!document.querySelector(".cal")`)), "calendar closed");
  });
  await test("moves the window buttons and changes the font", async () => {
    await openStudio("Interface"); await c.click(btn("Left, colored", "[role=radio]")); await sleep(300);
    const [x, close] = await c.js(`(() => { const w = document.querySelector(".win:has(.studio)").getBoundingClientRect(), b = document.querySelector(".win:has(.studio) .win__close").getBoundingClientRect(); return [w.x, b.x]; })()`);
    ok(close - x < 40, "close button on the left");
    same(await c.js(`[...document.querySelectorAll(".win:has(.studio) .win__buttons button")].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((b) => b.getAttribute("aria-label"))`), ["Close", "Minimize", "Maximize"], "button order");
    await c.click('.select[aria-label="Font"]'); await menu("Georgia"); await sleep(150);
    ok((await c.js(`getComputedStyle(document.body).fontFamily`)).startsWith("Georgia"), "font");
    if (shots) await c.shot(join(shots, "interface.png"));
    await c.click(btn("Reset")); await sleep(200);
  });
  await test("previews live, and Cancel puts everything back", async () => {
    await openStudio("Glass");
    const before = await saved("appearance"), acc = () => c.js(`getComputedStyle(document.documentElement).getPropertyValue("--g-alpha")`), was = await acc();
    await slide("Transparency", 0.05);
    await until(async () => (await acc()) !== was, "live change");
    same((await saved("appearance")) ?? null, before ?? null, "nothing saved yet");
    await c.click(btn("Cancel")); await sleep(500);
    same(await acc(), was, "restored");
  });
  await test("applies themes and typed HEX and RGB colors", async () => {
    await openStudio("Themes"); await c.click(btn("Orchid, dark")); await c.click(btn("Colors"));
    await c.click(btn("Accent,")); await c.click(".picker__inputs input", { n: 3 }); await c.type("#2fA7a0"); await c.key("Enter");
    await until(() => c.js(`getComputedStyle(document.documentElement).getPropertyValue("--accent") === "#2fa7a0"`), "accent");
    await c.click(`(document.querySelectorAll(".picker__inputs input")[1])`, { n: 3 }); await c.type("255"); await c.key("Enter");
    await until(() => c.js(`getComputedStyle(document.documentElement).getPropertyValue("--accent") === "#ffa7a0"`), "red channel");
    await c.key("Escape"); await c.click(btn("Apply"));
    await until(async () => (await saved("appearance"))?.dark.accent === "#ffa7a0", "saved theme");
    await c.click(btn("Save as preset"));
    await until(async () => (await saved("appearance")).custom.length === 1, "preset");
  });
  for (const edge of ["Left", "Top", "Right", "Bottom"]) await test(`moves the dock to the ${edge.toLowerCase()}`, async () => {
    await openStudio("Dock"); await c.click(btn(edge, "[role=radio]")); await c.click(btn("Apply")); await sleep(550);
    same((await saved("dock")).edge, edge.toLowerCase(), "saved edge");
    const r = await c.at(".dock__pill"), [W, H] = await c.js(`[innerWidth, innerHeight]`);
    const near = { Left: r.l < 40, Top: r.t < 80, Right: r.l + r.w > W - 40, Bottom: r.t + r.h > H - 120 }[edge];
    ok(near && (edge === "Left" || edge === "Right" ? r.h > r.w : r.w > r.h) && r.l >= 0 && r.t >= 0 && r.l + r.w <= W && r.t + r.h <= H, JSON.stringify(r));
    if (shots) await c.shot(join(shots, `dock-${edge.toLowerCase()}.png`));
  });
  await test("shows a gradient as a live wallpaper layer and removes it", async () => {
    await openStudio("Wallpaper"); await c.click(btn("Gradient", "[role=radio]")); await c.click(btn("Live layer", "[role=radio]")); await c.click(btn("Apply"));
    const pages = () => fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.filter((p) => p.url.includes("#stage")).length);
    await until(async () => (await pages()) === 1, "stage window", 6000);
    await c.click(btn("Windows", "[role=radio]")); await c.click(btn("Apply"));
    await until(async () => (await pages()) === 0, "stage closed", 6000);
  });

  await test("changes the live wallpaper between day and night", async () => {
    await sleep(600); // the last change is still being saved
    const icon = (n) => join(process.cwd(), "src-tauri", "icons", n);
    const day = await inv("asset_import", { path: icon("icon.png"), kind: "wallpaper" }), night = await inv("asset_import", { path: icon("128x128.png"), kind: "wallpaper" });
    await inv("config_save", { profile, section: "wallpaper", value: { source: "image", target: "live", asset: day.id, night: night.id } });
    const look = await saved("appearance"); await inv("config_save", { profile, section: "appearance", value: { ...look, mode: "light" } });
    await c.js(`location.reload()`); await sleep(900); await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "reload", 15000);
    let s; await until(async () => { s = await connect(PORT, (u) => u.includes("#stage"), 2); return true; }, "stage window", 8000);
    const shows = (a) => until(() => s.js(`(() => { const i = [...document.querySelectorAll("img")]; return i.length === 1 && i[0].src.includes(${JSON.stringify(a.id)}); })()`), `${a.name}`, 8000);
    await shows(day);
    await openStudio("Wallpaper"); ok(await c.js(`document.querySelector('[role=switch][aria-label="Use another wallpaper in dark mode"]').getAttribute("aria-checked") === "true"`), "setting on"); if (shots) await c.shot(join(shots, "day-night.png")); await closeWin(".studio");
    await inv("plugin:event|emit", { event: "hotkey", payload: "search" }); await until(() => c.js(`!!document.querySelector(".search input")`), "search"); await sleep(200); await c.type("dark"); await sleep(500);
    await c.click(btn("Switch between light and dark", "[role=option]")); await shows(night);
    s.close(); await inv("config_save", { profile, section: "wallpaper", value: { source: "system" } }); await inv("config_save", { profile, section: "appearance", value: look });
    await c.js(`location.reload()`); await sleep(900); await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "reload", 15000);
    await openStudio("Wallpaper");
  });

  await test("puts widgets on the wallpaper", async () => {
    await closeWin(".studio"); await inv("plugin:event|emit", { event: "hotkey", payload: "settings" }); await until(() => c.js(`!!document.querySelector(".settings")`), "settings"); await c.click(btn("Widgets")); await sleep(300);
    const kinds = ["Clock", "Music", "Calendar", "Weather", "PC stats", "Note"];
    for (const k of kinds) { await c.click(`([...document.querySelectorAll(".kinds button")].find((b) => b.textContent === "${k}"))`); await sleep(120); }
    await until(async () => (await saved("widgets"))?.list.length === 6, "six widgets"); if (shots) await c.shot(join(shots, "widgets-settings.png"));
    let s; await until(async () => { s = await connect(PORT, (u) => u.includes("#stage"), 2); return true; }, "desktop layer", 8000);
    await until(() => s.js(`document.querySelectorAll(".wgat").length === 6`), "all of them on the desktop"); await sleep(2600);
    ok(await s.js(`[...document.querySelectorAll(".wgat")].every((e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.x >= -1 && r.y >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })`), "inside the screen");
    ok(await s.js(`document.fonts.check("16px 'Outfit Variable'") && getComputedStyle(document.body).backgroundColor === "rgba(0, 0, 0, 0)"`), "font loaded, background clear");
    ok(await s.js(`document.querySelector("[data-kind=pc] .wg__gauge:nth-child(2) b").textContent !== "0%"`), "memory is read");
    if (shots) { await s.js(`document.body.style.background = "linear-gradient(120deg,#101018,#5b2030 60%,#1d2a3a)"`); await sleep(200); await s.shot(join(shots, "widgets.png")); await s.js(`document.body.style.background = ""`); }
    const box = () => s.js(`(() => { const r = document.querySelector("[data-kind=note]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const a = await box(); await s.drag(a, { x: a.x - 300, y: a.y + 260 }, 12); const b = await box();
    ok(Math.abs(b.x - a.x + 300) < 3 && Math.abs(b.y - a.y - 260) < 3, `dragged from ${a.x},${a.y} to ${b.x},${b.y}`);
    const spot = await until(async () => { const n = (await saved("widgets")).list.find((w) => w.kind === "note"); return n.x !== 0.5 && n; }, "new place saved"); await sleep(500);
    const d = await box(); ok(Math.abs(d.x - b.x) < 2 && spot.y > 0.3, "stays where it was dropped");
    const m = (type) => s.mouse(type, d.x, d.y, { button: "right" }); await m("mousePressed"); await m("mouseReleased");
    await until(() => c.js(`document.querySelector(".settings textarea")?.value === "Write something here"`), "right-click opens its settings");
    await c.click('[aria-label="Delete widget"]'); await until(() => s.js(`!document.querySelector("[data-kind=note]")`), "deleted");
    await c.click('[role=switch][aria-label="Show widgets"]'); s.close();
    await until(async () => !(await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json())).some((p) => p.url.includes("#stage")), "layer closed", 6000);
    await closeWin(".settings"); await openStudio("Wallpaper");
  });

  console.log("Windows");
  await test("keeps several windows open and stacks the active one on top", async () => {
    await openLib();
    same(await c.js(`document.querySelectorAll(".win").length`), 2, "open windows");
    ok(await c.js(`+document.querySelector(".win:has(.library)").style.zIndex > +document.querySelector(".win:has(.studio)").style.zIndex`), "z order");
    await closeWin(".studio");
  });
  const box = () => c.js(`(() => { const r = document.querySelector(".win:has(.library)").getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  await test("drags and resizes", async () => {
    const a = await box();
    await c.drag({ x: a.x + 260, y: a.y + 22 }, { x: a.x + 180, y: a.y - 38 }); await sleep(400);
    const b = await box(); same([b.x - a.x, b.y - a.y], [-80, -60], "moved");
    await c.drag({ x: b.x + b.w - 4, y: b.y + b.h - 4 }, { x: b.x + b.w - 104, y: b.y + b.h - 64 }); await sleep(400);
    const d = await box(); same([d.w - b.w, d.h - b.h], [-100, -60], "resized");
  });
  await test("snaps, maximizes, restores and minimizes", async () => {
    const a = await box();
    await c.drag({ x: a.x + 200, y: a.y + 22 }, { x: 1, y: 420 }, 20); await sleep(500);
    const s = await box(), W = await c.js(`innerWidth`); ok(s.x < 20 && Math.abs(s.w - W / 2) < 30, `snapped ${JSON.stringify(s)}`);
    await c.click(btn("Maximize")); await sleep(500); ok((await box()).w > W - 30, "maximized");
    await c.click(btn("Restore")); await sleep(500); same((await box()).w, a.w, "restored width");
    await c.click(btn("Minimize")); await sleep(700); ok(await c.js(`document.querySelector(".win:has(.library)").inert`), "minimized");
    await c.click(dockItem("App Library")); await sleep(600); ok(!(await c.js(`document.querySelector(".win:has(.library)").inert`)), "brought back");
    await closeWin(".library");
  });

  console.log("Control Center");
  const vol = async () => (await inv("status", { parts: ["volume", "brightness"] }));
  await test("changes the real system volume and mute", async () => {
    const was = (await vol()).volume;
    if (!was.available) return console.log("        no audio device, skipped");
    await inv("plugin:event|emit", { event: "hotkey", payload: "control" }); await until(() => c.js(`!!document.querySelector('.cc [aria-label="Volume"][tabindex="0"]')`), "volume slider");
    await sleep(400); await slide("Volume", 0.5);
    await until(async () => Math.abs((await vol()).volume.value.level - 0.5) < 0.04, "system volume");
    await inv("volume_set", { level: was.value.level, muted: was.value.muted });
  });
  await test("changes the real screen brightness where supported", async () => {
    const was = (await vol()).brightness;
    if (!was.available) return ok(await until(() => c.js(`document.querySelector('[data-panel=brightness]').textContent.includes("Unavailable")`), "reason"), "reason");
    await until(() => c.js(`!!document.querySelector('.cc [aria-label="Brightness"][tabindex="0"]')`), "slider"); await slide("Brightness", 0.85);
    // Either the screen really changed, or the control now says it can't.
    const r = await until(async () => { const b = (await vol()).brightness; return (!b.available || Math.abs(b.value.level - 0.85) < 0.06) && b; }, "a truthful result", 6000);
    if (!r.available) { console.log("        this monitor ignores brightness commands; the panel says so"); return ok(await until(() => c.js(`document.querySelector("[data-panel=brightness]").textContent.includes("ignores")`), "reason", 8000), "reason"); }
    await inv("brightness_set", { level: was.value.level });
  });
  await test("explains what it can't do", async () => {
    ok(await c.js(`document.querySelector("[data-panel=dnd]").textContent.includes("no public control")`), "do not disturb");
    const b = (await inv("status", { parts: ["battery"] })).battery;
    if (!b.available) ok(await c.js(`document.querySelector("[data-panel=battery]").textContent.includes(${JSON.stringify(b.reason)})`), "battery");
  });
  await test("reorders, resizes and hides panels", async () => {
    await c.click(btn("Edit controls")); await sleep(300);
    const a = await c.at("[data-panel=wifi]"), b = await c.at("[data-panel=battery]");
    await c.drag({ x: a.l + 8, y: a.y }, { x: b.x + 40, y: b.y }, 16, 500);
    await until(async () => (await saved("control")).panels[0].id !== "wifi", "order");
    await sleep(600); await c.click(btn("Resize Bluetooth")); await sleep(600); await c.click(btn("Hide Display")); await sleep(600); await c.click(btn("Done"));
    await until(async () => { const p = (await saved("control")).panels; return p.find((x) => x.id === "bluetooth").size === "l" && !p.find((x) => x.id === "display").visible; }, "saved panels");
    if (shots) await c.shot(join(shots, "control.png"));
    await c.key("Escape"); await sleep(250); ok(!(await c.js(`!!document.querySelector(".cc")`)), "closed with Escape");
  });

  console.log("Dynamic Island");
  const view = () => c.js(`document.querySelector(".isl")?.dataset.view`);
  const island = async (name) => { if (shots) { await sleep(450); await c.shot(join(shots, `island-${name}.png`), { x: 660, y: 0, width: 600, height: 230 }); } };
  await test("shows messages in the island instead of a notification", async () => {
    await openStudio("Island"); await c.click('[role=switch][aria-label="Show the island"]'); await c.click(btn("Apply"));
    await until(async () => (await view()) === "message", "message");
    await until(() => c.js(`document.querySelector(".isl").textContent.includes("applied") && !document.querySelector(".toasts").textContent`), "text moved");
    await island("message"); await closeWin(".studio");
    await until(async () => ["idle", "music"].includes(await view()), "back to rest", 8000); await island(await view());
  });
  await test("reacts when the system volume changes", async () => {
    const was = (await vol()).volume;
    if (!was.available) return console.log("        no audio device, skipped");
    const to = was.value.level > 0.5 ? was.value.level - 0.1 : was.value.level + 0.1;
    await inv("volume_set", { level: to, muted: false });
    try {
    await until(async () => (await view()) === "moment", "volume in the island");
    await until(async () => Math.abs(+(await c.js(`document.querySelector(".isl__meter")?.getAttribute("aria-valuenow")`)) - Math.round(to * 100)) <= 1, "matching level");
    await island("volume");
    } finally { await inv("volume_set", { level: was.value.level, muted: was.value.muted }); }
    await until(async () => (await view()) !== "moment", "shrinks again", 5000);
  });
  await test("opens on hover with music controls or the time", async () => {
    const small = await c.at(".isl"); await c.mouse("mouseMoved", small.x, small.y);
    await until(async () => ["song", "glance"].includes(await view()), "open", 3000); await sleep(500);
    const big = await c.at(".isl"); ok(big.w > 360 && big.h > 70 && Math.abs(big.x - small.x) < 2, JSON.stringify(big));
    const m = (await inv("status", { parts: ["mediaInfo"] })).mediaInfo.value;
    if (m?.title) ok(await c.js(`document.querySelector(".isl").textContent.includes(${JSON.stringify(m.title)})`), "song title");
    await island(await view());
    await c.mouse("mouseMoved", 900, 600);
    await until(async () => ["idle", "music"].includes(await view()), "closed", 3000);
  });
  await test("runs a timer that can be paused, extended and stopped", async () => {
    // Its size follows the music, so aim at the top edge and try again if it just changed.
    const hover = async () => {
      const isOpen = async () => ["song", "glance"].includes(await view());
      for (let i = 0; i < 5 && !(await isOpen()); i++) { await c.mouse("mouseMoved", 900, 600); await sleep(300); const p = await c.at(".isl"); await c.mouse("mouseMoved", p.x, p.t + 12); await until(isOpen, "open", 1500).catch(() => {}); }
      ok(await isOpen(), `stays ${await view()}`); await sleep(450);
    };
    const time = () => c.js(`document.querySelector(".isl__time")?.textContent`);
    // The PC's own mouse can close the island in between; then open it again.
    const press = async (label) => { for (let i = 0; ; i++) { await hover(); if (label.includes("minute") && !(await c.js(`!!document.querySelector(".isl__pick")`))) { await c.click(".isl [aria-label=Timer]"); await sleep(450); } if (await c.at(`.isl [aria-label="${label}"]`)) break; ok(i < 4, `no button ${label}`); } if (label.includes("minute")) await island("timer-pick"); await c.click(`.isl [aria-label="${label}"]`); };
    await press("5 minute timer"); await until(async () => /^(5:00|4:5\d)$/.test(await time()), "counting"); await sleep(400); await island("timer");
    await press("Pause timer"); await sleep(200); const held = await time(); await sleep(1500); same(await time(), held, "stands still");
    await hover(); await c.click(btn("+1 min")); await until(async () => (await time()).startsWith(held === "5:00" ? "6" : "5"), "a minute more");
    await press("Resume timer"); await c.mouse("mouseMoved", 900, 600); await until(async () => ["timer", "music"].includes(await view()), "small", 3000); ok(await c.js(`/^5:|^6:/.test(document.querySelector(".isl__tag")?.textContent)`), "time in the pill"); await island("timer-small");
    await press("Stop timer"); await until(async () => !(await c.js(`!!document.querySelector(".isl__count")`)), "gone"); await c.mouse("mouseMoved", 900, 600); await until(async () => ["idle", "music", "call"].includes(await view()), "closed", 3000);
  });
  await test("starts a timer from search and rings at the end", async () => {
    await inv("plugin:event|emit", { event: "hotkey", payload: "search" }); await until(() => c.js(`!!document.querySelector(".search input")`), "search"); await sleep(200);
    await c.type("timer 2s"); await until(() => c.js(`document.querySelector(".search [role=option] b")?.textContent.startsWith("Start a 0:02 timer")`), "suggestion"); await c.key("Enter");
    await until(async () => (await view()) === "alarm", "alarm", 6000); await sleep(400); await island("alarm");
    await c.click('.isl [aria-label="Stop timer"]'); await until(async () => (await view()) !== "alarm", "stopped");
  });
  await test("sits inside the menu bar and can hide while idle", async () => {
    const r = await c.at(".isl"), b = await c.at(".bar"); ok(r.t < b.t + b.h, "in the bar");
    await right(r); await menu("Customize island"); await until(() => c.js(`!!document.querySelector(".studio")`), "studio"); await sleep(300);
    await c.click(btn("Hidden", "[role=radio]")); await c.click(btn("Glass", "[role=radio]")); await sleep(300);
    ok(await c.js(`!!document.querySelector(".isl--glass")`), "glass look"); await c.click(btn("Black", "[role=radio]")); await c.click(btn("Small pill", "[role=radio]")); await c.click(btn("Notch", "[role=radio]")); await sleep(700);
    ok(await c.js(`document.querySelector(".isl").dataset.shape === "notch" && Math.abs(document.querySelector(".isl").getBoundingClientRect().top) < 1`), "notch at the edge"); await island("notch"); await c.click(btn("Reset")); await sleep(200);
    await c.click('[role=switch][aria-label="Show the island"]'); await c.click(btn("Apply")); await until(async () => !(await c.js(`!!document.querySelector(".isl")`)), "island off"); await closeWin(".studio");
  });

  console.log("Alt+Tab");
  await test("draws the switcher in every layout and follows the selection", async () => {
    const list = (await inv("windows_list")).slice(0, 5); ok(list.length > 1, "needs two open windows");
    const send = (payload) => inv("plugin:event|emit", { event: "switcher", payload });
    for (const [name, layout] of [["Previews", "previews"], ["Icons", "icons"], ["List", "list"]]) {
      await openStudio("Alt+Tab"); await c.click(btn(name, "[role=radio]")); await sleep(150);
      await send({ open: true, index: 1, windows: list });
      await until(() => c.js(`document.querySelectorAll(".sw--${layout} .sw__item").length === ${list.length}`), layout);
      ok(await c.js(`document.querySelectorAll(".sw__item")[1].ariaSelected === "true"`), "second window selected");
      await send({ open: true, index: 0 }); await until(() => c.js(`document.querySelectorAll(".sw__item")[0].ariaSelected === "true"`), "selection moved");
      if (shots) { await sleep(500); await c.shot(join(shots, `switcher-${layout}.png`)); }
      await send({ open: false }); await until(() => c.js(`!document.querySelector(".sw")`), "closed");
    }
    await send({ open: true, index: 0, windows: list }); await sleep(40); await send({ open: false }); await sleep(200);
    ok(!(await c.js(`!!document.querySelector(".sw")`)), "a quick tap shows nothing");
    await c.click(btn("Reset")); await sleep(150); await closeWin(".studio");
  });

  await test("steps through the real windows one at a time and switches", async () => {
    const key = (k) => inv("switcher_test", { key: k }), at = () => c.js(`[...document.querySelectorAll(".sw__item")].findIndex((e) => e.ariaSelected === "true")`);
    await key("tab"); await until(() => c.js(`document.querySelectorAll(".sw__item").length > 1`), "panel");
    const n = await c.js(`document.querySelectorAll(".sw__item").length`), first = await at(); ok(first <= 1, `starts at ${first}`);
    await key("tab"); await until(async () => (await at()) === (first + 1) % n, "one step per Tab");
    await key("back"); await until(async () => (await at()) === first, "one step back");
    await key("escape"); await until(() => c.js(`!document.querySelector(".sw")`), "cancelled");
  });

  console.log("Updates");
  await test("announces a newer release and can skip it", async () => {
    let tag = "v99.0.0";
    c.on("Fetch.requestPaused", (p) => void c.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }, { name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ tag_name: tag, body: "Notes", assets: [{ browser_download_url: `https://github.com/rniloz/vitrine/releases/download/${tag}/Vitrine_x64-setup.exe` }] })).toString("base64") }));
    await c.send("Fetch.enable", { patterns: [{ urlPattern: "https://api.github.com/*" }] });
    await inv("plugin:event|emit", { event: "hotkey", payload: "settings" }); await until(() => c.js(`!!document.querySelector(".settings")`), "settings"); await c.click(btn("About"));
    await c.click(btn("Check for updates"));
    await until(() => c.js(`document.querySelector(".update")?.textContent.includes("99.0.0")`), "notification", 6000);
    await sleep(400); if (shots) await c.shot(join(shots, "update.png"));
    await c.click(btn("Skip this version")); await until(async () => (await saved("general")).skipVersion === "99.0.0", "skipped"); await sleep(300);
    ok(!(await c.js(`!!document.querySelector(".update")`)), "card closed");
    tag = "v0.9.0"; await c.click(btn("Check for updates")); await until(() => c.js(`document.querySelector(".settings").textContent.includes("You have the latest version")`), "up to date");
    ok(!(await c.js(`!!document.querySelector(".update")`)), "no card for an older release");
    await c.send("Fetch.disable"); await closeWin(".settings");
  });
  await test("understands the real GitHub release", async () => {
    const r = await c.js(`fetch("https://api.github.com/repos/rniloz/vitrine/releases/latest").then((r) => r.json()).then((j) => [j.tag_name, j.assets.map((a) => a.browser_download_url)])`);
    ok(/^v\d+\.\d+\.\d+$/.test(r[0]) && r[1].some((u) => u.startsWith("https://github.com/rniloz/vitrine/releases/download/") && u.endsWith("-setup.exe")), JSON.stringify(r));
  });

  console.log("Profiles and persistence");
  const file = join(tmp, "p.vitrine");
  let snap;
  await test("exports and imports a profile with its images", async () => {
    await sleep(400);
    same(await inv("profile_export", { id: profile, path: file }), 1, "images exported");
    const l = await inv("profile_import", { path: file }), id = l.at(-1).id;
    ok(existsSync(file) && l.at(-1).name === "E2E", "imported");
    snap = (await inv("boot")).sections;
    const copy = (await inv("profile_activate", { id })).sections;
    same(copy, snap, "identical settings");
    await inv("profile_activate", { id: profile }); await inv("profile_delete", { id });
  });
  await test("rejects damaged profile files", async () => {
    writeFileSync(join(tmp, "bad.vitrine"), "nonsense");
    ok(await inv("profile_import", { path: join(tmp, "bad.vitrine") }).then(() => false, (e) => String(e).includes("isn't a Vitrine profile")), "message");
  });
  await test("registers its global shortcuts", async () => {
    const r = await inv("shortcuts_apply", { bindings: { search: "Alt+Space", library: "Alt+Shift+KeyL", control: "Alt+Shift+KeyC", studio: "Alt+Shift+KeyS", dock: "Alt+Shift+KeyD" } });
    if (Object.keys(r).length) console.log("        in use by other apps:", JSON.stringify(r));
    // Taken combinations are fine as long as the app says so (Vitrine itself may be running).
    ok(Object.values(r).every((m) => m.includes("already uses")), JSON.stringify(r));
  });
  await test("restores everything after a restart", async () => {
    const dock = await dockIds(), look = await styleOf(`${dockItem("Glyph Map")} .ico`);
    await stop(); await start(); await sleep(900);
    same((await inv("boot")).sections, snap, "settings");
    ok((await dockIds())[0] === dock[0] && dock[0] === "Glyph Map", "dock order");
    same(await styleOf(`${dockItem("Glyph Map")} .ico`), look, "icon");
    ok(await c.js(`(async () => { const i = document.querySelector(${JSON.stringify(`${dockItem("Glyph Map")} img, ${dockItem("Glyph Map")} .ico__mask`)}); const u = i.src || i.style.maskImage.slice(5, -2); return (await fetch(u)).ok; })()`), "custom image still loads");
  });
  await test("runs without console errors", async () => same(c.errors, [], "errors"));
} finally {
  await inv("profile_activate", { id: original }).catch(() => {});
  await inv("profile_delete", { id: profile }).catch(() => {});
  await stop();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
