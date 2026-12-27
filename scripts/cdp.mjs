/** Minimal DevTools client for driving a debug build (VITRINE_DEBUG_PORT). */
import { writeFileSync } from "node:fs";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Closes the introduction or What's new; returns which one was there. */
export async function skipShow(c) {
  for (let i = 0; i < 200; i++) {
    const s = await c.js(`document.querySelector(".show")?.getAttribute("aria-label") ?? (localStorage.getItem("vitrine.news") ? "none" : "")`).catch(() => "");
    if (s === "none") return null;
    if (s) {
      await sleep(500);
      await c.click(".show__close");
      await sleep(400);
      return s;
    }
    await sleep(100);
  }
  throw new Error("The presentation never opened");
}
/** A copy that is just closing still answers, so a lost connection is tried again. */
export async function connect(port, match, tries) {
  for (let i = 0; ; i++) {
    try { return await attach(port, match, tries); } catch (e) { if (i > 4 || !/closed/.test(e.message)) throw e; await sleep(400); }
  }
}
async function attach(port = 9333, match = (u) => !u.includes("#stage"), tries = 60) {
  let page;
  for (let i = 0; i < tries && !page; i++) {
    page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((p) => p.type === "page" && match(p.url))).catch(() => null);
    if (!page) await sleep(250);
  }
  if (!page) throw new Error("No debuggable Vitrine window found");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("The connection closed")); });
  let id = 0;
  const wait = new Map(), errors = [], hooks = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = wait.get(d.id); wait.delete(d.id); if (d.error) w.no(new Error(d.error.message)); else w.ok(d.result); }
    else if (hooks.has(d.method)) hooks.get(d.method)(d.params);
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(`${d.params.entry.text} ${d.params.entry.url ?? ""}`);
  };
  ws.onclose = () => { wait.forEach((w) => w.no(new Error("The connection closed"))); wait.clear(); };
  const send = (method, params = {}) => new Promise((ok, no) => { if (ws.readyState !== 1) return no(new Error("The connection closed")); const n = ++id; wait.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params })); });
  await send("Runtime.enable");
  await send("Log.enable");
  const js = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.exception?.value ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const mouse = (type, x, y, o = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: o.button ?? (type === "mouseMoved" && !o.down ? "none" : "left"), buttons: o.down || type === "mousePressed" ? (o.button === "right" ? 2 : 1) : 0, clickCount: o.n ?? 1, pointerType: "mouse" });
  const at = (sel) => js(`(() => { const e = ${sel.startsWith("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return null; e.scrollIntoView?.({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, l: r.x, t: r.y }; })()`);
  const text = (t, tag = "button") => `([...document.querySelectorAll(${JSON.stringify(tag)})].find((b) => (b.getAttribute("aria-label") || b.textContent || "").trim().startsWith(${JSON.stringify(t)}) && b.offsetParent !== null))`;
  const click = async (sel, o = {}) => {
    const p = await at(sel);
    if (!p) throw new Error(`Nothing matches ${sel}`);
    await mouse("mouseMoved", p.x, p.y);
    await mouse("mousePressed", p.x, p.y, o);
    await mouse("mouseReleased", p.x, p.y, o);
    await sleep(o.wait ?? 120);
    return p;
  };
  const drag = async (a, b, steps = 14, hold = 60) => {
    await mouse("mouseMoved", a.x, a.y);
    await mouse("mousePressed", a.x, a.y);
    for (let i = 1; i <= steps; i++) { await mouse("mouseMoved", a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, { down: true }); await sleep(12); }
    await sleep(hold);
    await mouse("mouseReleased", b.x, b.y);
    await sleep(80);
  };
  const key = async (k, mods = 0, code = k) => {
    const vk = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Tab: 9 }[k];
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers: mods, windowsVirtualKeyCode: vk, text: type === "keyDown" && k === "Enter" ? "\r" : undefined });
    await sleep(60);
  };
  const type = async (s) => { for (const c of s) { await send("Input.insertText", { text: c }); await sleep(18); } };
  const shot = async (file, clip) => {
    const r = await send("Page.captureScreenshot", { format: "png", clip: clip && { scale: 1, ...clip } });
    writeFileSync(file, Buffer.from(r.data, "base64"));
  };
  const on = (method, f) => hooks.set(method, f);
  return { on, send, js, mouse, at, text, click, drag, key, type, shot, errors, close: () => ws.close() };
}
