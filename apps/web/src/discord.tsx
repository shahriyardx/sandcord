import { P } from "@sandcord/server/src/permissions.ts";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { as, become, control, linkTo, openChannel, openDm, openGuild, useLoad } from "./api.ts";
import { linkedRoles } from "./apps.tsx";
import { BoostGoal, BoostPage, GuildBadge, showBoosts } from "./boosts.tsx";
import { ChannelIcon, Chat } from "./chat.tsx";
import { editEvent, showEvents } from "./events.tsx";
import { joinByInvite, newInvite } from "./extras.tsx";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CodeXml,
  EyeOff,
  FolderPlus,
  Gamepad,
  Gem,
  HeadphoneOff,
  Headphones,
  IdCard,
  Link2,
  Lock,
  LogOut,
  Logo,
  MessageCircle,
  Mic,
  MicOff,
  Pencil,
  Plus,
  PlusCircle,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sync,
  Trash2,
  UserCircle,
  UserPlus,
  UserRound,
  Users,
  UsersRound,
  Wrench,
} from "./icons.tsx";
import { editInServer, showNotify } from "./look.tsx";
import {
  copy,
  doing,
  leave,
  memberMenu,
  STATUS,
  StatusDot,
  setActivity,
  showProfile,
  statusMenu,
} from "./members.tsx";
import { SecurityActions } from "./safety.tsx";
import { ChannelSettings, GuildSettings } from "./settings.tsx";
import {
  type Channel,
  can,
  chatName,
  type Guild,
  get,
  guildOf,
  hex,
  isForum,
  isMuted,
  isText,
  type MenuItem,
  muteItem,
  nameOf,
  readItem,
  set,
  toast,
  type User,
  useStore,
} from "./store.ts";
import { threadMenu, threadsOf } from "./threads.tsx";
import {
  Avatar,
  ask,
  CloseButton,
  confirm,
  Dialog,
  GuildIcon,
  openMenu,
  openModal,
  Tag,
} from "./ui.tsx";
import { Audience, HandUp, isVoice, stageMenu, VoicePanel, VoiceRoom } from "./voice.tsx";

/** The first person has this name until they choose one. */
const NOBODY = "you";
const greeted = () => {
  try {
    return !!localStorage.getItem("sandcord.greeted");
  } catch {
    return false;
  }
};
/** The first thing that a new user sees: a name, and a random picture. */
function Welcome() {
  const s = useStore();
  const me = s.server!.users.find((u) => u.username === NOBODY);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const face = () => control("face", { user_id: me!.id }).catch(() => {});
  useEffect(() => {
    try {
      localStorage.setItem("sandcord.greeted", "1");
    } catch {
      /* private window */
    }
    if (me && !me.avatar) {
      void face();
    }
  }, []);
  if (!me) {
    return null;
  }
  return (
    <Dialog label="Welcome to sandcord" className="welcome">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          // A username is small letters with no spaces, as on Discord. The display name keeps what you typed.
          const shown = name.trim();
          const username =
            shown
              .toLowerCase()
              .replace(/[^\p{L}\p{N}._]+/gu, "_")
              .replace(/^_+|_+$/g, "") || "someone";
          await control("user", {
            user_id: me.id,
            username: username === NOBODY ? "you_" : username,
            global_name: shown,
          }).then(
            () => set({ modal: null }),
            () => setBusy(false),
          );
        }}
      >
        <div className="hello">
          <Avatar user={me} size={96} />
          <button type="button" className="plain" onClick={face}>
            <Sync size={14} /> Another picture
          </button>
        </div>
        <h2>Welcome to sandcord</h2>
        <p>This is your own Discord sandbox. What is your name?</p>
        <Input
          autoFocus
          required
          maxLength={32}
          aria-label="Your name"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button disabled={busy || !name.trim()}>Start</Button>
      </form>
    </Dialog>
  );
}

export function Discord() {
  // Discord shows "delete" on a message while you hold Shift.
  useEffect(() => {
    const on = (e: KeyboardEvent) => document.body.classList.toggle("shift", e.shiftKey);
    const off = () => document.body.classList.remove("shift");
    addEventListener("keydown", on);
    addEventListener("keyup", on);
    addEventListener("blur", off);
    return () => {
      removeEventListener("keydown", on);
      removeEventListener("keyup", on);
      removeEventListener("blur", off);
      off();
    };
  }, []);
  const s = useStore();
  const guild = guildOf(s);
  const nameless = s.server?.users.some((u) => u.username === NOBODY);
  useEffect(() => {
    if (nameless && !greeted()) {
      openModal(<Welcome />);
    }
  }, [nameless]);
  if (!s.view || !s.server) {
    return <div className="loading">Loading…</div>;
  }
  return (
    <div className="discord">
      <header className="top">
        <span className="here">
          {guild ? (
            <>
              <i className="crumbicon">
                <GuildIcon guild={guild} size={18} />
              </i>
              {guild.name}
            </>
          ) : (
            <>
              <MessageCircle size={16} />
              Direct messages
            </>
          )}
        </span>
        <a className="icon" href="/admin" title="Admin panel" aria-label="Admin panel">
          <Wrench size={18} />
        </a>
        <a
          className="icon"
          href="/developers"
          title="Developer dashboard"
          aria-label="Developer dashboard"
        >
          <CodeXml size={18} />
        </a>
      </header>
      <div className="left">
        <Rail />
        <nav className="sidebar" aria-label="Channels">
          {guild ? <Channels guild={guild} /> : <Home />}
        </nav>
        <UserPanel />
      </div>
      {s.room === "boosts" && guild ? (
        <BoostPage g={guild} />
      ) : s.room && guild?.channels.some((c) => c.id === s.room) ? (
        <VoiceRoom g={guild} id={s.room} />
      ) : (
        <Chat />
      )}
    </div>
  );
}

