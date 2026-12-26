/**
 * Small validators that turn untrusted JSON (saved or imported settings) into
 * well-formed values. Calling one with `undefined` yields its default, so the
 * schema is also the single source of defaults and types.
 */
export type Parser<T> = (v: unknown) => T;
export type Infer<P> = P extends Parser<infer T> ? T : never;

export const num = (def: number, min: number, max: number): Parser<number> => (v) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
export const bool = (def: boolean): Parser<boolean> => (v) => (typeof v === "boolean" ? v : def);
export const str = (def: string, max = 300): Parser<string> => (v) => (typeof v === "string" ? v.slice(0, max) : def);
export const color = (def: string): Parser<string> => (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
export const oneOf = <const T extends string>(def: T, all: readonly T[]): Parser<T> => (v) => (all.includes(v as T) ? (v as T) : def);
export const opt = <T>(p: Parser<T>): Parser<T | null> => (v) => (v === null || v === undefined ? null : p(v));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

export function obj<S extends Record<string, Parser<unknown>>>(shape: S): Parser<{ [K in keyof S]: Infer<S[K]> }> {
  return (v) => {
    const src = isObj(v) ? v : {};
    return Object.fromEntries(Object.entries(shape).map(([k, p]) => [k, p(src[k])])) as { [K in keyof S]: Infer<S[K]> };
  };
}
/** Like `obj`, but only keeps keys that are present: used for overrides. */
export function partial<S extends Record<string, Parser<unknown>>>(shape: S): Parser<{ [K in keyof S]?: Infer<S[K]> }> {
  return (v) => {
    const src = isObj(v) ? v : {};
    return Object.fromEntries(Object.entries(shape).filter(([k]) => src[k] !== undefined).map(([k, p]) => [k, p(src[k])])) as { [K in keyof S]?: Infer<S[K]> };
  };
}
export const arr = <T>(p: Parser<T>, max = 1000, def: T[] = []): Parser<T[]> => (v) => (Array.isArray(v) ? v.slice(0, max).map(p) : def);
export const rec = <T>(p: Parser<T>, max = 5000): Parser<Record<string, T>> => (v) =>
  isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !UNSAFE.has(k)).slice(0, max).map(([k, x]) => [k, p(x)])) : {};
export const strings = (max = 2000): Parser<string[]> => (v) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))].slice(0, max) : []);
