import { P } from "@sandcord/server/src/permissions.ts";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { as, become, control, openDm } from "./api.ts";
import { editConnections } from "./apps.tsx";
import { boost } from "./boosts.tsx";
import { fill, join } from "./discord.tsx";
import {
  Bot,
  EyeOff,
  IdCard,
  LogOut,
  MoreHorizontal,
  Plus,
  PlusCircle,
  UserPlus,
  UsersRound,
  X,
} from "./icons.tsx";
import { appItems } from "./interact.tsx";
import { inGuild, paint, RoleIcon, wear } from "./look.tsx";
import { time } from "./markdown.tsx";
import { agree } from "./safety.tsx";
import {
  can,
  colorOf,
  type Guild,
  get,
  guildOf,
  hex,
  type Member,
  type MenuItem,
  nameOf,
  type Role,
  set,
  toast,
  topRole,
  type User,
  useStore,
} from "./store.ts";
import { Avatar, ask, confirm, Dialog, openMenu, openModal, Tag } from "./ui.tsx";
import { isVoice, speakerMenu } from "./voice.tsx";

export const copy = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast("Copied."),
    () => toast("The browser did not allow the copy.", true),
  );
const reasonField = {
  name: "reason",
  label: "Reason",
  placeholder: "Goes into the audit log",
  max: 512,
};

/** The roles that you can give and take: below your own highest role, and not the role of a bot. */
function rolesICanGive(g: Guild): Role[] {
  const s = get();
  const top =
    topRole(
      g.members.find((m) => m.user.id === s.me),
      g,
      () => true,
    )?.position ?? 0;
  return can(g.permissions, P.MANAGE_ROLES)
    ? g.roles
        .filter(
          (r) =>
            r.id !== g.id && !r.managed && (s.power || g.owner_id === s.me || r.position < top),
        )
        .sort((a, b) => b.position - a.position)
    : [];
}
export const STATUS: [string, string][] = [
  ["online", "Online"],
  ["idle", "Idle"],
  ["dnd", "Do Not Disturb"],
  ["offline", "Invisible"],
];
/** "Playing Chess", or the text of a custom status. */
export const doing = (a: { type: number; name: string; state?: string | null }) =>
  a.type === 4
    ? (a.state ?? "")
    : `${["Playing", "Streaming", "Listening to", "Watching", "", "Competing in"][a.type]} ${a.name}`;
export const setActivity = (user_id: string) =>
  ask(
    "Activity",
    [
      {
        name: "type",
        label: "Type",
        type: "select",
        value: "4",
        options: [
          ["4", "Custom status"],
          ["0", "Playing"],
          ["2", "Listening to"],
          ["3", "Watching"],
          ["5", "Competing in"],
        ],
      },
      { name: "name", label: "Text", max: 128, placeholder: "Leave empty to clear" },
      {
        name: "details",
        label: "First line of details",
        max: 128,
        placeholder: "Ranked match",
        hint: "For a game or a song only. The bot sees it as details.",
      },
      { name: "state", label: "Second line of details", max: 128, placeholder: "In a group" },
      { name: "ago", label: "Started so many minutes ago", type: "number", min: 0, max: 10000 },
    ],
    "Save",
    (x) =>
      control("presence", {
        user_id,
        activities: !x.name
          ? []
          : x.type === "4"
            ? [{ type: 4, name: "Custom Status", state: x.name }]
            : [
                {
                  type: Number(x.type),
                  name: x.name,
                  ...(x.details ? { details: x.details } : {}),
                  ...(x.state ? { state: x.state } : {}),
                  ...(x.ago !== ""
                    ? { timestamps: { start: Date.now() - Number(x.ago) * 60_000 } }
                    : {}),
                },
              ],
      }),
  );
