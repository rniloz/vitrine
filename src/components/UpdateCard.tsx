import { ArrowDownToLine, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { attempt } from "@/core/actions";
import { native } from "@/core/native";
import { useRt } from "@/core/runtime";
import { downloadUpdate, skipUpdate } from "@/core/updates";
import { workArea } from "@/core/wm";
import { Button, IconButton } from "./controls";
import { Glass } from "./Glass";

export function UpdateCard() {
  const u = useRt((s) => s.update);
  useRt((s) => s.metrics);
  const a = workArea();
  return (
    <AnimatePresence>
      {u && (
        <motion.div key={u.version} className="updatewrap" style={{ top: a.y + 14, right: window.innerWidth - a.x - a.w + 14 }} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}>
          <Glass hit solid="pop" radius={24} className="update" role="alertdialog" aria-label={`Vitrine ${u.version} is available`}>
            <span className="update__icon"><ArrowDownToLine size={20} /></span>
            <div><b>Vitrine {u.version} is available</b><p>Download it, quit Vitrine, then run the installer. Your settings stay.</p>
              <div className="update__buttons"><Button kind="primary" onClick={() => void downloadUpdate(u)}>Download</Button><Button onClick={() => void attempt(native.open(u.page))}>What's new</Button><Button kind="quiet" onClick={() => skipUpdate(u)}>Skip this version</Button></div></div>
            <IconButton label="Remind me later" onClick={() => useRt.setState({ update: null })}><X size={15} /></IconButton>
          </Glass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
