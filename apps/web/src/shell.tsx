import type { ReactNode } from "react";

export function Shell({ here, tabs, tab, setTab, children }: { here: string; tabs: string[]; tab: string; setTab: (t: string) => void; children: ReactNode }) {
  return (
    <div className="shell">
      <header><b>fakecord</b><nav aria-label="Pages">{[["/", "Discord"], ["/admin", "Admin"], ["/developers", "Developers"]].map(([to, name]) => <a key={to} href={to} aria-current={here === to ? "page" : undefined}>{name}</a>)}</nav></header>
      <nav aria-label="Sections">{tabs.map((t) => <button key={t} className={t === tab ? "on" : ""} aria-current={t === tab} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <main><h1>{tab}</h1>{children}</main>
    </div>
  );
}
export const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h2>{title}</h2>{children}</section>;