// ---- Servers ----
const people = () => get().server!.users.filter((u) => !u.bot);
export const newGuild = () =>
  ask(
    "Create a server",
    [
      {
        name: "name",
        label: "Server name",
        required: true,
        max: 100,
        value: `${get().view?.me.global_name ?? get().view?.me.username}'s server`,
      },
      {
        name: "count",
        label: "Fill it with members",
        type: "number",
        value: 0,
        min: 0,
        max: 5000,
        hint: "New random members, from 0 to 5000.",
      },
    ],
    "Create",
    async (v) => {
      const g = await control("guild", { name: v.name, owner_id: get().me });
      if (v.count) {
        await control("populate", { guild_id: g.id, count: v.count });
      }
      await openGuild(g.id);
    },
    false,
    <>
      Is your server already on Discord?{" "}
      <button type="button" className="plain on p-0!" onClick={() => void cloneServer()}>
        Clone a real server
      </button>
    </>,
  );
type Real = { id: string; name: string; here: boolean };
/** Copies a real server. It asks for a token only when sandcord did not start with one, or when that one is wrong. */
export async function cloneServer(): Promise<void> {
  const ready = await control("clone/servers").catch(() => null);
  if (ready?.servers) {
    return pickServer(ready.servers);
  }
  ask(
    "Clone a real server",
    [
      {
        name: "token",
        label: "Token of your real bot",
        type: "secret",
        required: true,
        hint: "The bot must be in the server. The token goes only to Discord. sandcord does not save it.",
      },
    ],
    "Next",
    async (v) => pickServer((await control("clone/servers", { token: v.token })).servers, v.token),
    false,
    <>
      You find it on the page “Bot” of your app, in the{" "}
      <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">
        Discord developer page
      </a>
      . Turn on “Server Members Intent” there too.
    </>,
  );
}
function pickServer(servers: Real[], token?: string): void {
  if (!servers.length) {
    return toast("Your bot is in no server on Discord.", true);
  }
  const copy = async (id: string, replace = false) => {
    const made = await control("clone", { token, server_id: id, replace });
    if (made.person) {
      await become(made.person);
    }
    await openGuild(made.id);
    toast(
      `Copied ${made.name}: ${made.roles} roles, ${made.channels} channels, ${made.members} members. You are now ${get().view?.me.global_name ?? get().view?.me.username}.${made.sees_all ? "" : " A channel can be missing: your bot is no administrator, so Discord hides some."}`,
    );
  };
  ask(
    "Clone a real server",
    [
      {
        name: "id",
        label: "Server",
        type: "select",
        required: true,
        value: servers.length === 1 ? servers[0]!.id : "",
        placeholder: "Choose a server",
        options: servers.map((g) => [g.id, g.here ? `${g.name} (a copy is here)` : g.name]),
      },
    ],
    "Clone",
    (v) => {
      const g = servers.find((x) => x.id === v.id)!;
      return g.here
        ? confirm(
            `Replace ${g.name}`,
            "A copy of this server is already here. All that you changed in it is lost.",
            "Replace",
            () => copy(g.id, true),
          )
        : copy(g.id);
    },
    false,
    "It copies roles, channels, permissions and members. Nothing changes on Discord. Messages and pictures do not come along.",
  );
}
const fromTemplate = () =>
  ask(
    "Create a server from a template",
    [
      { name: "template", label: "Template code", required: true },
      { name: "name", label: "Server name", required: true, max: 100 },
    ],
    "Create",
    async (v) => {
      const g = await control("guild", {
        template: v.template.trim().split("/").pop(),
        name: v.name,
        owner_id: get().me,
      });
      await openGuild(g.id);
    },
    false,
    "Make a template in the settings of a server.",
  );
const useAnInvite = () =>
  ask(
    "Join a server",
    [{ name: "code", label: "Invite link or code", required: true }],
    "Join",
    (v) => joinByInvite(v.code.trim().split("/").pop()!),
  );
export const fill = (g: { id: string }) =>
  ask(
    "Fill the server with members",
    [
      {
        name: "count",
        label: "How many",
        type: "number",
        value: 50,
        min: 1,
        max: 5000,
        required: true,
      },
    ],
    "Add members",
    (v) => control("populate", { guild_id: g.id, count: v.count }),
    false,
    "They look as if they were always here, so bots get no join events. Bots connect again to read the new list.",
  );
export function join(g: Pick<Guild, "id" | "members">): void {
  const here = new Set(g.members.map((m) => m.user.id));
  ask(
    "Someone joins",
    [
      {
        name: "user",
        label: "Who",
        type: "select",
        value: "",
        options: [
          ["", "A new person"],
          ...get()
            .server!.users.filter((u) => !here.has(u.id))
            .map((u): [string, string] => [u.id, u.username + (u.bot ? " (bot)" : "")]),
        ],
      },
      {
        name: "username",
        label: "Name of the new person",
        placeholder: "Leave empty for a random name",
        max: 32,
      },
      {
        name: "invite",
        label: "With invite code",
        placeholder: "Optional. The use of the invite counts.",
      },
    ],
    "Join",
    (v) =>
      control("join", {
        ...(v.invite ? { invite: v.invite.trim().split("/").pop() } : { guild_id: g.id }),
        ...(v.user ? { user_id: v.user } : { username: v.username || undefined }),
      }),
    false,
    "Bots get the same event as for a real join.",
  );
}

const inviteTo = (g: Guild) =>
  g.channels.find((x) => x.id === g.system_channel_id) ?? g.channels.find(isText);
