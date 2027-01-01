// The page "Server Boosts", where Discord has it: under the events of a server. Here boosts are free.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { control } from "./api.ts";
import {
  Badge,
  ChevronRight,
  Gem,
  Globe,
  Headphones,
  House,
  Lock,
  MapPin,
  Radio,
  ShieldCheck,
  Smile,
  Soundboard,
  Sparkle,
  Tag as TagIcon,
  Upload,
} from "./icons.tsx";
import { time } from "./markdown.tsx";
import { GuildSettings } from "./settings.tsx";
import { type Guild, nameOf, set, useStore } from "./store.ts";
import { Avatar, ask, openModal } from "./ui.tsx";

export const NEEDS = [0, 2, 7, 14];
export const boost = (g: Guild, user_id: string, count: number) =>
  control("boost", { guild_id: g.id, user_id, count });
export const showBoosts = (g: Guild) => set({ guildId: g.id, room: "boosts" });
const many = (n: number) => `${n} ${n === 1 ? "Boost" : "Boosts"}`;
/** Somebody boosts. The person of this window comes first, with one boost more than now. */
export function askBoost(g: Guild, me: string | null): void {
  const people = g.members.filter((m) => !m.user.bot);
  const first = people.find((m) => m.user.id === me) ?? people[0];
  ask(
    "Boost This Server",
    [
      {
        name: "user",
        label: "Who",
        type: "select",
        value: first?.user.id,
        options: people.map((m): [string, string] => [m.user.id, nameOf(m.user, g)]),
      },
      {
        name: "count",
        label: "Boosts of this person",
        type: "number",
        min: 0,
        max: 30,
        value: Math.min(30, (first?.boosts ?? 0) + 1),
        hint: "This is the full number. 0 takes them all back.",
      },
    ],
    "Boost",
    (v) => boost(g, v.user, Number(v.count)),
    false,
    "It costs nothing here. Bots get the same events as for a real boost.",
  );
}

/** A round flower with nine leaves, behind the small picture of the badge. */
const FLOWER = Array.from({ length: 9 }, (_, i) => {
  const a = (i / 9) * 2 * Math.PI;
  return <circle key={i} cx={8 + 5.6 * Math.sin(a)} cy={8 - 5.6 * Math.cos(a)} r={2.3} />;
});
/** The sign beside the name of a server: a community, one that everybody can find, or one with boosts. The mouse shows more. */
export function GuildBadge({ g }: { g: Guild }) {
  const open = g.features.includes("DISCOVERABLE");
  const community = g.features.includes("COMMUNITY");
  const n = g.premium_subscription_count;
  if (!open && !community && !g.premium_tier) {
    return null;
  }
  const [name, about, Icon] = open
    ? (["Discoverable Server", "Anyone can join this server.", Globe] as const)
    : community
      ? (["Community Server", "It has rules and a channel for news from Discord.", House] as const)
      : (["Boosted Server", "Members boosted this server.", Gem] as const);
  const top = g.premium_tier === 3;
  return (
    <i
      className="group/badge relative grid size-4 shrink-0 place-items-center not-italic"
      role="img"
      aria-label={`${name}${n ? `, level ${g.premium_tier}, ${many(n)}` : ""}`}
    >
      <svg
        viewBox="0 0 16 16"
        className="absolute inset-0 size-4"
        fill={top ? "#ff73d1" : "#fff"}
        aria-hidden
      >
        {FLOWER}
        <circle cx="8" cy="8" r="6" />
      </svg>
      <Icon size={10} className="relative text-[#1c1b20]" />
      <i
        aria-hidden
        className="pointer-events-none absolute top-6 -left-3 z-20 hidden w-[196px] overflow-hidden rounded-lg border border-border bg-popover text-center text-[13px] leading-snug font-normal whitespace-normal text-muted-foreground not-italic shadow-lg group-hover/badge:block"
      >
        <i className="block px-3 py-2.5 not-italic">
          <b className="block font-semibold text-white">{name}</b>
          {about}
        </i>
        {n > 0 && (
          <i className="grid grid-cols-2 bg-gradient-to-r from-[#b377f3] to-[#e87fa8] font-semibold text-white not-italic">
            <i className="flex items-center justify-center gap-1 border-r border-black/20 py-1.5 not-italic">
              <Gem size={13} />
              Level {g.premium_tier}
            </i>
            <i className="py-1.5 not-italic">{many(n)}</i>
          </i>
        )}
      </i>
    </i>
  );
}
/** The bar under the name, if the server shows it. The goal is the next level. */
export function BoostGoal({ g }: { g: Guild }) {
  if (!g.premium_progress_bar_enabled) {
    return null;
  }
  const n = g.premium_subscription_count;
  const goal = NEEDS[g.premium_tier + 1] ?? NEEDS[3]!;
  return (
    <button
      type="button"
      aria-label={`Boost goal: ${n} of ${goal}`}
      onClick={() => showBoosts(g)}
      className="relative mx-2 mt-2 flex shrink-0 items-center gap-1 overflow-hidden rounded-md border border-border bg-black/20 px-2 py-1 text-xs font-semibold text-white hover:bg-white/5"
    >
      <i
        className="absolute inset-y-0 left-0 bg-[#ff5cd1]/40"
        style={{ width: `${Math.min(1, n / goal) * 100}%` }}
      />
      <b className="relative flex-1 text-left font-semibold">Boost Goal</b>
      <b className="relative font-medium text-muted-foreground">
        {n}/{many(goal)}
      </b>
      <ChevronRight size={12} className="relative" />
    </button>
  );
}

