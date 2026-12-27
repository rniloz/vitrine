/**
 * Checks where the widgets really are among the windows. Shows the desktop and
 * moves the pointer for a few seconds, then puts both back:
 *   node scripts/e2e-desktop.mjs path\to\vitrine.exe
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const PORT = 9341, tmp = mkdtempSync(join(tmpdir(), "vitrine-desk-"));
let c, s, proc, code = 0;
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
async function until(f, what, ms = 15000) {
  for (const end = Date.now() + ms; ; await sleep(80)) {
    const v = await Promise.resolve().then(f).catch(() => false);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
  }
}
const start = async (isolate) => {
  const env = { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_DATA_DIR: join(tmp, "data") };
  if (isolate) env.VITRINE_ISOLATE = "1";
  proc = spawn(process.argv[2], { env, stdio: "ignore" });
  c = await connect(PORT);
  await until(() => c.js(`document.querySelectorAll(".dock__item").length > 3`), "launcher");
  await skipShow(c);
};
const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const stop = async () => {
  const gone = new Promise((r) => proc.once("exit", r));
  inv("quit").catch(() => {});
  await Promise.race([gone, sleep(4000).then(() => proc.kill())]);
  c.close();
  await sleep(400);
};
/** Prints: windows above the layer, whether the desktop is right below, and whether clicks pass at two points. */
const PS = `Add-Type 'using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;public class K{public struct P{public int X,Y;}delegate bool E(IntPtr h,IntPtr l);[DllImport("user32.dll")]static extern bool EnumWindows(E e,IntPtr l);[DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]static extern long GetWindowLongPtrW(IntPtr h,int i);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern bool GetCursorPos(out P p);
static List<IntPtr> All(){var o=new List<IntPtr>();EnumWindows((h,l)=>{if(IsWindowVisible(h))o.Add(h);return true;},IntPtr.Zero);return o;}static string C(IntPtr h){var b=new StringBuilder(99);GetClassName(h,b,99);return b.ToString();}
static IntPtr Stage(int pid){foreach(var h in All()){int p;GetWindowThreadProcessId(h,out p);var b=new StringBuilder(99);GetWindowText(h,b,99);if(p==pid&&b.ToString()=="Vitrine wallpaper")return h;}return IntPtr.Zero;}
public static string Order(int pid){var l=All();var s=Stage(pid);int i=l.IndexOf(s);if(i<0)return "none";string n=i+1<l.Count?C(l[i+1]):"";int d=l.FindIndex(h=>C(h)=="Progman"||C(h)=="WorkerW");return i+" "+n+" top="+((GetWindowLongPtrW(s,-20)&8)!=0)+" desk="+d;}
public static bool Passes(int pid){return (GetWindowLongPtrW(Stage(pid),-20)&0x20)!=0;}}'
[void][K]::SetProcessDPIAware();$id=PROCID;$sh=New-Object -ComObject Shell.Application;$p=New-Object K+P;[void][K]::GetCursorPos([ref]$p)
"normal $([K]::Order($id))"
$sh.ToggleDesktop();Start-Sleep -Milliseconds 1600
try{"desktop $([K]::Order($id))"
[void][K]::SetCursorPos(WX,WY);Start-Sleep -Milliseconds 500;"widget $([K]::Passes($id))"
[void][K]::SetCursorPos(EX,EY);Start-Sleep -Milliseconds 500;"empty $([K]::Passes($id))"}finally{[void][K]::SetCursorPos($p.X,$p.Y);$sh.ToggleDesktop()}
Start-Sleep -Milliseconds 1600;"back $([K]::Order($id))"`;
try {
  // Settings are written while isolated, so the taskbar is never touched.
  await start(true);
  const profile = (await inv("boot")).profile;
  await inv("config_save", { profile, section: "general", value: { replaceTaskbar: false, updates: false } });
  await inv("config_save", { profile, section: "dock", value: { reserve: false } });
  await inv("config_save", { profile, section: "widgets", value: { list: [{ id: "a", kind: "clock", x: 0.5, y: 0.4 }, { id: "b", kind: "weather", x: 0.04, y: 0.12, text: "London, United Kingdom", lat: 51.51, lon: -0.13 }] } });
  await stop();
  await start(false);
  await until(async () => { s = await connect(PORT, (u) => u.includes("#stage"), 2); return true; }, "desktop layer");
  await until(() => s.js(`document.querySelectorAll(".wgat").length === 2`), "widgets");
  ok(await until(() => s.js(`document.querySelector(".wg__weather")?.innerText.replace(/\\s+/g, " ")`), "weather"), "real weather arrives");
  await sleep(700);
  const at = await s.js(`(() => { const r = document.querySelector("[data-kind=clock]").getBoundingClientRect(), k = devicePixelRatio; return [r.x + r.width / 2, r.y + r.height / 2, r.x + r.width / 2, r.bottom + 120].map((v) => Math.round(v * k)); })()`);
  const out = execFileSync("powershell", ["-NoProfile", "-Command", PS.replace("PROCID", String(proc.pid)).replace("WX", at[0]).replace("WY", at[1]).replace("EX", at[2]).replace("EY", at[3])], { encoding: "utf8" }).trim().split(/\r?\n/);
  const line = (k) => out.find((l) => l.startsWith(`${k} `))?.slice(k.length + 1) ?? "";
  if (process.argv.includes("--verbose")) console.log(out.join("\n"));
  const right = (l) => /^\d+ (Progman|WorkerW) top=False/.test(l);
  ok(right(line("normal")) && parseInt(line("normal")) > 0, "behind every window, right above the desktop");
  ok(right(line("desktop")), "still there after Show desktop");
  ok(line("widget") === "False" && line("empty") === "True", "clicks reach a widget, and the desktop everywhere else");
  ok(right(line("back")) && parseInt(line("back")) > 0, "behind the windows again afterwards");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
} finally {
  s?.close();
  await stop().catch(() => {});
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);
