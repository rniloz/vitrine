import { useEffect, useState } from "react";
import { Button, Group, Row, Toggle } from "@/components/controls";
import { errorText, native, type PhotoState } from "@/core/native";
import { toast } from "@/core/runtime";

export function ReceivePhotos() {
  const [s, setS] = useState<PhotoState | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => void native.photos().then((x) => { if (live) setS(x); }).catch(() => {});
    load();
    // The address changes when the PC joins another network.
    const t = setInterval(load, 5000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const run = (p: Promise<PhotoState>) => { setBusy(true); p.then(setS).catch((e) => toast(errorText(e), "error")).finally(() => setBusy(false)); };
  return (
    <Group title="Photos from your iPhone">
      <Row label="Receive photos" hint="Send them from your iPhone and accept them on the island. They go to Pictures > Vitrine."><Toggle label="Receive photos" disabled={!s || busy} on={!!s?.on} onChange={(on) => run(native.photosSet(on))} /></Row>
      {s?.on && !s.allowed && <Row label="Let your iPhone through the firewall" hint="Windows asks for permission once. The rule covers only Vitrine, and only devices on your own network."><Button kind="primary" disabled={busy} onClick={() => run(native.photosAllow())}>Allow</Button></Row>}
      {s?.on && s.error && <p className="lead" role="alert">{s.error}</p>}
      {s?.on && s.url && s.qr && <>
        <div className="qr"><svg viewBox={`-3 -3 ${s.qrSize + 6} ${s.qrSize + 6}`} role="img" aria-label="Code to scan with your iPhone" shapeRendering="crispEdges"><rect x="-3" y="-3" width={s.qrSize + 6} height={s.qrSize + 6} fill="#fff" /><path d={s.qr} fill="#000" /></svg>
          <ol><li>Connect your iPhone to the same network as this PC. A guest Wi-Fi usually won't work.</li><li>Open the Camera, point it at the code and tap the link.</li><li>Choose photos, then accept them on the island.</li></ol></div>
        <Row label="Make a new code" hint="Phones that scanned the old one can't send anymore. Scan again too if this PC gets a new address."><Button disabled={busy} onClick={() => run(native.photosRenew())}>New code</Button></Row>
        <p className="lead">Photos go straight from your iPhone to this PC. They aren't encrypted on the way, so use this only on a network you trust.</p>
      </>}
    </Group>
  );
}
