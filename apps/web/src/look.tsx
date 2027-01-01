// How names, tags and channels look and behave for one person: server tags, role icons, notification settings, gates.

import { P } from "@sandcord/server/src/permissions.ts";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { as, control } from "./api.ts";
import { Choice, options, Toggle } from "./controls.tsx";
import { EyeOff, Lock, Sync } from "./icons.tsx";
import {
  type Channel,
  type Guild,
  get,
  hex,
  isMuted,
  type Message,
  mute,
  NOTIFY,
  notifyOf,
  type Role,
  set,
  topRole,
  type User,
  useStore,
} from "./store.ts";
import { ask, CloseButton, closeModal, Dialog, openModal } from "./ui.tsx";

const css = (r: Role) =>
  [r.color, r.colors?.secondary_color, r.colors?.tertiary_color]
    .filter((x): x is number => x != null)
    .map(hex);
/** The color of a name. A role can have two or three colors, which flow into each other. */
export function paint(userId: string, g?: Guild): React.CSSProperties {
  const r =
    g &&
    topRole(
      g.members.find((m) => m.user.id === userId),
      g,
      (x) => x.color !== 0,
    );
  const all = r ? css(r) : [];
  return all.length > 1
    ? {
        backgroundImage: `linear-gradient(90deg, ${all.join(", ")})`,
        backgroundClip: "text",
        color: "transparent",
      }
    : { color: all[0] };
}
export const RoleIcon = ({ id, g }: { id: string; g?: Guild }) => {
  const r =
    g &&
    topRole(
      g.members.find((m) => m.user.id === id),
      g,
      (x) => !!(x.icon || x.unicode_emoji),
    );
  return r ? (
    <span className="role-icon" title={r.name}>
      {r.icon ? (
        <img src={`/cdn/role-icons/${r.id}/${r.icon}.png`} alt="" width={18} height={18} />
      ) : (
        r.unicode_emoji
      )}
    </span>
  ) : null;
};
/** The look of this person in this server. Without one, it is the normal look. */
export const inGuild = (user: User, g?: Guild): User => {
  const a = g?.members.find((m) => m.user.id === user.id)?.avatar;
  return a ? { ...user, face: `/cdn/guilds/${g!.id}/users/${user.id}/avatars/${a}.png` } : user;
};

export function editInServer(g: Guild): void {
  const m = g.members.find((x) => x.user.id === get().me);
  ask(
    "Edit Per-server Profile",
    [
      {
        name: "nick",
        label: "Server Nickname",
        max: 32,
        value: m?.nick ?? "",
        placeholder: m?.user.username,
      },
      { name: "avatar", label: "Picture in this server", type: "file" },
      { name: "banner", label: "Banner in this server", type: "file" },
      ...(m?.avatar || m?.banner
        ? [{ name: "clear", label: "Remove the picture and the banner", type: "checkbox" as const }]
        : []),
    ],
    "Save",
    (v) =>
      as(
        "PATCH",
        `/guilds/${g.id}/members/@me`,
        {
          ...((v.nick || null) !== (m?.nick ?? null) ? { nick: v.nick || null } : {}),
          ...(v.clear
            ? { avatar: null, banner: null }
            : {
                ...(v.avatar ? { avatar: v.avatar } : {}),
                ...(v.banner ? { banner: v.banner } : {}),
              }),
        },
        { self: true },
      ),
    false,
    `This look shows in ${g.name} only.`,
  );
}

/** What a person hears about in one server. Only this page knows it, as only Discord's own app does. */
export const showNotify = (g: Guild) => openModal(<Notify g={g} />);
function Notify({ g }: { g: Guild }) {
  const s = useStore();
  const n = notifyOf(s, g);
  const save = (part: object) =>
    set({ notify: { ...s.notify, [`${s.me}:${g.id}`]: { ...n, ...part } } });
  const off = isMuted(s, { id: g.id, parent_id: null });
  return (
    <Dialog label="Notification Settings">
      <header>
        <h2>Notification Settings</h2>
        <CloseButton />
      </header>
      <div className="fields">
        <Toggle on={off} onChange={() => mute(g.id, off ? null : 0)}>
          Mute {g.name}
          <small>A muted server shows nothing new, unless someone mentions you.</small>
        </Toggle>
        <div className="field">
          <b>Server Notification Settings</b>
          <Choice
            label="Server Notification Settings"
            value={n.level}
            onChange={(level) => save({ level })}
            list={options(NOTIFY)}
          />
        </div>
        <Toggle on={n.everyone} onChange={(everyone) => save({ everyone })}>
          Suppress @everyone and @here
        </Toggle>
        <Toggle on={n.roles} onChange={(roles) => save({ roles })}>
          Suppress All Role @mentions
        </Toggle>
      </div>
      <footer>
        <Button onClick={closeModal}>Done</Button>
      </footer>
    </Dialog>
  );
}