const hideItem = (): MenuItem => ({
  label: "Hide Muted Channels",
  checked: get().hideMuted,
  onClick: () => set({ hideMuted: !get().hideMuted }),
});
/** `icon` is the right-click menu of the server icon. The other one drops down from the name of the server and has pictures. */
function guildMenu(g: Guild, icon = false): MenuItem[] {
  const may = (p: bigint) => can(g.permissions, p);
  const first = inviteTo(g);
  const settings =
    may(P.MANAGE_GUILD) || may(P.MANAGE_ROLES) || may(P.BAN_MEMBERS) || may(P.VIEW_AUDIT_LOG);
  const open = (start?: string) => openModal(<GuildSettings id={g.id} start={start} />);
  const pages: [string, bigint][] = [
    ["Server Profile", P.MANAGE_GUILD],
    ["Engagement", P.MANAGE_GUILD],
    ["Boost Perks", P.MANAGE_GUILD],
    ["Roles", P.MANAGE_ROLES],
    ["Emoji", P.CREATE_GUILD_EXPRESSIONS],
    ["Stickers", P.CREATE_GUILD_EXPRESSIONS],
    ["Members", 0n],
    ["Invites", P.MANAGE_GUILD],
    ["Integrations", P.MANAGE_GUILD],
    ["Access", P.MANAGE_GUILD],
    ["Safety Setup", P.MANAGE_GUILD],
    ["AutoMod", P.MANAGE_GUILD],
    ["Audit Log", P.VIEW_AUDIT_LOG],
    ["Bans", P.BAN_MEMBERS],
    ["Community", P.MANAGE_GUILD],
    ["Server Template", P.MANAGE_GUILD],
  ];
  const pic = (node: ReactNode) => (icon ? {} : { icon: node });
  const invite: MenuItem[] =
    first && may(P.CREATE_INSTANT_INVITE)
      ? [
          {
            label: "Invite to Server",
            ...pic(<UserPlus size={18} />),
            onClick: () => newInvite(first, g),
          },
        ]
      : [];
  const make: MenuItem[] = [
    ...(may(P.MANAGE_CHANNELS)
      ? [
          {
            label: "Create Channel",
            ...pic(<PlusCircle size={18} />),
            onClick: () => newChannel(g, null),
          },
          {
            label: "Create Category",
            ...pic(<FolderPlus size={18} />),
            onClick: () => newChannel(g, null, 4),
          },
        ]
      : []),
    ...(may(P.CREATE_EVENTS) || may(P.MANAGE_EVENTS)
      ? [{ label: "Create Event", ...pic(<CalendarDays size={18} />), onClick: () => editEvent(g) }]
      : []),
  ];
  // These two are not in Discord. They make life in a test server.
  const ours: MenuItem[] = [
    { label: "Someone Joins…", ...pic(<UserRound size={18} />), onClick: () => join(g) },
    { label: "Fill with Members…", ...pic(<UsersRound size={18} />), onClick: () => fill(g) },
  ];
  const end: MenuItem[] = [
    g.owner_id === get().me || get().power
      ? {
          label: "Delete Server",
          ...pic(<Trash2 size={18} />),
          danger: true,
          onClick: () =>
            confirm(
              `Delete ${g.name}`,
              "This deletes the server and all its messages. You cannot undo it.",
              "Delete server",
              () =>
                control("guild/delete", {
                  guild_id: g.id,
                  ...(get().power ? {} : { user_id: get().me }),
                }),
            ),
        }
      : {
          label: "Leave Server",
          ...pic(<LogOut size={18} />),
          danger: true,
          onClick: () => leave(g, get().view!.me),
        },
  ];
  const id: MenuItem = {
    label: "Copy Server ID",
    icon: <IdCard size={18} />,
    onClick: () => copy(g.id),
  };
  const roles: MenuItem[] = g.roles.some((x) => x.links)
    ? [{ label: "Linked Roles", ...pic(<Link2 size={18} />), onClick: () => linkedRoles(g) }]
    : [];
  // A normal member sees few items, as on Discord. This one is ours: it brings back all the others.
  const power: MenuItem[] =
    settings && may(P.MANAGE_CHANNELS) && !get().power
      ? []
      : [
          {
            label: get().power ? "Turn Off Admin Power" : "Turn On Admin Power",
            ...pic(get().power ? <ShieldCheck size={18} /> : <Shield size={18} />),
            onClick: () => {
              set({ power: !get().power });
              toast(
                get().power
                  ? "You can do everything now."
                  : "You have the rights of this person again.",
              );
            },
          },
        ];
  return icon
    ? [
        readItem([...g.channels, ...g.threads].map((c) => c.id)),
        "-",
        ...invite,
        "-",
        muteItem(g.id, "Server"),
        hideItem(),
        "-",
        ...(settings
          ? [
              {
                label: "Server Settings",
                children: pages
                  .filter(([, p]) => may(p))
                  .map(([n]) => ({ label: n, onClick: () => open(n) })),
              },
            ]
          : []),
        { label: "Notification Settings", onClick: () => showNotify(g) },
        { label: "Edit Per-server Profile", onClick: () => editInServer(g) },
        { label: "Edit Profile", onClick: editMe },
        "-",
        ...make,
        "-",
        ...ours,
        ...power,
        "-",
        ...end,
        "-",
        id,
      ]
    : [
        { label: "Server Boost", icon: <Gem size={18} />, onClick: () => showBoosts(g) },
        "-",
        ...invite,
        ...(settings
          ? [{ label: "Server Settings", icon: <Settings size={18} />, onClick: () => open() }]
          : []),
        ...make,
        ...roles,
        "-",
        ...ours,
        ...power,
        "-",
        { label: "Notification Settings", icon: <Bell size={18} />, onClick: () => showNotify(g) },
        {
          label: "Edit Per-server Profile",
          icon: <Pencil size={18} />,
          onClick: () => editInServer(g),
        },
        { ...(hideItem() as object), icon: <EyeOff size={18} /> } as MenuItem,
        "-",
        ...(may(P.MANAGE_GUILD)
          ? [
              {
                label: "Security Actions",
                icon: <Lock size={18} />,
                danger: true,
                onClick: () => openModal(<SecurityActions id={g.id} />),
              },
            ]
          : []),
        ...end,
        "-",
        id,
      ];
}

