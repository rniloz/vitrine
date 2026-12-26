import { useState } from "react";
import type { Phone } from "@/core/native";

const MODELS: Record<string, string> = {
  "13,1": "12 mini", "13,2": "12", "13,3": "12 Pro", "13,4": "12 Pro Max", "14,2": "13 Pro", "14,3": "13 Pro Max", "14,4": "13 mini", "14,5": "13", "14,6": "SE", "14,7": "14", "14,8": "14 Plus",
  "15,2": "14 Pro", "15,3": "14 Pro Max", "15,4": "15", "15,5": "15 Plus", "16,1": "15 Pro", "16,2": "15 Pro Max", "17,1": "16 Pro", "17,2": "16 Pro Max", "17,3": "16", "17,4": "16 Plus", "17,5": "16e", "18,1": "17 Pro", "18,2": "17 Pro Max", "18,3": "17", "18,4": "Air",
};
/** "iPhone17,1" as people know it. Unknown ones are just an iPhone. */
export function phoneModel(id: string | null): string {
  const m = MODELS[id?.replace("iPhone", "") ?? ""];
  return m ? `iPhone ${m}` : "iPhone";
}
/** Phones that have a notch instead of the island. */
const notched = (id: string | null) => /^iPhone(13|14),/.test(id ?? "");

/** Apple's own photo, from the server Find My uses. */
const photo = (model: string) => `https://statici.icloud.com/fmipmobile/deviceImages-9.0/iPhone/${model}/online-infobox__3x.png`;

/** The real phone, or a drawing while its photo can't be loaded. */
export function PhoneImage({ model, height }: { model: string | null; height: number }) {
  const [failed, setFailed] = useState("");
  const src = model && /^iPhone\d+,\d+$/.test(model) ? photo(model) : "";
  if (!src || failed === src) return <PhoneArt model={model} height={height} />;
  return <img className="phoneart" src={src} style={{ height, width: height / 2 }} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(src)} />;
}
/** A drawing of the phone, front side. */
function PhoneArt({ model, height }: { model: string | null; height: number }) {
  return (
    <svg className="phoneart" viewBox="0 0 50 100" height={height} width={height / 2} aria-hidden>
      <defs>
        <linearGradient id="ph-screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5b8cff" /><stop offset="0.5" stopColor="#8b5cf6" /><stop offset="1" stopColor="#ff7a59" /></linearGradient>
        <linearGradient id="ph-frame" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8f8f94" /><stop offset="0.5" stopColor="#d9d9de" /><stop offset="1" stopColor="#7c7c81" /></linearGradient>
      </defs>
      <path d="M0.6 24v6M0.6 34v9M0.6 46v9M49.4 32v13" stroke="#a1a1a6" strokeWidth="1.2" strokeLinecap="round" />
      <rect x="1" y="1" width="48" height="98" rx="11" fill="url(#ph-frame)" />
      <rect x="2.4" y="2.4" width="45.2" height="95.2" rx="9.8" fill="#000" />
      <rect x="4" y="4" width="42" height="92" rx="8.4" fill="url(#ph-screen)" />
      {notched(model) ? <path d="M15 4h20v2.2a3.2 3.2 0 0 1-3.2 3.2H18.2A3.2 3.2 0 0 1 15 6.2z" fill="#000" /> : <rect x="18" y="7" width="14" height="4.2" rx="2.1" fill="#000" />}
      <rect x="17" y="91.5" width="16" height="1.3" rx="0.65" fill="#fff" opacity="0.85" />
    </svg>
  );
}
/** Battery as a ring with the number inside. */
export function Ring({ value }: { value: number }) {
  const c = 2 * Math.PI * 14;
  return <span className="ring" data-low={value <= 20 || undefined} role="meter" aria-label="Battery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><svg viewBox="0 0 34 34" aria-hidden><circle cx="17" cy="17" r="14" /><circle cx="17" cy="17" r="14" strokeDasharray={`${(c * value) / 100} ${c}`} /></svg><i>{value}</i></span>;
}
/** Second line under the phone's name; the model only when the name doesn't say it. */
export const phoneLine = (p: Phone, state: string) => (phoneModel(p.model) === p.name ? state : `${phoneModel(p.model)}, ${state[0].toLowerCase()}${state.slice(1)}`);