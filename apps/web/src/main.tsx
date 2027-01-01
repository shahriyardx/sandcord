import { Component, type ReactNode, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@/components/ui/button";
import { Admin } from "./admin.tsx";
import { connectLive } from "./api.ts";
import { Authorize } from "./apps.tsx";
import { Developers } from "./developers.tsx";
import { Discord } from "./discord.tsx";
import { joinByInvite } from "./extras.tsx";
import { get } from "./store.ts";
import "./index.css";
import { ask, Overlays } from "./ui.tsx";

/** One broken part must not make the page empty. */
class Safe extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <main className="authorize">
        <section>
          <h1>This page has a problem</h1>
          <p>{this.state.error.message}</p>
          <Button onClick={() => location.reload()}>Load again</Button>
        </section>
      </main>
    ) : (
      this.props.children
    );
  }
}
function App() {
  useEffect(() => {
    // Our pages have their own menus. The browser's menu stays for text fields and links.
    const stop = (e: MouseEvent) => {
      if (!(e.target as Element).closest("input,textarea,.rich,a,pre,.log")) {
        e.preventDefault();
      }
    };
    addEventListener("contextmenu", stop);
    return () => removeEventListener("contextmenu", stop);
  }, []);
  return (
    <>
      {location.pathname === "/admin" ? (
        <Admin />
      ) : location.pathname === "/developers" ? (
        <Developers />
      ) : location.pathname.endsWith("/oauth2/authorize") ? (
        <Authorize />
      ) : (
        <Discord />
      )}
      <Overlays />
    </>
  );
}
connectLive();
// A link to /invite/abc opens a question first.
const code = /^\/invite\/([\w-]+)/.exec(location.pathname)?.[1];
if (code) {
  history.replaceState(null, "", "/");
  const wait = setInterval(() => {
    if (!get().view) {
      return;
    }
    clearInterval(wait);
    ask(
      "Join a server",
      [],
      "Join",
      () => joinByInvite(code),
      false,
      `You use the invite ${code} as ${get().view!.me.username}.`,
    );
  }, 100);
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Safe>
      <App />
    </Safe>
  </StrictMode>,
);
