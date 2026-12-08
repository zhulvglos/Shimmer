import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { CardWindow } from "./CardWindows";
import "./styles/themes.css";

const params = new URLSearchParams(location.search);
const type = params.get("cardWindow");
const key = params.get("key");
if (type && key) document.body.classList.add("card-window");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {type && key ? <CardWindow kind={type} storageKey={key} id={params.get("id") ?? ""} /> : <App />}
  </React.StrictMode>,
);
