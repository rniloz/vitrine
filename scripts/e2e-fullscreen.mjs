/**
 * Checks the island over a real full-screen window, which covers the screen
 * for a few seconds:  node scripts/e2e-fullscreen.mjs path\to\vitrine.exe
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const PORT = 9335, tmp = mkdtempSync(join(tmpdir(), "vitrine-fs-"));
let c, proc, code = 0;
const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
async function until(f, what, ms = 15000) {
  for (const end = Date.now() + ms; ; await sleep(60)) {
    if (await Promise.resolve().then(f).catch(() => false)) return;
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
const stop = async () => {
  const p = proc, gone = new Promise((r) => p.once("exit", r));
  // It may be gone before it can answer.
  inv("quit").catch(() => {});
  const force = setTimeout(() => p.kill(), 4000);
  await gone;
  c.close();
  clearTimeout(force);
  await sleep(400);
};
/** A borderless window over the main screen; reports whether Vitrine's overlay shows. */
const PS = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public class U{[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string t);[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]public static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]static extern bool AttachThreadInput(int a,int b,bool on);[DllImport("kernel32.dll")]static extern int GetCurrentThreadId();public static void Front(IntPtr h){int p;int o=GetWindowThreadProcessId(GetForegroundWindow(),out p),me=GetCurrentThreadId();AttachThreadInput(me,o,true);SetForegroundWindow(h);AttachThreadInput(me,o,false);}}'
$f=New-Object Windows.Forms.Form;$f.FormBorderStyle='None';$f.StartPosition='Manual';$f.Bounds=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$f.BackColor='DarkSlateBlue';$f.Text='Vitrine test'
$t=New-Object Windows.Forms.Timer;$t.Interval=150;$n=0
$t.add_Tick({$script:n++;if($n -lt 8 -and [U]::GetForegroundWindow() -ne $f.Handle){[U]::Front($f.Handle)};$h=[IntPtr]::Zero;$v=$false;do{$h=[U]::FindWindowEx([IntPtr]::Zero,$h,[NullString]::Value,'Vitrine');$p=0;if($h -ne [IntPtr]::Zero){[void][U]::GetWindowThreadProcessId($h,[ref]$p);if($p -eq PID -and [U]::IsWindowVisible($h)){$v=$true}}}while($h -ne [IntPtr]::Zero);[Console]::WriteLine("$v $([U]::GetForegroundWindow() -eq $f.Handle)");if($n -gt 24){$f.Close()}})
$f.add_Shown({$f.Activate();$t.Start()});[Windows.Forms.Application]::Run($f)`;
async function overFullscreen(check) {
  let last = "";
  const p = spawn("powershell", ["-NoProfile", "-Command", PS.replace("PID", String(proc.pid))]);
  p.stdout.on("data", (b) => { last = String(b).trim().split(/\r?\n/).at(-1); });
  const gone = new Promise((r) => p.once("exit", r));
  await until(() => last.endsWith("True"), "the full-screen window to be in front");
  await sleep(900);
  try { await check(last.startsWith("True")); } finally { await gone; }
  await sleep(700);
}
const has = (s) => c.js(`!!document.querySelector(${JSON.stringify(s)})`);
try {
  // Settings are written while isolated, so the taskbar is never touched.
  await start(true);
  const profile = (await inv("boot")).profile;
  await inv("config_save", { profile, section: "general", value: { replaceTaskbar: false, updates: false } });
  await inv("config_save", { profile, section: "dock", value: { reserve: false } });
  await stop();
  await start(false);
  await overFullscreen(async (shown) => ok(!shown, "setting off: everything hides"));
  ok(await has(".dock"), "the dock is there afterwards");
  await stop();
  await start(true);
  await inv("config_save", { profile, section: "island", value: { fullscreen: true } });
  await stop();
  await start(false);
  await overFullscreen(async (shown) => {
    ok(shown && (await has(".isl")), "setting on: the island stays");
    ok(!(await has(".dock")), "the dock doesn't");
  });
  ok((await has(".dock")) && (await has(".isl")), "both are back afterwards");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
} finally {
  await stop().catch(() => {});
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);