/** Private or not, and the same as its category or not. */
export function Private({ g, c }: { g: Guild; c: Channel }) {
  const mine = c.permission_overwrites.find((o) => o.id === g.id);
  const on = !!(BigInt(mine?.deny ?? 0) & P.VIEW_CHANNEL);
  const cat = g.channels.find((x) => x.id === c.parent_id);
  const same = (a: Channel, b: Channel) => {
    const text = (x: Channel) =>
      JSON.stringify(
        x.permission_overwrites
          .filter((o) => o.allow !== "0" || o.deny !== "0")
          .map((o) => [o.id, o.type, o.allow, o.deny])
          .sort(),
      );
    return text(a) === text(b);
  };
  const flip = () => {
    const allow = BigInt(mine?.allow ?? 0) & ~P.VIEW_CHANNEL;
    const deny = BigInt(mine?.deny ?? 0) ^ P.VIEW_CHANNEL;
    return as("PUT", `/channels/${c.id}/permissions/${g.id}`, {
      type: 0,
      allow: String(allow),
      deny: String(deny),
    }).catch(() => {});
  };
  return (
    <div className="mb-5 grid gap-3">
      {cat &&
        (same(c, cat) ? (
          <p className="note">
            <Sync size={18} /> Permissions synced with category: <b>{cat.name}</b>
          </p>
        ) : (
          <p className="note">
            <Sync size={18} /> Permissions not synced with category: <b>{cat.name}</b>
            <span className="space" />
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                as("PATCH", `/channels/${c.id}`, {
                  permission_overwrites: cat.permission_overwrites,
                }).catch(() => {})
              }
            >
              Sync Now
            </Button>
          </p>
        ))}
      <div className="note">
        <Lock size={18} />
        <Toggle className="flex-1" on={on} onChange={flip}>
          Private {c.type === 4 ? "Category" : "Channel"}
          <small>Only the members and roles that you choose below can see it.</small>
        </Toggle>
      </div>
    </div>
  );
}

const open = new Set<string>();
/** Asks one time before it shows a channel with spoilers or for adults. */
export function Gate({ channel, children }: { channel: Channel; children: ReactNode }) {
  const [, again] = useState(0);
  const nsfw = !!channel.nsfw;
  const spoiler = !!((channel.flags ?? 0) & (1 << 21));
  const key = `${get().me}:${channel.id}`;
  if ((!nsfw && !spoiler) || open.has(key)) {
    return children;
  }
  return (
    <div className="gate">
      {nsfw ? <Lock size={64} /> : <EyeOff size={64} />}
      <h2>{nsfw ? "Age-Restricted Channel" : "Spoiler Channel"}</h2>
      <p>
        {nsfw
          ? "This channel has content for adults. Do you want to go on?"
          : "This channel has spoilers. Do you want to see them?"}
      </p>
      <Button
        onClick={() => {
          open.add(key);
          again((n) => n + 1);
        }}
      >
        {nsfw ? "Continue" : "Show the Channel"}
      </Button>
    </div>
  );
}

/** Which command, button or form made this message. */
export function interactionInfo(m: Message): void {
  const i = m.interaction_metadata;
  const rows: [string, string | undefined][] = [
    ["Type", ["", "", "Command", "Button or menu", "", "Form"][i.type]],
    ["Name", i.name && `${i.command_type === 1 ? "/" : ""}${i.name}`],
    ["Used by", i.user.username],
    ["User ID", i.user.id],
    ["Interaction ID", i.id],
    ["App ID", m.application_id],
    ["Message with the button", i.interacted_message_id],
    ["Target person", i.target_user?.username],
    ["Target message", i.target_message_id],
  ];
  openModal(
    <Dialog label="Interaction Info">
      <header>
        <h2>Interaction Info</h2>
        <CloseButton />
      </header>
      <dl className="facts">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
    </Dialog>,
  );
}
export const wear = (user_id: string, guild_id: string | null) =>
  control("wear-tag", { user_id, guild_id });
