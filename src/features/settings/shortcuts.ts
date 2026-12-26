const MODS = ["Control", "Alt", "Shift", "Super"] as const;
/** Turns a key press into the format the native layer registers. */
export function comboFrom(e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "code">): string | null {
  if (/^(Control|Alt|Shift|Meta)/.test(e.code) || !e.code) return null;
  const m = [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey].map((on, i) => (on ? MODS[i] : "")).filter(Boolean);
  return [...m, e.code].join("+");
}
export function comboProblem(c: string): string | null {
  const parts = c.split("+"), key = parts[parts.length - 1], mods = parts.slice(0, -1);
  if (!mods.length && !/^F\d+$/.test(key)) return "Add Ctrl, Alt, Shift or the Windows key.";
  if (mods.length === 1 && mods[0] === "Shift" && !/^F\d+$/.test(key)) return "Shift alone would block normal typing.";
  if (mods.includes("Control") && mods.includes("Alt") && /^(Key|Digit)/.test(key)) return "Ctrl+Alt acts as AltGr and types letters such as ą or ć on some keyboards. Try Alt+Shift.";
  return null;
}
export const comboLabel = (c: string) => c.split("+").map((k) => ({ Control: "Ctrl", Super: "Win" })[k] ?? k.replace(/^(Key|Digit)/, "").replace(/^Arrow/, ""));