const LEVELS: [ReactNode, string][][] = [
  [
    [<Smile size={16} />, "100 emoji slots"],
    [<Soundboard size={16} />, "24 soundboard slots"],
    [<Sparkle size={16} />, "Animated server icon"],
    [<Headphones size={16} />, "Better audio, 128 kbps"],
  ],
  [
    [<Radio size={16} />, "HD streams"],
    [<Upload size={16} />, "50 MB uploads"],
    [<ShieldCheck size={16} />, "Role icons"],
    [<Badge size={16} />, "Server banner"],
  ],
  [
    [<MapPin size={16} />, "Own invite address"],
    [<Upload size={16} />, "100 MB uploads"],
    [<Headphones size={16} />, "Best audio, 384 kbps"],
    [<Sparkle size={16} />, "Animated banner"],
  ],
];
const PERKS: [string, string, ReactNode, string][] = [
  [
    "Server Tag",
    "Members show the tag of the server after their name.",
    <TagIcon size={28} />,
    "Server Tag",
  ],
  [
    "Enhanced Role Styles",
    "Roles can have two colors, or a hologram.",
    <Sparkle size={28} />,
    "Roles",
  ],
];
const Pink = ({ n }: { n: string }) => (
  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
    <Gem size={16} className="text-[#ff5cd1]" />
    {n}
  </span>
);

