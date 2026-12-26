import { Activity, Bot, KeyRound, type LucideIcon, Plug, Server, Settings, SlidersHorizontal, UsersRound, Zap } from "lucide-react";
import type { ReactNode } from "react";

const ICONS: Record<string, LucideIcon> = { Simulate: Zap, "Live log": Activity, Servers: Server, People: UsersRound, Settings: SlidersHorizontal, Bots: Bot, "Connect your bot": Plug, "API log": KeyRound };
export const Mark = () => <svg className="mark" width="28" height="28" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="9" fill="#5865f2" /><path d="M10 24V9h12M10 16h9" stroke="#fff" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export function Shell({ here, tabs, tab, setTab, children }: { here: string; tabs: string[]; tab: string; setTab: (t: string) => void; children: ReactNode }) {
  return (
    <div className="shell">
      <header><Mark /><b>fakecord</b><nav aria-label="Pages">{[["/", "Discord"], ["/admin", "Admin"], ["/developers", "Developers"]].map(([to, name]) => <a key={to} href={to} aria-current={here === to ? "page" : undefined}>{name}</a>)}</nav></header>
      <nav aria-label="Sections">{tabs.map((t) => { const Icon = ICONS[t] ?? Settings; return <button key={t} className={t === tab ? "on" : ""} aria-current={t === tab} onClick={() => setTab(t)}><Icon size={18} />{t}</button>; })}</nav>
      <main><h1>{tab}</h1>{children}</main>
    </div>
  );
}
export const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h2>{title}</h2>{children}</section>;
