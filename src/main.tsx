import { AlarmWindow } from "./Reminders";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { mobileEnabled } from "./mobileLibrary";
import { CardWindow } from "./CardWindows";
import { NativeNoteImageViewer } from "./NoteImageViewer";
import { CaptionOverlayWindow } from "./CaptionOverlay";
import "./styles/themes.css";

const params = new URLSearchParams(location.search);
const type = params.get("cardWindow");
const overlay = type === "edge" || type === "float" ? type : null;
const captions = type === "captions";
const mobile = mobileEnabled && params.get("mobile") === "1";
const MobileLibraryPage = React.lazy(() => import("./MobileLibraryPage"));
if (mobile) document.body.classList.add("mobile-library-view");
if (overlay) document.body.classList.add("card-window", `card-window-${overlay}`);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {mobile ? <React.Suspense fallback={null}><MobileLibraryPage /></React.Suspense> : params.get("imageViewer") === "1" ? <NativeNoteImageViewer /> : type === "alarm" ? <AlarmWindow /> : captions ? <CaptionOverlayWindow /> : overlay ? <CardWindow kind={overlay} /> : <App />}
  </React.StrictMode>,
);