export function BoostPage({ g }: { g: Guild }) {
  const me = useStore().me;
  const n = g.premium_subscription_count;
  const fans = g.members.filter((m) => m.premium_since);
  const card = "rounded-lg border border-border bg-card";
  return (
    <main className="chat">
      <header className="bar">
        <Gem size={22} />
        <h1>Server Boosts</h1>
      </header>
      <div className="flex min-h-0 flex-1 max-lg:flex-col-reverse max-lg:justify-end max-lg:overflow-y-auto">
        <div className="min-h-0 min-w-0 flex-1 px-6 py-5 lg:overflow-y-auto max-lg:flex-none max-lg:px-4">
          <div className="mx-auto grid max-w-[900px] grid-cols-1 gap-9">
            <section>
              <h2 className="text-base font-semibold text-white">Levels</h2>
              <p className="mb-3 text-[13px] text-muted-foreground">
                The server gets the next level when it has enough boosts. This is what each level
                gives on Discord.
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {LEVELS.map((list, i) => {
                  const from = NEEDS[i]!;
                  const need = NEEDS[i + 1]!;
                  const done = n >= need;
                  const part = Math.max(0, Math.min(1, (n - from) / (need - from)));
                  return (
                    <div key={need} className={`${card} p-4${done ? " border-[#ff5cd1]/50" : ""}`}>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`grid size-7 shrink-0 place-items-center rounded-full ${done ? "bg-[#ff5cd1]/20 text-[#ff5cd1]" : "bg-white/5 text-muted-foreground"}`}
                        >
                          {done ? <Gem size={16} /> : <Lock size={14} />}
                        </span>
                        <span
                          role="progressbar"
                          aria-label={`Boosts for level ${i + 1}`}
                          aria-valuemin={0}
                          aria-valuemax={need}
                          aria-valuenow={Math.min(n, need)}
                          className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"
                        >
                          <i
                            className="block h-full rounded-full bg-[#ff5cd1] transition-[width]"
                            style={{ width: `${part * 100}%` }}
                          />
                        </span>
                      </div>
                      <h3 className="mt-3 text-[15px] font-semibold text-white">Level {i + 1}</h3>
                      <ul className="mt-2.5 mb-5 grid gap-2 text-[13px] text-muted-foreground">
                        {list.map(([icon, text]) => (
                          <li key={text} className="flex items-center gap-2">
                            {icon}
                            {text}
                          </li>
                        ))}
                      </ul>
                      <Pink n={done ? "You have this level" : `${many(need)} in total`} />
                    </div>
                  );
                })}
              </div>
            </section>
            <section>
              <h2 className="text-base font-semibold text-white">Additional Perks</h2>
              <p className="mb-3 text-[13px] text-muted-foreground">
                On Discord these need 3 boosts, and no level.
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {PERKS.map(([name, about, icon, tab]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => openModal(<GuildSettings id={g.id} start={tab} />)}
                    className={`${card} flex items-start gap-4 p-4 text-left whitespace-normal hover:bg-white/5`}
                  >
                    <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-[#ff5cd1]/10 text-[#ff5cd1]">
                      {icon}
                    </span>
                    <span className="grid min-w-0 gap-1">
                      <b className="text-[15px] font-semibold text-white">{name}</b>
                      <span className="mb-1.5 text-[13px] text-muted-foreground">{about}</span>
                      <Pink n="3 Boosts" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
        <aside
          className="grid w-[280px] shrink-0 grid-cols-1 content-start gap-3 border-l border-border p-4 max-lg:w-full max-lg:border-b max-lg:border-l-0 lg:overflow-y-auto"
          aria-label="Boosts of this server"
        >
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["Boosts", n],
                ["Level", g.premium_tier],
              ] as const
            ).map(([name, x]) => (
              <div key={name} className={`${card} py-3 text-center`}>
                <b className="flex items-center justify-center gap-1.5 text-lg leading-tight font-semibold text-white">
                  {name === "Boosts" && <Gem size={18} className="text-[#ff5cd1]" />}
                  {x}
                </b>
                <small className="text-xs text-muted-foreground">{name}</small>
              </div>
            ))}
          </div>
          <Button
            variant="secondary"
            className="h-auto min-h-9 whitespace-normal"
            onClick={() => askBoost(g, me)}
          >
            <Gem size={16} className="text-[#ff5cd1]" /> Boost This Server
          </Button>
          {fans.length > 0 && (
            <>
              <h2 className="mt-3 text-[13px] font-semibold text-muted-foreground">Boosters</h2>
              <ul className="grid gap-1">
                {fans.map((m) => (
                  <li key={m.user.id} className="flex items-center gap-2.5 py-1">
                    <Avatar user={m.user} />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm font-medium text-white">
                        {nameOf(m.user, g)}
                      </b>
                      <small
                        className="text-xs text-muted-foreground"
                        title={`Since ${time(Date.parse(m.premium_since!), "D")}`}
                      >
                        {many(m.boosts ?? 1)}
                      </small>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => boost(g, m.user.id, 0)}>
                      Stop
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
