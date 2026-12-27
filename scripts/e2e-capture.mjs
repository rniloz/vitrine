/**
 * Checks that Vitrine shows up in screenshots and screen sharing while its
 * glass blurs what's behind it, and that the glass never shows Vitrine itself.
 * Puts a pink window behind the dock for a few seconds:
 *   node scripts/e2e-capture.mjs path\\to\\vitrine.exe [--shots dir]
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const PORT = 9341, tmp = mkdtempSync(join(tmpdir(), "vitrine-capture-"));
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const env = { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_DATA_DIR: join(tmp, "data"), VITRINE_ISOLATE: "1" };
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
const ps = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
const NATIVE = `Add-Type -ReferencedAssemblies System.Drawing 'using System;using System.Text;using System.Drawing;using System.Runtime.InteropServices;public class V{delegate bool E(IntPtr h,IntPtr l);[DllImport("user32.dll")]static extern bool EnumWindows(E e,IntPtr l);[DllImport("user32.dll")]static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]static extern bool GetWindowDisplayAffinity(IntPtr h,out uint a);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();public static string Affinity(int pid){string o="none";EnumWindows((h,l)=>{int p;GetWindowThreadProcessId(h,out p);var s=new StringBuilder(99);GetWindowText(h,s,99);uint a;if(p==pid&&s.ToString()=="Vitrine"&&GetWindowDisplayAffinity(h,out a))o=a.ToString();return true;},IntPtr.Zero);return o;}public static string At(int x,int y){using(var b=new Bitmap(1,1))using(var g=Graphics.FromImage(b)){g.CopyFromScreen(x,y,0,0,b.Size);var c=b.GetPixel(0,0);return c.R+","+c.G+","+c.B;}}}';[void][V]::SetProcessDPIAware();`;
let proc, behind, c, code = 0;
try {
  proc = spawn(process.argv[2], { env, stdio: "ignore" });
  c = await connect(PORT);
  await skipShow(c);
  const inv = (cmd, args = {}) => c.js(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
  const boot = await inv("boot"), profile = boot.profiles.at(-1).id;
  const blur = async (on) => {
    await inv("config_save", { profile, section: "appearance", value: { ...boot.sections.appearance, blurBehind: on } });
    await c.js("location.reload()");
    await sleep(1500);
    for (let i = 0; i < 60 && !(await c.js(`document.querySelectorAll(".dock__item").length > 3`).catch(() => false)); i++) await sleep(200);
    await sleep(2000);
  };
  await blur(true);
  ok(await c.js(`document.documentElement.dataset.glass === "canvas"`), "glass shows what's really behind it");
  // Green, in Vitrine's own window: once in the open, once right over the dock.
  const spot = await c.js(`(() => {
    const d = document.querySelector(".dock").getBoundingClientRect(), k = devicePixelRatio;
    const box = (x, y, w, h) => { const e = document.createElement("div"); e.className = "probe"; e.style.cssText = \`position:fixed;z-index:99999;pointer-events:none;background:#0f0;left:\${x}px;top:\${y}px;width:\${w}px;height:\${h}px\`; document.body.append(e); };
    box(innerWidth / 2 - 40, innerHeight / 2 - 40, 80, 80);
    box(d.x, d.y, d.width, d.height);
    return { x: Math.round(innerWidth / 2 * k), y: Math.round(innerHeight / 2 * k), dock: [d.x, d.y, d.width, d.height].map((v) => Math.round(v * k)) };
  })()`);
  const [x, y, w, h] = spot.dock;
  behind = spawn("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Windows.Forms;${NATIVE}$f=New-Object Windows.Forms.Form;$f.FormBorderStyle='None';$f.StartPosition='Manual';$f.ShowInTaskbar=$false;$f.TopMost=$true;$f.BackColor='Magenta';$f.Bounds=New-Object Drawing.Rectangle(${x - 60},${y - 60},${w + 120},${h + 120});$t=New-Object Windows.Forms.Timer;$t.Interval=9000;$t.add_Tick({$f.Close()});$t.Start();[void]$f.ShowDialog()`], { stdio: "ignore" });
  // What the dock's glass was handed, before it is blurred.
  const glass = () => c.js(`(() => { const v = document.querySelector(".dock .glass__canvas, .dock.glass .glass__canvas") ?? [...document.querySelectorAll(".glass__canvas")].find((e) => e.closest(".dock, .dock__glass")); if (!v?.width) return null; const d = v.getContext("2d").getImageData(0, 0, v.width, v.height).data; let pink = 0, green = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200) pink++; if (d[i] < 60 && d[i + 1] > 200 && d[i + 2] < 60) green++; } return { pink: pink / (d.length / 4), green, size: v.width + "x" + v.height }; })()`);
  let g = null;
  for (let i = 0; i < 30 && !(g?.pink > 0.5); i++) { await sleep(200); g = await glass(); }
  ok(g?.pink > 0.5, `the glass follows the window behind the dock (${Math.round((g?.pink ?? 0) * 100)}% pink, ${g?.size})`);
  ok(g.green === 0, "the glass never shows Vitrine itself");
  const [affinity, colour] = ps(`${NATIVE}[V]::Affinity(${proc.pid});[V]::At(${spot.x},${spot.y})`).split(/\s+/);
  ok(affinity === "0", `Windows may capture Vitrine (setting ${affinity})`);
  ok(colour === "0,255,0", `a real screenshot contains Vitrine (${colour})`);
  if (shots) ps(`${NATIVE}Add-Type -AssemblyName System.Drawing;$b=New-Object Drawing.Bitmap 1920,1080;$g=[Drawing.Graphics]::FromImage($b);$g.CopyFromScreen(0,0,0,0,$b.Size);$b.Save('${join(shots, "capture.png")}')`);
  await c.js(`document.querySelectorAll(".probe").forEach((e) => e.remove())`);
  const cpu = () => Number(ps(`(Get-Process -Id ${proc.pid}).CPU.ToString([Globalization.CultureInfo]::InvariantCulture)`));
  const a = cpu(), t = Date.now(); await sleep(5000); const used = ((cpu() - a) / (Date.now() - t)) * 1000;
  console.log(`  note  uses ${(used * 100).toFixed(1)}% of one processor core`);
  await blur(false);
  ok(await c.js(`document.documentElement.dataset.glass !== "canvas"`), "turning the blur off works");
  ok(ps(`${NATIVE}[V]::Affinity(${proc.pid})`) === "0", "and Vitrine stays visible in captures");
  await blur(true); await blur(true);
  ok(ps(`${NATIVE}[V]::Affinity(${proc.pid})`) === "0" && proc.exitCode === null, "starting it again and again is safe");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
} finally {
  behind?.kill();
  const gone = new Promise((r) => proc?.once("exit", r));
  c?.js(`window.__TAURI_INTERNALS__.invoke("quit")`).catch(() => {});
  await Promise.race([gone, sleep(4000).then(() => proc?.kill())]);
  c?.close();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);
