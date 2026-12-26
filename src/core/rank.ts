/** Search ranking shared by the library and universal search. */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").toLowerCase();
/** 0 means no match; higher is better. */
export function score(query: string, text: string): number {
  const q = fold(query.trim()), t = fold(text);
  if (!q || !t) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - Math.min(t.length, 100);
  const words = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 650 - Math.min(t.length, 100);
  if (q.length > 1 && words.map((w) => w[0]).join("").startsWith(q.replace(/\s/g, ""))) return 560 - Math.min(t.length, 100);
  const parts = q.split(/\s+/);
  if (parts.length > 1 && parts.every((p) => t.includes(p))) return 500 - Math.min(t.length, 100);
  if (t.includes(q)) return 420 - Math.min(t.indexOf(q), 100);
  // Subsequence: forgives skipped letters, but only for queries long enough to mean something.
  if (q.length < 3) return 0;
  let i = 0, gaps = 0, last = -1;
  for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) {
    if (last >= 0) gaps += j - last - 1;
    last = j;
    i++;
  }
  return i === q.length && gaps <= q.length ? 200 - gaps * 8 : 0;
}
export function rank<T>(query: string, items: T[], text: (t: T) => string[], boost: (t: T) => number = () => 0): T[] {
  return items
    .map((item) => ({ item, s: Math.max(...text(item).map((t, i) => score(query, t) * (i ? 0.7 : 1))) }))
    .filter((r) => r.s > 0)
    .map((r) => ({ ...r, s: r.s + boost(r.item) }))
    .sort((a, b) => b.s - a.s)
    .map((r) => r.item);
}
