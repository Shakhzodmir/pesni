import {createRoot} from "react-dom/client";
import "./globals.css";
import "./polish.css";
import "./mobile.css";
import "./appearance.css";
import "./weather.css";
import "./wave.css";
import Player from "./Player";

createRoot(document.getElementById("player")!).render(<Player/>);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
