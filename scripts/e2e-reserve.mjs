/**
 * Checks that maximised windows keep clear of the menu bar and dock after
 * Explorer forgets the reserved edges, which happens when it restarts. The
 * test drops them itself, so Explorer keeps running:
 *   node scripts/e2e-reserve.mjs path\\to\\vitrine.exe
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, skipShow, sleep } from "./cdp.mjs";

const PORT = 9338, tmp = mkdtempSync(join(tmpdir(), "vitrine-reserve-"));
const env = { ...process.env, VITRINE_DEBUG_PORT: String(PORT), VITRINE_DATA_DIR: join(tmp, "data"), VITRINE_ISOLATE: "1" };
let proc;
const PS = `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class A{[StructLayout(LayoutKind.Sequential)]public struct R{public int L,T,Rt,B;}[StructLayout(LayoutKind.Sequential)]struct D{public int cb;public IntPtr h;public uint m,e;public R r;public IntPtr l;}delegate bool E(IntPtr h,IntPtr l);[DllImport("user32.dll")]static extern bool EnumWindows(E e,IntPtr l);[DllImport("user32.dll")]static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32.dll")]static extern bool SetProcessDPIAware();[DllImport("user32.dll")]static extern bool SystemParametersInfo(int a,int b,out R r,int c);[DllImport("shell32.dll")]static extern IntPtr SHAppBarMessage(int m,ref D d);public static string Go(int pid,bool drop){SetProcessDPIAware();if(drop)EnumWindows((h,l)=>{int p;GetWindowThreadProcessId(h,out p);if(p==pid){var d=new D();d.cb=Marshal.SizeOf(typeof(D));d.h=h;SHAppBarMessage(1,ref d);}return true;},IntPtr.Zero);R r;SystemParametersInfo(48,0,out r,0);return r.T+" "+r.B;}}';[A]::Go($PID_,$DROP)`;
const work = (drop = false) => {
  const [top, bottom] = execFileSync("powershell", ["-NoProfile", "-Command", PS.replace("$PID_", String(proc?.pid ?? 0)).replace("$DROP", drop ? "$true" : "$false")], { encoding: "utf8" }).trim().split(" ").map(Number);
  return { top, bottom };
};
const ok = (v, msg) => { if (!v) throw new Error(msg); console.log(`  ok    ${msg}`); };
let c, code = 0;
try {
  const before = work();
  proc = spawn(process.argv[2], { env, stdio: "ignore" });
  c = await connect(PORT);
  await skipShow(c);
  await c.js('window.__TAURI_INTERNALS__.invoke("overlay_options", { hideFullscreen: true, islandFullscreen: false, replaceTaskbar: false, monitor: null, reserveEdge: "bottom", reservePx: 90, barPx: 34 })');
  await sleep(4000);
  const kept = work();
  ok(kept.top > before.top && kept.bottom < before.bottom, `space is reserved (${before.top}-${before.bottom} became ${kept.top}-${kept.bottom})`);
  const lost = work(true);
  ok(lost.top < kept.top && lost.bottom > kept.bottom, `Explorer forgot it (${lost.top}-${lost.bottom})`);
  let now = lost;
  for (let i = 0; i < 10 && (now.top !== kept.top || now.bottom !== kept.bottom); i++) { await sleep(700); now = work(); }
  ok(now.top === kept.top && now.bottom === kept.bottom, `Vitrine reserved it again (${now.top}-${now.bottom})`);
  await sleep(3000);
  now = work();
  ok(now.top === kept.top && now.bottom === kept.bottom, "and it stays the same size");
  const gone = new Promise((r) => proc.once("exit", r));
  c.js('window.__TAURI_INTERNALS__.invoke("quit")').catch(() => {});
  await Promise.race([gone, sleep(5000)]);
  await sleep(1500);
  now = work();
  ok(now.top === before.top && now.bottom === before.bottom, "quitting gives the space back");
} catch (e) {
  code = 1;
  console.log(`  FAIL  ${e.message}`);
} finally {
  if (proc && proc.exitCode === null) { work(true); proc.kill(); }
  c?.close();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { console.log(`  note  ${tmp} is still in use`); }
}
process.exit(code);