function Rail() {
  const s = useStore();
  const badge = (ids: string[]) => ids.reduce((n, id) => n + (s.unread[id] ?? 0), 0);
  const item = (
    id: string,
    name: string,
    ids: string[],
    body: React.ReactNode,
    menu?: MenuItem[],
  ) => {
    const n = badge(ids);
    const fresh = ids.some((x) => x in s.unread);
    return (
      <li key={id} className={`${s.guildId === id ? "on" : ""}${fresh ? " fresh" : ""}`}>
        <button
          className="server"
          aria-label={name}
          aria-current={s.guildId === id}
          title={name}
          onClick={() => void openGuild(id)}
          onContextMenu={menu && ((e) => openMenu(e, menu))}
        >
          {body}
        </button>
        {n > 0 && <b className="badge">{n > 99 ? "99+" : n}</b>}
      </li>
    );
  };
  return (
    <nav className="rail" aria-label="Servers">
      <ul>
        {item(
          "home",
          "Direct messages",
          s.view!.dms.map((c) => c.id),
          <Logo size={28} />,
        )}
        <hr />
        {s.view!.guilds.map((g) =>
          item(
            g.id,
            g.name,
            g.channels.map((c) => c.id),
            <GuildIcon guild={g} />,
            guildMenu(g, true),
          ),
        )}
        <li>
          <button
            className="server add"
            aria-label="Add a server"
            title="Add a server"
            onClick={(e) =>
              openMenu(e, [
                { label: "Create a Server…", onClick: newGuild },
                { label: "Clone a Real Server…", onClick: cloneServer },
                { label: "Create from a Template…", onClick: fromTemplate },
                { label: "Join with an Invite…", onClick: useAnInvite },
              ])
            }
          >
            <Plus size={24} />
          </button>
        </li>
      </ul>
    </nav>
  );
}

// ---- Channels ----
function newChannel(g: Guild, parent: string | null, type?: number): void {
  ask(
    type === 4
      ? "Create category"
      : type === undefined
        ? "Create channel"
        : `Create ${(KIND[type] ?? "text").toLowerCase()} channel`,
    [
      ...(type !== undefined
        ? []
        : [
            {
              name: "type",
              label: "Channel type",
              type: "cards" as const,
              value: String(type ?? 0),
              options: [
                ["0", "Text"],
                ["2", "Voice"],
                ["15", "Forum"],
                ["5", "Announcement"],
                ["13", "Stage"],
              ] as [string, string][],
              about: Object.fromEntries(
                [
                  [0, "Send messages, pictures, emoji and polls"],
                  [2, "Talk together, or listen to a bot"],
                  [15, "A place for posts and answers"],
                  [5, "News that other servers can follow"],
                  [13, "A few people speak, the others listen"],
                ].map(([t, text]) => [
                  t,
                  [<ChannelIcon type={t as number} size={22} />, text] as [React.ReactNode, string],
                ]),
              ),
            },
          ]),
      {
        name: "name",
        label: type === 4 ? "Category name" : "Channel name",
        required: true,
        max: 100,
        placeholder: type === 4 ? "New category" : "new-channel",
      },
      {
        name: "secret",
        label: "Private",
        type: "checkbox" as const,
        hint: "Only members with the right to manage, or the ones you choose later, can see it.",
      },
    ],
    "Create",
    async (v) => {
      const c = await as("POST", `/guilds/${g.id}/channels`, {
        name: v.name,
        type: type ?? Number(v.type),
        parent_id: parent,
        ...(v.secret
          ? {
              permission_overwrites: [
                { id: g.id, type: 0, allow: "0", deny: String(P.VIEW_CHANNEL) },
              ],
            }
          : {}),
      });
      if (isText(c) || isForum(c)) {
        setTimeout(() => void openChannel(c.id), 150);
      }
    },
  );
}
const KIND: Record<number, string> = {
  0: "Text",
  2: "Voice",
  5: "Announcement",
  13: "Stage",
  15: "Forum",
};
const siblings = (g: Guild, c: Channel) =>
  g.channels
    .filter((x) =>
      c.type === 4
        ? x.type === 4
        : x.type !== 4 && x.parent_id === c.parent_id && isVoice(x) === isVoice(c),
    )
    .sort(order);
/** Puts the channel at a place in its category. */
async function place(g: Guild, c: Channel, at: number) {
  const list = siblings(g, c).filter((x) => x.id !== c.id);
  list.splice(at, 0, c);
  await as(
    "PATCH",
    `/guilds/${g.id}/channels`,
    list.map((x, position) => ({ id: x.id, position })),
  );
}
function moveItem(g: Guild, c: Channel): MenuItem {
  const list = siblings(g, c);
  const i = list.findIndex((x) => x.id === c.id);
  const to = (parent_id: string | null) => as("PATCH", `/channels/${c.id}`, { parent_id });
  return {
    label: "Move to…",
    children: [
      ...(c.type === 4
        ? []
        : [
            {
              label: "Category",
              children: [
                { label: "No Category", checked: !c.parent_id, onClick: () => to(null) },
                ...g.channels
                  .filter((x) => x.type === 4)
                  .sort(order)
                  .map((x) => ({
                    label: x.name,
                    checked: x.id === c.parent_id,
                    onClick: () => to(x.id),
                  })),
              ],
            },
            "-" as const,
          ]),
      {
        label: c.type === 4 ? "First" : "First in Category",
        off: i === 0,
        onClick: () => place(g, c, 0),
      },
      { label: "One Up", off: i === 0, onClick: () => place(g, c, i - 1) },
      { label: "One Down", off: i === list.length - 1, onClick: () => place(g, c, i + 1) },
      {
        label: c.type === 4 ? "Last" : "Last in Category",
        off: i === list.length - 1,
        onClick: () => place(g, c, list.length),
      },
    ],
  };
}
const duplicate = (g: Guild, c: Channel) =>
  ask(
    "Duplicate channel",
    [{ name: "name", label: "Channel name", required: true, max: 100, value: c.name }],
    "Duplicate",
    (v) =>
      as("POST", `/guilds/${g.id}/channels`, {
        name: v.name,
        type: c.type,
        parent_id: c.parent_id,
        permission_overwrites: c.permission_overwrites,
        ...(isVoice(c)
          ? { user_limit: c.user_limit ?? 0, bitrate: c.bitrate, rtc_region: c.rtc_region }
          : { topic: c.topic, nsfw: c.nsfw, rate_limit_per_user: c.rate_limit_per_user ?? 0 }),
      }),
    false,
    "The new channel has the same permissions, but no messages.",
  );
