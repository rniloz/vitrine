import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Stage } from "./Stage";
import "@fontsource-variable/outfit";
import "./styles/tokens.css";
import "./styles/glass.css";
import "./styles/controls.css";
import "./styles/launcher.css";
import "./styles/apps.css";
import "./styles/panels.css";
import "./styles/welcome.css";
import "./styles/widgets.css";

const stage = location.hash === "#stage";
document.documentElement.dataset.view = stage ? "stage" : "overlay";
createRoot(document.getElementById("root")!).render(stage ? <Stage /> : <App />);
