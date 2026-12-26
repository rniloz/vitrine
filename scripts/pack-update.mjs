/** Zips the built program for in-app updates: node scripts/pack-update.mjs [vitrine.exe] [version] [folder] */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const target = process.env.CARGO_TARGET_DIR ?? "src-tauri/target";
const exe = resolve(process.argv[2] ?? join(target, "release/vitrine.exe"));
const version = process.argv[3] ?? JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version;
const out = resolve(process.argv[4] ?? join(target, "release/bundle"), `Vitrine_${version}_x64-update.zip`);
mkdirSync(dirname(out), { recursive: true });
// Windows' own tar writes zip files; another tar may come first on the PATH.
execFileSync(join(process.env.SystemRoot, "System32/tar.exe"), ["-a", "-c", "-f", out, "-C", dirname(exe), "vitrine.exe"]);
console.log(out);