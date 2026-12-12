import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { CardWindow } from "./CardWindows";
import { CaptionOverlayWindow } from "./CaptionOverlay";
import "./styles/themes.css";

const params = new URLSearchParams(location.search);
const type = params.get("cardWindow");
const overlay = type === "edge" || type === "float" ? type : null;
const captions = type === "captions";
if (overlay) document.body.classList.add("card-window", `card-window-${overlay}`);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {captions ? <CaptionOverlayWindow /> : overlay ? <CardWindow kind={overlay} /> : <App />}
  </React.StrictMode>,
);
