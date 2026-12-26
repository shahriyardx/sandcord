import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Admin } from "./admin.tsx";
import { connectLive } from "./api.ts";
import { Developers } from "./developers.tsx";
import { Discord } from "./discord.tsx";
import "./style.css";
import { Overlays } from "./ui.tsx";

function App() {
  useEffect(() => {
    // Our pages have their own menus. The browser's menu stays for text fields and links.
    const stop = (e: MouseEvent) => { if (!(e.target as Element).closest("input,textarea,a,pre,.log")) e.preventDefault(); };
    addEventListener("contextmenu", stop);
    return () => removeEventListener("contextmenu", stop);
  }, []);
  return <>{location.pathname === "/admin" ? <Admin /> : location.pathname === "/developers" ? <Developers /> : <Discord />}<Overlays /></>;
}
connectLive();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
