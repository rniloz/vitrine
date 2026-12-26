import { AppIcon } from "@/components/AppIcon";
import { Button, Row, Select, TextField } from "@/components/controls";
import { addToFolder, attempt, editIcon, removeFromFolders } from "@/core/actions";
import { native } from "@/core/native";
import { useRt } from "@/core/runtime";
import { update, useSection } from "@/core/store";

export default function AppDetails({ p }: { win: string; p: Record<string, string> }) {
  const app = useRt((s) => s.byId.get(p.id));
  const lib = useSection("library");
  if (!app) return <p className="empty">This app is no longer in your library.</p>;
  const set = (key: "names" | "categories", v: string) => update("library", (l) => {
    const rest = Object.fromEntries(Object.entries(l[key]).filter(([k]) => k !== app.id));
    return { [key]: v.trim() ? { ...rest, [app.id]: v.trim() } : rest };
  });
  const folder = lib.folders.find((f) => f.apps.includes(app.id));
  const imported = lib.imported.find((i) => i.id === app.id);
  const file = app.realPath ?? app.path;
  return (
    <div className="details">
      <div className="details__head"><AppIcon id={app.id} size={72} /><div><b>{app.name}</b><small>{app.kind === "imported" ? "Added by you" : "Installed on this PC"}</small><Button onClick={() => editIcon(app.id)}>Customize icon</Button></div></div>
      <Row label="Name" hint={app.name !== app.originalName ? `Originally "${app.originalName}"` : undefined}><TextField aria-label="Name" value={app.name} maxLength={120} onCommit={(v) => set("names", v === app.originalName ? "" : v)} /></Row>
      <Row label="Category"><TextField aria-label="Category" value={app.category} maxLength={40} onCommit={(v) => set("categories", v)} /></Row>
      <Row label="Folder"><Select label="Folder" value={folder?.id ?? ""} options={[{ id: "", name: "None" }, ...lib.folders.map((f) => ({ id: f.id, name: f.name }))]} onChange={(id) => (id ? addToFolder(id, app.id) : removeFromFolders(app.id))} /></Row>
      {imported && <Row label="Arguments" hint="Passed to the program"><TextField aria-label="Arguments" value={imported.args} onCommit={(args) => update("library", (l) => ({ imported: l.imported.map((i) => (i.id === app.id ? { ...i, args } : i)) }))} /></Row>}
      {file && <Row label="Location" stack><button type="button" className="link path" onClick={() => void attempt(native.reveal(file))}>{file}</button></Row>}
    </div>
  );
}
