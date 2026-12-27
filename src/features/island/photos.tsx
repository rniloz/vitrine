/** Photos arriving from a phone. Like the other cards, these only draw. */
import { Check, Copy, FolderOpen, Image as ImageIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { attempt } from "@/core/actions";
import { fileUrl, native, type PhotoOffer, type SavedPhotos } from "@/core/native";

export const photoCount = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);
export const photoSize = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(1)} MB`);

export function OfferCard({ o, more, busy, art, onAnswer }: { o: PhotoOffer; more: number; busy: boolean; art?: ReactNode; onAnswer: (yes: boolean) => void }) {
  const part = o.total ? Math.min(1, o.got / o.total) : 0;
  const picture = <span className="isl__photo">{art ?? (o.thumb ? <img src={fileUrl(o.thumb)} alt="" /> : <ImageIcon size={22} />)}</span>;
  if (!o.ready) {
    return (
      <div className="isl__offer" role="status">
        <div className="isl__offerhead">{picture}<div><b>Receiving from {o.from}</b><small>{photoCount(o.count)}, {photoSize(o.total)}</small></div><button type="button" className="isl__chip" disabled={busy} onClick={() => onAnswer(false)}>Cancel</button></div>
        <span className="isl__sent" role="progressbar" aria-label="Received" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}><i style={{ transform: `scaleX(${part})` }} /></span>
      </div>
    );
  }
  return (
    <div className="isl__offer" role="alertdialog" aria-label={`${photoCount(o.count)} from ${o.from}`}>
      <div className="isl__offerhead">{picture}<div><b>{photoCount(o.count)} from {o.from}</b><small>{[o.count === 1 && o.name ? o.name : "", photoSize(o.total), more ? `${more} more waiting` : ""].filter(Boolean).join(", ")}</small></div></div>
      <div className="isl__choices"><button type="button" className="isl__chip" disabled={busy} onClick={() => onAnswer(false)}>Decline</button><button type="button" className="isl__chip isl__chip--yes" disabled={busy} onClick={() => onAnswer(true)}>Accept</button></div>
    </div>
  );
}
export function SavedCard({ s, onDone }: { s: SavedPhotos; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const one = s.files.length === 1;
  const picture = /\.heic$/i.test(s.files[0] ?? "") ? "Windows may need the free HEIF extension to open it" : "In Pictures, Vitrine";
  return (
    <div className="isl__offer" role="status">
      <div className="isl__offerhead"><span className="isl__photo isl__photo--done"><Check size={24} /></span><div><b>{photoCount(s.files.length)} saved</b><small>{picture}</small></div></div>
      <div className="isl__choices">
        <button type="button" className="isl__chip" onClick={() => void attempt(native.copyFiles(s.files).then(() => setCopied(true)))}><Copy size={14} />{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="isl__chip" onClick={() => { onDone(); void attempt(native.reveal(s.files[0])); }}><FolderOpen size={14} />Show</button>
        {one && <button type="button" className="isl__chip isl__chip--yes" onClick={() => { onDone(); void attempt(native.open(s.files[0])); }}>Open</button>}
      </div>
    </div>
  );
}