function channelMenu(g: Guild, c: Channel): MenuItem[] {
  const may = can(c.permissions, P.MANAGE_CHANNELS);
  const voice = isVoice(c);
  const threads = g.threads.filter((t) => t.parent_id === c.id).map((t) => t.id);
  return [
    readItem([c.id, ...threads]),
    "-",
    ...(can(c.permissions, P.CREATE_INSTANT_INVITE)
      ? [{ label: voice ? "Invite to Voice" : "Invite to Channel", onClick: () => newInvite(c, g) }]
      : []),
    { label: "Copy Link", onClick: () => copy(location.origin + linkTo(c.id)) },
    ...(c.type === 5
      ? [
          {
            label: "Follow…",
            onClick: () => {
              const to = get().view!.guilds.flatMap((x) =>
                x.channels
                  .filter((y) => y.type === 0 && can(y.permissions, P.MANAGE_WEBHOOKS))
                  .map((y): [string, string] => [y.id, `${x.name} / #${y.name}`]),
              );
              ask(
                `Follow #${c.name}`,
                [
                  {
                    name: "to",
                    label: "Show its news in",
                    type: "select",
                    value: to[0]?.[0],
                    options: to,
                  },
                ],
                "Follow",
                (v) => as("POST", `/channels/${c.id}/followers`, { webhook_channel_id: v.to }),
                false,
                "Each message that someone publishes goes there.",
              );
            },
          },
        ]
      : []),
    "-",
    ...stageMenu(g, c),
    "-",
    muteItem(c.id, "Channel"),
    "-",
    ...(may
      ? [
          moveItem(g, c),
          "-" as const,
          { label: "Edit Channel", onClick: () => openModal(<ChannelSettings id={c.id} />) },
          { label: "Duplicate Channel", onClick: () => duplicate(g, c) },
          {
            label: `Create ${KIND[c.type] ?? "Text"} Channel`,
            onClick: () => newChannel(g, c.parent_id, c.type),
          },
          {
            label: "Delete Channel",
            danger: true,
            onClick: () =>
              confirm(`Delete ${c.name}`, "You cannot undo this.", "Delete", () =>
                as("DELETE", `/channels/${c.id}`),
              ),
          },
          "-" as const,
        ]
      : []),
    { label: "Copy Channel ID", icon: <IdCard size={18} />, onClick: () => copy(c.id) },
  ];
}
const order = (a: Channel, b: Channel) =>
  Number(isVoice(a)) - Number(isVoice(b)) || a.position - b.position || a.id.localeCompare(b.id);

