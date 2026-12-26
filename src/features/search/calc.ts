/** Tiny arithmetic parser: + - * / % ^ and parentheses. No eval. */
export function calculate(src: string): string | null {
  const s = src.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/,/g, ".");
  if (!/^[\d.()+\-*/%^]+$/.test(s) || !/\d[+\-*/%^)]+[(\d.-]/.test(s) || s.length > 120) return null;
  let i = 0;
  const atom = (): number => {
    if (s[i] === "-") { i++; return -power(); }
    if (s[i] === "+") { i++; return power(); }
    if (s[i] === "(") {
      i++;
      const v = sum();
      if (s[i++] !== ")") throw new Error();
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error();
    i += m[0].length;
    return Number(m[0]);
  };
  const power = (): number => {
    const b = atom();
    if (s[i] !== "^") return b;
    i++;
    return b ** power();
  };
  const product = (): number => {
    let v = power();
    while ("*/%".includes(s[i] ?? " ")) {
      const o = s[i++], r = power();
      v = o === "*" ? v * r : o === "/" ? v / r : v % r;
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (s[i] === "+" || s[i] === "-") v = s[i++] === "+" ? v + product() : v - product();
    return v;
  };
  try {
    const v = sum();
    return i === s.length && Number.isFinite(v) ? String(+v.toPrecision(12)) : null;
  } catch {
    return null;
  }
}