/** All that you can do with a person. Items that you have no right for are hidden, as in Discord. */
export function memberMenu(user: User, guild?: Guild): MenuItem[] {
  const s = get();
  const m = guild?.members.find((x) => x.user.id === user.id);
  const self = user.id === s.me;
  const path = `/guilds/${guild?.id}/members/${user.id}`;
  const may = (p: bigint) => !!m && !!guild && can(guild.permissions, p);
  const top = (id: string) =>
    topRole(
      guild!.members.find((x) => x.user.id === id),
      guild!,
      () => true,
    )?.position ?? 0;
  const above =
    !!guild &&
    (s.power ||
      (user.id !== guild.owner_id && (guild.owner_id === s.me || top(s.me!) > top(user.id))));
  const voice = guild?.voice_states.find((v) => v.user_id === user.id);
  const name = nameOf(user, guild);
  const edit = (body: object) => as("PATCH", path, body);
  const timeout = (minutes: number) =>
    edit({
      communication_disabled_until: minutes
        ? new Date(Date.now() + minutes * 60_000).toISOString()
        : null,
    });
  const muted =
    !!m?.communication_disabled_until && Date.parse(m.communication_disabled_until) > Date.now();
  return [
    { label: "Profile", onClick: () => showProfile(user) },
    ...(!user.bot && !self ? [{ label: `Act as ${name}`, onClick: () => become(user.id) }] : []),
    ...(!user.bot
      ? [
          {
            label: "Set Status",
            children: [
              ...STATUS.map(([x, label]) => ({
                label,
                ...(m ? { checked: m.status === x } : {}),
                onClick: () => control("presence", { user_id: user.id, status: x }),
              })),
              "-" as const,
              {
                label: "Device",
                children: (
                  [
                    ["desktop", "Computer"],
                    ["mobile", "Phone"],
                    ["web", "Browser"],
                  ] as const
                ).map(([device, label]) => ({
                  label,
                  onClick: () => control("presence", { user_id: user.id, device }),
                })),
              },
              { label: "Set Activity…", onClick: () => setActivity(user.id) },
            ],
          },
          { label: "New Random Look", onClick: () => control("look", { user_id: user.id }) },
        ]
      : []),
    ...(m && guild && !user.bot
      ? [
          {
            label: "Boost Server",
            children: [
              ...[1, 2, 7, 14].map((n) => ({
                label: n === 1 ? "1 Boost" : `${n} Boosts`,
                onClick: () => boost(guild, user.id, n),
              })),
              ...(m.premium_since
                ? [
                    "-" as const,
                    {
                      label: "Stop Boosting",
                      danger: true,
                      onClick: () => boost(guild, user.id, 0),
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
    ...(m && guild && !user.bot && guild.features.includes("GUILD_TAGS")
      ? [
          user.primary_guild?.identity_guild_id === guild.id
            ? { label: "Remove Server Tag", onClick: () => wear(user.id, null) }
            : { label: "Wear Server Tag", onClick: () => wear(user.id, guild.id) },
        ]
      : []),
    ...(m?.pending && guild
      ? [{ label: "Agree to Server Rules", onClick: () => agree(guild, user.id) }]
      : []),
    ...(guild
      ? [
          {
            label: "Mention",
            onClick: () => {
              dispatchEvent(new CustomEvent("sandcord:insert", { detail: `<@${user.id}>` }));
            },
          },
        ]
      : []),
    ...(!self ? [{ label: "Message", onClick: () => openDm(user.id) }] : []),
    "-",
    ...appItems(2, user.id),
    ...(m && (self ? may(P.CHANGE_NICKNAME) : may(P.MANAGE_NICKNAMES) && above)
      ? [
          {
            label: "Change Nickname",
            onClick: () =>
              ask(
                "Change nickname",
                [
                  {
                    name: "nick",
                    label: "Nickname",
                    value: m.nick ?? "",
                    max: 32,
                    placeholder: user.username,
                  },
                ],
                "Save",
                (v) =>
                  as("PATCH", self && !s.power ? `/guilds/${guild!.id}/members/@me` : path, {
                    nick: v.nick || null,
                  }),
              ),
          },
        ]
      : []),
    ...(may(P.MANAGE_ROLES)
      ? [
          {
            label: "Roles",
            children: rolesICanGive(guild!)
              .map((r): MenuItem => {
                const on = m!.roles.includes(r.id);
                return {
                  label: r.name,
                  color: r.color,
                  checked: on,
                  onClick: () => as(on ? "DELETE" : "PUT", `${path}/roles/${r.id}`),
                };
              })
              .concat([
                {
                  label: "Make a New Role…",
                  onClick: () =>
                    ask(
                      "New role",
                      [
                        { name: "name", label: "Role name", required: true, max: 100 },
                        { name: "color", label: "Color", type: "color", value: "#99aab5" },
                      ],
                      "Create",
                      async (v) => {
                        const r = await as("POST", `/guilds/${guild!.id}/roles`, {
                          name: v.name,
                          color: parseInt(v.color.slice(1), 16),
                        });
                        await as("PUT", `${path}/roles/${r.id}`);
                      },
                    ),
                },
              ]),
          },
        ]
      : []),
    "-",
    ...(guild ? speakerMenu(guild, voice) : []),
    ...(voice
      ? [
          ...(may(P.MUTE_MEMBERS)
            ? [
                {
                  label: "Server Mute",
                  checked: voice.mute,
                  onClick: () => edit({ mute: !voice.mute }),
                },
              ]
            : []),
          ...(may(P.DEAFEN_MEMBERS)
            ? [
                {
                  label: "Server Deafen",
                  checked: voice.deaf,
                  onClick: () => edit({ deaf: !voice.deaf }),
                },
              ]
            : []),
          ...(may(P.MOVE_MEMBERS)
            ? [
                {
                  label: "Move to",
                  children: guild!.channels
                    .filter((c) => isVoice(c) && c.id !== voice.channel_id)
                    .map((c) => ({ label: c.name, onClick: () => edit({ channel_id: c.id }) })),
                },
                { label: "Disconnect", danger: true, onClick: () => edit({ channel_id: null }) },
              ]
            : []),
        ]
      : m && !user.bot && !self
        ? [
            {
              label: "Put in Voice Channel",
              children: guild!.channels.filter(isVoice).map((c) => ({
                label: c.name,
                onClick: () =>
                  control("voice", { user_id: user.id, guild_id: guild!.id, channel_id: c.id }),
              })),
            },
          ]
        : []),
    "-",
    ...(!self && above && may(P.MODERATE_MEMBERS)
      ? [
          muted
            ? { label: "Remove Timeout", danger: true, onClick: () => timeout(0) }
            : {
                label: "Timeout",
                danger: true,
                children: (
                  [
                    ["60 seconds", 1],
                    ["5 minutes", 5],
                    ["10 minutes", 10],
                    ["1 hour", 60],
                    ["1 day", 1440],
                    ["1 week", 10080],
                  ] as const
                ).map(([label, n]) => ({ label, onClick: () => timeout(n) })),
              },
        ]
      : []),
    ...(!self && above && may(P.KICK_MEMBERS)
      ? [
          {
            label: `Kick ${name}`,
            danger: true,
            onClick: () =>
              ask(
                `Kick ${name}`,
                [reasonField],
                "Kick",
                (v) => as("DELETE", path, undefined, { reason: v.reason }),
                true,
                "They can join again.",
              ),
          },
        ]
      : []),
    ...(!self && above && may(P.BAN_MEMBERS)
      ? [
          {
            label: `Ban ${name}`,
            danger: true,
            onClick: () =>
              ask(
                `Ban ${name}`,
                [
                  reasonField,
                  {
                    name: "s",
                    label: "Delete messages",
                    type: "select",
                    value: "0",
                    options: [
                      ["0", "Do not delete"],
                      ["3600", "Last hour"],
                      ["86400", "Last 24 hours"],
                      ["604800", "Last 7 days"],
                    ],
                  },
                ],
                "Ban",
                (v) =>
                  as(
                    "PUT",
                    `/guilds/${guild!.id}/bans/${user.id}`,
                    { delete_message_seconds: Number(v.s) },
                    { reason: v.reason },
                  ),
                true,
              ),
          },
        ]
      : []),
    ...(m && guild!.owner_id !== user.id && !user.bot
      ? [
          {
            label: self ? "Leave Server" : `Make ${name} Leave`,
            danger: true,
            onClick: () => leave(guild!, user),
          },
        ]
      : []),
    "-",
    { label: "Copy User ID", icon: <IdCard size={18} />, onClick: () => copy(user.id) },
  ];
}
export const leave = (guild: Guild, user: User) =>
  confirm(
    `${nameOf(user, guild)} leaves ${guild.name}`,
    "Bots get the same event as for a real leave.",
    "Leave",
    () => control("leave", { guild_id: guild.id, user_id: user.id }),
  );

export function showProfile(user: User, e?: React.MouseEvent): void {
  e?.stopPropagation();
  openModal(<Profile id={user.id} fallback={user} by={e?.currentTarget.getBoundingClientRect()} />);
}
function Profile({ id, fallback, by }: { id: string; fallback: User; by?: DOMRect }) {
  const s = useStore();
  const guild = guildOf(s);
  const m = guild?.members.find((x) => x.user.id === id);
  const user = s.server?.users.find((u) => u.id === id) ?? fallback;
  const self = id === s.me;
  return (
    <Dialog
      label={`Profile of ${user.username}`}
      className={by ? "profile next" : "profile"}
      by={by}
    >
      <div
        className="banner"
        style={
          m?.banner || user.banner
            ? {
                backgroundImage: `url(${m?.banner ? `/cdn/guilds/${guild!.id}/users/${id}/banners/${m.banner}.png` : `/cdn/banners/${id}/${user.banner}.png`})`,
                backgroundSize: "cover",
              }
            : {
                background:
                  user.accent_color != null
                    ? hex(user.accent_color)
                    : (colorOf(id, guild) ?? "#5865f2"),
              }
        }
      >
        <button
          className="round-button"
          aria-label="More"
          title="More"
          onClick={(e) => openMenu(e, memberMenu(user, guild))}
        >
          <MoreHorizontal size={20} />
        </button>
      </div>
      <Avatar user={inGuild(user, guild)} size={80} status={m?.status} />
      <h2>
        {nameOf(user, guild)} <Tag user={user} />
      </h2>
      <p>
        {user.username}
        {m?.activities[0] && <> • {doing(m.activities[0])}</>}
      </p>
      {!self && !user.bot && (
        <Button
          variant="secondary"
          className="mx-4 mt-3"
          onClick={() => {
            set({ modal: null });
            void become(id);
          }}
        >
          Act as {nameOf(user, guild)}
        </Button>
      )}
      {user.bot &&
        !!s.me &&
        (() => {
          const b = s.server?.bots.find((x) => x.id === id);
          const mine = !!b?.user_installs.includes(s.me);
          return (
            b?.ways.includes("1") && (
              <Button
                variant={mine ? "secondary" : "default"}
                className="mx-4 mt-3"
                onClick={() =>
                  mine
                    ? void control("app/uninstall", { app_id: id, user_id: s.me }).then(
                        () => toast(`You removed ${user.username} from your apps.`),
                        () => {},
                      )
                    : location.assign(`/oauth2/authorize?client_id=${id}&integration_type=1`)
                }
              >
                {mine ? "Remove from My Apps" : "Add to My Apps"}
              </Button>
            )
          );
        })()}
      {user.bot &&
        (() => {
          const about = s.server?.bots.find((b) => b.id === id)?.description;
          return (
            about && (
              <>
                <h3>About Me</h3>
                <p>{about}</p>
              </>
            )
          );
        })()}
      {m && guild && (
        <>
          <h3>Member since</h3>
          <p>{time(Date.parse(m.joined_at), "D")}</p>
          <h3>Roles</h3>
          <ProfileRoles g={guild} m={m} />
        </>
      )}
      {user.bot &&
        (() => {
          const list =
            s.server?.bots
              .find((b) => b.id === id)
              ?.commands.filter((c) => c.type === 1 && (!c.guild_id || c.guild_id === guild?.id))
              .slice(0, 4) ?? [];
          return (
            list.length > 0 && (
              <>
                <h3>Commands</h3>
                <p className="chips">
                  {list.map((c) => (
                    <span key={c.id}>/{c.name}</span>
                  ))}
                </p>
              </>
            )
          );
        })()}
      {!user.bot && (self || !!user.connections?.length) && (
        <>
          <h3>Connected accounts</h3>
          <p>
            {user.connections?.map((c) => `${c.type}: ${c.name}`).join(" • ") || "None"}{" "}
            {self && (
              <button className="plain" onClick={() => editConnections(user)}>
                Change
              </button>
            )}
          </p>
        </>
      )}
      {!self && (
        <form
          className="p-4 pt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("text")).trim();
            if (!text) {
              return;
            }
            set({ modal: null });
            await openDm(id);
            await as(
              "POST",
              `/channels/${get().channelId}/messages`,
              { content: text },
              { self: true },
            ).catch(() => {});
          }}
        >
          <Input
            name="text"
            autoComplete="off"
            aria-label="Message"
            placeholder={`Message @${nameOf(user, guild)}`}
          />
        </form>
      )}
      {self && <div className="h-4" />}
    </Dialog>
  );
}

/** The roles of a person. The dot of a role is a cross when you can take it, as in Discord. */
function ProfileRoles({ g, m }: { g: Guild; m: Member }) {
  const mine = rolesICanGive(g);
  const path = (r: Role) => `/guilds/${g.id}/members/${m.user.id}/roles/${r.id}`;
  const free = mine.filter((r) => !m.roles.includes(r.id));
  const color = (r: Role) => (r.color ? hex(r.color) : "#99aab5");
  return (
    <div className="chips px-4">
      {g.roles
        .filter((r) => m.roles.includes(r.id))
        .sort((a, b) => b.position - a.position)
        .map((r) => (
          <span key={r.id}>
            {mine.includes(r) ? (
              <button
                className="take"
                style={{ background: color(r) }}
                aria-label={`Remove the role ${r.name}`}
                title="Remove role"
                onClick={() => void as("DELETE", path(r)).catch(() => {})}
              >
                <X size={8} />
              </button>
            ) : (
              <i className="dot" style={{ background: color(r) }} />
            )}
            {r.name}
          </span>
        ))}
      {free.length > 0 && (
        <button
          className="give"
          aria-label="Add a role"
          title="Add role"
          onClick={(e) =>
            openMenu(
              e,
              free.map((r) => ({
                label: r.name,
                color: r.color,
                onClick: () => as("PUT", path(r)),
              })),
            )
          }
        >
          <Plus size={12} />
        </button>
      )}
      {!m.roles.length && !free.length && <small>No roles</small>}
    </div>
  );
}

const MAX = 200;
/** The dot of a status, alone. */
export const StatusDot = ({ of }: { of: string }) => (
  <span
    className="avatar has"
    style={{ "--size": "18px", "--dot": "12px", width: 18, height: 18 } as React.CSSProperties}
  >
    <i className={`status ${of}`} style={{ left: 3, top: 3 }} />
  </span>
);
const FOR: [string, number][] = [
  ["For 15 Minutes", 15],
  ["For 1 Hour", 60],
  ["For 8 Hours", 480],
  ["For 24 Hours", 1440],
  ["For 3 Days", 4320],
  ["Forever", 0],
];
/** The status menu of a person, as in Discord: every status but "online" can have an end. */
export function statusMenu(id: string): MenuItem[] {
  const put =
    (status: string, minutes = 0) =>
    () =>
      control("presence", { user_id: id, status, minutes });
  return STATUS.flatMap(([x, label]): MenuItem[] =>
    x === "online"
      ? [{ label, icon: <StatusDot of={x} />, onClick: put(x) }, "-"]
      : [
          {
            label,
            icon: <StatusDot of={x} />,
            ...(x === "dnd"
              ? { about: "You will not receive desktop notifications" }
              : x === "offline"
                ? { about: "You will appear offline" }
                : {}),
            onClick: put(x),
            children: FOR.map(([name, minutes]) => ({ label: name, onClick: put(x, minutes) })),
          },
        ],
  );
}
/** The right-click menu of the empty space in the member list. Discord has none here: this one makes life in a test server. */
export function listMenu(g: Guild, bots: User[]): MenuItem[] {
  const here = new Set(g.members.map((m) => m.user.id));
  const away = bots.filter((b) => !here.has(b.id));
  const others = g.members.filter((m) => !m.user.bot && m.user.id !== g.owner_id);
  const run = (path: string, body: object) => () =>
    void control(path, { guild_id: g.id, ...body }).catch(() => {});
  return [
    { label: "Someone Joins…", icon: <UserPlus size={18} />, onClick: () => join(g) },
    { label: "Add a Random Person", icon: <PlusCircle size={18} />, onClick: run("join", {}) },
    {
      label: "Fill with Members",
      icon: <UsersRound size={18} />,
      children: [
        ...[5, 10, 50, 100, 500].map((count) => ({
          label: `${count} Members`,
          onClick: run("populate", { count }),
        })),
        "-",
        { label: "Choose How Many…", onClick: () => fill(g) },
      ],
    },
    ...(away.length
      ? [
          {
            label: "Add a Bot",
            icon: <Bot size={18} />,
            children: away.map((b) => ({
              label: b.username,
              onClick: run("join", { user_id: b.id }),
            })),
          },
        ]
      : []),
    "-",
    ...(others.length
      ? [
          {
            label: "Someone Leaves",
            icon: <LogOut size={18} />,
            onClick: () =>
              run("leave", {
                user_id: others[Math.floor(Math.random() * others.length)]!.user.id,
              })(),
          },
          "-" as const,
        ]
      : []),
    {
      label: "Hide Member List",
      icon: <EyeOff size={18} />,
      onClick: () => set({ showMembers: false }),
    },
  ];
}
export function MemberList({ guild }: { guild: Guild }) {
  const { showMembers, server } = useStore();
  const [max, setMax] = useState(MAX);
  if (!showMembers) {
    return null;
  }
  const on = guild.members.filter((m) => m.status !== "offline");
  const off = guild.members.filter((m) => m.status === "offline");
  const groups = new Map<Role | null, Member[]>();
  for (const m of on) {
    const r = topRole(m, guild, (x) => x.hoist) ?? null;
    groups.set(r, [...(groups.get(r) ?? []), m]);
  }
  const byName = (a: Member, b: Member) =>
    nameOf(a.user, guild).localeCompare(nameOf(b.user, guild));
  const all: [string, string, Member[]][] = [...groups]
    .sort(([a], [b]) => (b?.position ?? -1) - (a?.position ?? -1))
    .map(([r, list]) => [r?.id ?? "on", r?.name ?? "Online", list.sort(byName)]);
  if (off.length) {
    all.push(["off", "Offline", off.sort(byName)]);
  }
  // ponytail: draws 200 rows and a button for more. Use a virtual list if servers with thousands of members feel slow.
  let left = max;
  return (
    <aside
      className="members"
      aria-label="Members"
      onContextMenu={(e) =>
        openMenu(
          e,
          listMenu(
            guild,
            server!.users.filter((u) => u.bot),
          ),
        )
      }
    >
      {all.map(([key, name, list]) => {
        const shown = list.slice(0, Math.max(0, left));
        left -= list.length;
        return (
          shown.length > 0 && (
            <section key={key}>
              <h2>
                {name} — {list.length}
              </h2>
              {shown.map((m) => (
                <button
                  key={m.user.id}
                  className={`person${m.status === "offline" ? " off" : ""}`}
                  onClick={(e) => showProfile(m.user, e)}
                  onContextMenu={(e) => openMenu(e, memberMenu(m.user, guild))}
                >
                  <Avatar user={inGuild(m.user, guild)} status={m.status} />
                  <span>
                    <b style={paint(m.user.id, guild)}>{nameOf(m.user, guild)}</b>
                    <RoleIcon id={m.user.id} g={guild} />
                    <Tag user={m.user} />
                    {m.activities[0] && <small>{doing(m.activities[0])}</small>}
                  </span>
                </button>
              ))}
            </section>
          )
        );
      })}
      {left < 0 && (
        <button className="plain" onClick={() => setMax(max + MAX * 5)}>
          Show more members
        </button>
      )}
    </aside>
  );
}