function Channels({ guild: g }: { guild: Guild }) {
  const [shut, setShut] = useState<Set<string>>(new Set());
  const s = useStore();
  const [events] = useLoad<any[]>(
    `/guilds/${g.id}/scheduled-events`,
    /^GUILD_SCHEDULED_EVENT_(C|D|UPDATE)/,
    [],
  );
  const row = (c: Channel) => {
    const inside = g.voice_states.filter((v) => v.channel_id === c.id);
    const manage = can(c.permissions, P.MANAGE_CHANNELS);
    return (
      <li
        key={c.id}
        className={`${(s.room ?? s.channelId) === c.id ? "on" : ""}${c.id in s.unread ? " fresh" : ""}${isMuted(s, c) ? " muted" : ""}`}
      >
        <div className="channel" onContextMenu={(e) => openMenu(e, channelMenu(g, c))}>
          <button onClick={() => void (isVoice(c) ? enter(g, c) : openChannel(c.id))}>
            <ChannelIcon type={c.type} />
            <span>{c.name}</span>
            {!!c.user_limit && (
              <small>
                {inside.length}/{c.user_limit}
              </small>
            )}
          </button>
          {(s.unread[c.id] ?? 0) > 0 && <b className="badge">{s.unread[c.id]}</b>}
          {can(c.permissions, P.CREATE_INSTANT_INVITE) && (
            <button
              className="icon gear"
              aria-label={`Invite people to ${c.name}`}
              title="Create invite"
              onClick={() => newInvite(c, g)}
            >
              <UserPlus size={16} />
            </button>
          )}
          {manage && (
            <button
              className="icon gear"
              title="Edit channel"
              aria-label={`Edit ${c.name}`}
              onClick={() => openModal(<ChannelSettings id={c.id} />)}
            >
              <Settings size={16} />
            </button>
          )}
        </div>
        {threadsOf(g, c.id)
          .filter((t) => t.id === s.channelId || (t.member && !t.thread_metadata!.archived))
          .map((t) => (
            <div
              key={t.id}
              className={`channel thread${t.id === s.channelId ? " here" : ""}${t.id in s.unread ? " new" : ""}`}
              onContextMenu={(e) => openMenu(e, threadMenu(g, t))}
            >
              <button onClick={() => void openChannel(t.id)}>
                <span>{t.name}</span>
              </button>
              {(s.unread[t.id] ?? 0) > 0 && <b className="badge">{s.unread[t.id]}</b>}
            </div>
          ))}
        {g.stage_instances
          .filter((x) => x.channel_id === c.id)
          .map((x) => (
            <p key="stage" className="stage">
              <b>Live</b> {x.topic}
            </p>
          ))}
        {inside.length > 0 && (
          <ul className="inside">
            {inside.map((v) => {
              const u = g.members.find((m) => m.user.id === v.user_id)?.user;
              return (
                u && (
                  <li key={u.id}>
                    <button
                      onClick={(e) => showProfile(u, e)}
                      onContextMenu={(e) => openMenu(e, memberMenu(u, g))}
                    >
                      <span className={s.speaking[u.id] ? "ring on" : "ring"}>
                        <Avatar user={u} size={24} />
                      </span>
                      <span>{nameOf(u, g)}</span>
                      {v.request_to_speak ? <HandUp /> : v.suppress && <Audience />}
                      {(v.mute || v.self_mute) && (
                        <MicOff size={14} color={v.mute ? "#f23f43" : undefined} />
                      )}
                      {(v.deaf || v.self_deaf) && (
                        <HeadphoneOff size={14} color={v.deaf ? "#f23f43" : undefined} />
                      )}
                    </button>
                  </li>
                )
              );
            })}
          </ul>
        )}
      </li>
    );
  };
  const cats = g.channels.filter((c) => c.type === 4);
  const toggle = (id: string) => {
    const next = new Set(shut);
    if (!next.delete(id)) {
      next.add(id);
    }
    setShut(next);
  };
  const categoryMenu = (c: Channel): MenuItem[] => [
    readItem(g.channels.filter((x) => x.parent_id === c.id).map((x) => x.id)),
    "-",
    { label: "Collapse Category", checked: shut.has(c.id), onClick: () => toggle(c.id) },
    { label: "Collapse All Categories", onClick: () => setShut(new Set(cats.map((x) => x.id))) },
    "-",
    muteItem(c.id, "Category"),
    "-",
    ...(can(c.permissions, P.MANAGE_CHANNELS)
      ? [
          moveItem(g, c),
          "-" as const,
          { label: "Edit Category", onClick: () => openModal(<ChannelSettings id={c.id} />) },
          {
            label: "Delete Category",
            danger: true,
            onClick: () =>
              confirm(
                `Delete ${c.name}`,
                "The channels in it stay. You cannot undo this.",
                "Delete",
                () => as("DELETE", `/channels/${c.id}`),
              ),
          },
          "-" as const,
        ]
      : []),
    { label: "Copy Category ID", icon: <IdCard size={18} />, onClick: () => copy(c.id) },
  ];
  const shown = (c: Channel) =>
    !s.hideMuted || !isMuted(s, c) || c.id === s.channelId || c.id in s.unread;
  const invite = inviteTo(g);
  /** The menu of the empty space, as in Discord. */
  const empty = (): MenuItem[] => [
    hideItem(),
    "-",
    ...(can(g.permissions, P.MANAGE_CHANNELS)
      ? [
          { label: "Create Channel", onClick: () => newChannel(g, null) },
          { label: "Create Category", onClick: () => newChannel(g, null, 4) },
        ]
      : []),
    ...(invite && can(g.permissions, P.CREATE_INSTANT_INVITE)
      ? [{ label: "Invite to Server", onClick: () => newInvite(invite, g) }]
      : []),
  ];
  const inside = (id: string | null) =>
    g.channels
      .filter(
        (c) =>
          c.type !== 4 &&
          (c.parent_id === id ||
            (id === null && c.parent_id && !g.channels.some((x) => x.id === c.parent_id))),
      )
      .sort(order);
  return (
    <>
      <div className="title">
        <button
          onClick={(e) =>
            openMenu(
              {
                preventDefault() {},
                stopPropagation() {},
                clientX: e.currentTarget.getBoundingClientRect().left + 10,
                clientY: e.currentTarget.getBoundingClientRect().bottom + 6,
              },
              guildMenu(g),
            )
          }
          onContextMenu={(e) => openMenu(e, guildMenu(g))}
        >
          <GuildBadge g={g} />
          <span>{g.name}</span>
          <ChevronDown size={14} />
        </button>
        {invite && can(g.permissions, P.CREATE_INSTANT_INVITE) && (
          <button
            className="icon"
            aria-label="Invite people"
            title="Invite people"
            onClick={() => newInvite(invite, g)}
          >
            <UserPlus size={20} />
          </button>
        )}
      </div>
      <BoostGoal g={g} />
      <div className="list" onContextMenu={(e) => openMenu(e, empty())}>
        <ul>
          <li>
            <div className="channel">
              <button onClick={() => showEvents(g.id)}>
                <CalendarDays size={20} />
                <span>Events</span>
              </button>
              {!!events?.length && (
                <b className={events.some((e) => e.status === 2) ? "count live" : "count"}>
                  {events.some((e) => e.status === 2) ? "Now" : events.length}
                </b>
              )}
            </div>
          </li>
          {[P.MANAGE_GUILD, P.KICK_MEMBERS, P.BAN_MEMBERS, P.MANAGE_ROLES].some((p) =>
            can(g.permissions, p),
          ) && (
            <li>
              <div className="channel">
                <button onClick={() => openModal(<GuildSettings id={g.id} start="Members" />)}>
                  <Users size={20} />
                  <span>Members</span>
                </button>
              </div>
            </li>
          )}
          <li className={s.room === "boosts" ? "on" : ""}>
            <div className="channel">
              <button
                aria-current={s.room === "boosts" ? "page" : undefined}
                onClick={() => showBoosts(g)}
              >
                <Gem size={20} />
                <span>Server Boosts</span>
              </button>
            </div>
          </li>
        </ul>
        <hr />
        <ul>{inside(null).filter(shown).map(row)}</ul>
        {g.channels
          .filter(
            (c) =>
              c.type === 4 && (!s.hideMuted || !inside(c.id).length || inside(c.id).some(shown)),
          )
          .sort(order)
          .map((c) => (
            <section key={c.id}>
              <div className="category" onContextMenu={(e) => openMenu(e, categoryMenu(c))}>
                <button aria-expanded={!shut.has(c.id)} onClick={() => toggle(c.id)}>
                  <span>{c.name}</span>
                  {shut.has(c.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                </button>
                {can(c.permissions, P.MANAGE_CHANNELS) && (
                  <button
                    className="icon"
                    aria-label={`Create a channel in ${c.name}`}
                    onClick={() => newChannel(g, c.id)}
                  >
                    <Plus size={18} />
                  </button>
                )}
              </div>
              <ul>
                {inside(c.id)
                  .filter(shown)
                  .filter((x) => !shut.has(c.id) || x.id === s.channelId || x.id in s.unread)
                  .map(row)}
              </ul>
            </section>
          ))}
      </div>
    </>
  );
}
const enter = (g: Guild, c: Channel) => {
  set({ room: c.id });
  if (!g.voice_states.some((v) => v.user_id === get().me && v.channel_id === c.id)) {
    void control("voice", { user_id: get().me, guild_id: g.id, channel_id: c.id });
  }
};

function Home() {
  const [q, setQ] = useState("");
  const fits = (u: User) =>
    `${u.username} ${u.global_name ?? ""}`.toLowerCase().includes(q.toLowerCase());
  const statusOf = (id: string) => {
    for (const g of s.view!.guilds) {
      const m = g.members.find((x) => x.user.id === id);
      if (m) {
        return m.status;
      }
    }
    return "offline";
  };
  const s = useStore();
  const dms = [...s.view!.dms].sort(
    (a, b) =>
      Number(BigInt(b.last_message_id ?? b.id) - BigInt(a.last_message_id ?? a.id) > 0n) * 2 - 1,
  );
  return (
    <>
      <div className="title">
        <label className="findchat">
          <Search size={14} />
          <input
            aria-label="Find or start a conversation"
            placeholder="Find or start a conversation"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </div>
      <div className="list">
        <h2 className="label first">Direct Messages</h2>
        <ul>
          {dms
            .filter((c) =>
              c.type === 3
                ? chatName(c).toLowerCase().includes(q.toLowerCase())
                : fits(c.recipients![0]!),
            )
            .map((c) => {
              const u = c.recipients![0];
              const group = c.type === 3;
              return (
                <li
                  key={c.id}
                  className={`${s.channelId === c.id ? "on" : ""}${c.id in s.unread ? " fresh" : ""}`}
                >
                  <div className="channel">
                    <button
                      onClick={() => void openChannel(c.id)}
                      onContextMenu={(e) =>
                        openMenu(
                          e,
                          group
                            ? [
                                {
                                  label: "Leave Group",
                                  danger: true,
                                  icon: <LogOut size={18} />,
                                  onClick: () => as("DELETE", `/channels/${c.id}`),
                                },
                              ]
                            : memberMenu(u!),
                        )
                      }
                    >
                      {group ? (
                        c.icon ? (
                          <img
                            className="size-8 shrink-0 rounded-full object-cover"
                            src={`/cdn/channel-icons/${c.id}/${c.icon}.png`}
                            width={32}
                            height={32}
                            alt=""
                          />
                        ) : (
                          <span className="grid size-8 place-items-center rounded-full bg-[#5865f2] text-white">
                            <UsersRound size={18} />
                          </span>
                        )
                      ) : (
                        <Avatar user={u!} status={statusOf(u!.id)} />
                      )}
                      <span>
                        {chatName(c)}
                        {group && (
                          <small className="block text-xs text-muted-foreground">
                            {c.recipients!.length + 1} Members
                          </small>
                        )}
                      </span>
                      {!group && <Tag user={u!} />}
                    </button>
                    {(s.unread[c.id] ?? 0) > 0 && <b className="badge">{s.unread[c.id]}</b>}
                  </div>
                </li>
              );
            })}
        </ul>
        <h2 className="label">Everyone Else</h2>
        <ul>
          {s
            .server!.users.filter(
              (u) =>
                u.id !== s.me &&
                fits(u) &&
                !dms.some((c) => c.type === 1 && c.recipients![0]!.id === u.id),
            )
            .slice(0, 100)
            .map((u) => (
              <li key={u.id}>
                <div className="channel">
                  <button
                    onClick={() => void openDm(u.id)}
                    onContextMenu={(e) => openMenu(e, memberMenu(u))}
                  >
                    <Avatar user={u} status={statusOf(u.id)} />
                    <span>{nameOf(u)}</span>
                    <Tag user={u} />
                  </button>
                </div>
              </li>
            ))}
        </ul>
      </div>
    </>
  );
}

// ---- You ----
function UserPanel() {
  const s = useStore();
  const me = s.view!.me;
  const g = s.view!.guilds.find((x) => x.voice_states.some((v) => v.user_id === me.id));
  const v = g?.voice_states.find((x) => x.user_id === me.id);
  const voice = (body: object) => control("voice", { user_id: me.id, guild_id: g!.id, ...body });
  return (
    <div className="you">
      {v && <VoicePanel g={g!} v={v} talking={s.talking} />}
      <div className="me">
        <button
          className="who"
          aria-label="Your card"
          onClick={(e) => {
            const r = e.currentTarget.closest(".you")!.getBoundingClientRect();
            openModal(<MyCard by={r} />);
          }}
          onContextMenu={(e) =>
            openMenu(e, [
              ...statusMenu(me.id),
              "-",
              { label: "Set Activity…", onClick: () => setActivity(me.id) },
              { label: "Edit Profile…", onClick: editMe },
            ])
          }
        >
          <Avatar user={me} status={s.view!.presence.status} />
          <span>
            <b>{nameOf(me)}</b>
            <small>{me.username}</small>
          </span>
        </button>
        <button
          className={v?.self_mute ? "icon red" : "icon"}
          aria-label="Mute"
          title={v ? "Mute" : "Join a voice channel first"}
          disabled={!v}
          aria-pressed={!!v?.self_mute}
          onClick={() => voice({ self_mute: !v!.self_mute })}
        >
          {v?.self_mute ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button
          className={v?.self_deaf ? "icon red" : "icon"}
          aria-label="Deafen"
          title={v ? "Deafen" : "Join a voice channel first"}
          disabled={!v}
          aria-pressed={!!v?.self_deaf}
          onClick={() => voice({ self_deaf: !v!.self_deaf })}
        >
          {v?.self_deaf ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
        </button>
        <button
          className={s.power ? "icon power" : "icon"}
          aria-label="Admin power"
          aria-pressed={s.power}
          title={
            s.power
              ? "Admin power is ON: you can do everything"
              : "Admin power is OFF: you have the rights of this person"
          }
          onClick={() => set({ power: !s.power })}
        >
          {s.power ? <ShieldCheck size={18} /> : <Shield size={18} />}
        </button>
        <button className="icon" aria-label="User settings" title="User Settings" onClick={editMe}>
          <Settings size={18} />
        </button>
      </div>
    </div>
  );
}
/** The small card above your name. */
function MyCard({ by }: { by: DOMRect }) {
  const s = useStore();
  const me = s.view!.me;
  const now = s.view!.presence.status;
  const act = s.view!.presence.activities?.[0];
  const here =
    guildOf(s)
      ?.members.filter((m) => !m.user.bot)
      .map((m) => m.user) ?? [];
  const full = s.server?.users.find((u) => u.id === me.id);
  const show = (items: MenuItem[]) => (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    openMenu(
      { preventDefault() {}, stopPropagation() {}, clientX: r.right + 10, clientY: r.top - 8 },
      items,
    );
  };
  // The people of the open server come first, because these are the ones that a test needs.
  const others: MenuItem[] = [
    ...[me, ...here.filter((u) => u.id !== me.id)].slice(0, 8).map((u) => ({
      label: nameOf(u),
      about: u.username,
      icon: <Avatar user={u} size={24} />,
      ...(u.id === me.id ? { checked: true } : {}),
      onClick: () => {
        set({ modal: null });
        return become(u.id);
      },
    })),
    "-",
    { label: "Manage Accounts", icon: <Users size={18} />, onClick: () => openModal(<Switcher />) },
  ];
  const close = () => set({ menu: null });
  const line = (icon: ReactNode, text: string, items: MenuItem[]) => (
    <button onClick={show(items)} onMouseEnter={show(items)}>
      {icon}
      {text}
      <ChevronRight size={14} />
    </button>
  );
  return (
    <Dialog label="Your card" className="profile" by={by} place="above">
      <div
        className="banner"
        style={
          full?.banner
            ? { background: `url(/cdn/banners/${me.id}/${full.banner}.png) center / cover` }
            : { background: full?.accent_color != null ? hex(full.accent_color) : "#5865f2" }
        }
      />
      <Avatar user={me} size={80} status={now} />
      <h2>{nameOf(me)}</h2>
      <p>
        {me.username}
        {act && <> • {doing(act)}</>}
      </p>
      <div className="lines">
        <button
          onMouseEnter={close}
          onClick={() => {
            set({ modal: null });
            editMe();
          }}
        >
          <Pencil size={18} />
          Edit Profile
        </button>
        <hr />
        {line(
          <StatusDot of={now} />,
          STATUS.find(([x]) => x === now)?.[1] ?? "Online",
          statusMenu(me.id),
        )}
      </div>
      <div className="lines">
        <button
          onMouseEnter={close}
          onClick={() => {
            set({ modal: null });
            setActivity(me.id);
          }}
        >
          <Gamepad size={18} />
          Set Activity
        </button>
        <hr />
        {line(<UserCircle size={18} />, "Switch Accounts", others)}
        <hr />
        <button onMouseEnter={close} onClick={() => void copy(me.id)}>
          <IdCard size={18} />
          Copy User ID
        </button>
      </div>
    </Dialog>
  );
}
function editMe(): void {
  const { view, server } = get();
  const me = view!.me;
  const full = server!.users.find((u) => u.id === me.id)!;
  ask(
    "Edit profile",
    [
      { name: "username", label: "Username", value: me.username, required: true, max: 32 },
      { name: "global_name", label: "Display name", value: me.global_name ?? "", max: 32 },
      { name: "avatar", label: "Picture", type: "file" },
      { name: "banner", label: "Banner", type: "file" },
      {
        name: "accent_color",
        label: "Profile color",
        type: "color",
        value: hex(full.accent_color ?? 0x5865f2),
      },
      {
        name: "dms_open",
        label: "Allow direct messages",
        type: "checkbox",
        value: full.dms_open !== false,
        hint: "Turn this off to test bots that write to people with closed messages (error 50007).",
      },
    ],
    "Save",
    (v) =>
      control("user", {
        user_id: me.id,
        username: v.username,
        global_name: v.global_name || null,
        dms_open: v.dms_open,
        ...(v.avatar ? { avatar: v.avatar } : {}),
        ...(v.banner ? { banner: v.banner } : {}),
        ...(v.accent_color !== hex(full.accent_color ?? 0x5865f2)
          ? { accent_color: parseInt(v.accent_color.slice(1), 16) }
          : {}),
      }),
  );
}

function Switcher() {
  const s = useStore();
  const [q, setQ] = useState("");
  const list = people().filter((u) =>
    `${u.username} ${u.global_name}`.toLowerCase().includes(q.toLowerCase()),
  );
  const role = (id: string) =>
    s.view!.guilds.flatMap((g) =>
      g.owner_id === id
        ? [`Owner of ${g.name}`]
        : [
            g.roles
              .filter(
                (r) =>
                  r.id !== g.id && g.members.find((m) => m.user.id === id)?.roles.includes(r.id),
              )
              .sort((a, b) => b.position - a.position)[0]?.name,
          ].filter(Boolean),
    )[0];
  return (
    <Dialog label="Switch person">
      <header>
        <h2>Who do you want to be?</h2>
        <CloseButton />
      </header>
      <div className="fields">
        <Input
          autoFocus
          placeholder="Find a person"
          aria-label="Find a person"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && list[0]) {
              set({ modal: null });
              void become(list[0].id);
            }
          }}
        />
        <div className="people">
          {list.slice(0, 100).map((u) => (
            <button
              key={u.id}
              className={u.id === s.me ? "person on" : "person"}
              onClick={() => {
                set({ modal: null });
                void become(u.id);
              }}
            >
              <Avatar user={u} />
              <span>
                <b>{nameOf(u)}</b>
                <small>
                  {u.username}
                  {role(u.id) && ` • ${role(u.id)}`}
                </small>
              </span>
            </button>
          ))}
        </div>
      </div>
      <footer>
        <Button
          onClick={() =>
            ask(
              "New person",
              [{ name: "username", label: "Username", required: true, max: 32 }],
              "Create",
              async (v) => {
                const u = await control("user", { username: v.username });
                if (get().guildId !== "home") {
                  await control("join", { guild_id: get().guildId, user_id: u.id });
                }
                set({ modal: null });
                await become(u.id);
              },
            )
          }
        >
          <UserRound size={16} /> New person
        </Button>
      </footer>
    </Dialog>
  );
}
