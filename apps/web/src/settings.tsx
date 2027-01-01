import { P } from "@sandcord/server/src/permissions.ts";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { as, control, useLoad } from "./api.ts";
import { LinkRule } from "./apps.tsx";
import { ALLOW, Choice, Combo, DENY, INHERIT, options, Toggle, Tri } from "./controls.tsx";
import {
  ArrowDown,
  ArrowUp,
  Badge,
  Ban,
  Bot,
  Check,
  Clipboard,
  Door,
  Grid,
  Key,
  Lock,
  Megaphone2,
  MoreHorizontal,
  Music,
  Plug,
  Plus,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Slash,
  Smile,
  Sparkle,
  Sticker,
  Tag as TagIcon,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  UsersRound,
  Wave,
  X,
} from "./icons.tsx";
import { Private, paint } from "./look.tsx";
import { time } from "./markdown.tsx";
import { memberMenu } from "./members.tsx";
import { Access, Boosts, born, Engagement, Profile, Safety, ServerTag } from "./safety.tsx";
import { ForumTags, Invites, moreTabs, Webhooks } from "./server.tsx";
import {
  type Channel,
  can,
  type Guild,
  guildOf,
  hex,
  isForum,
  type Member,
  nameOf,
  type Overwrite,
  type Role,
  set,
  toast,
  useStore,
} from "./store.ts";
import {
  Avatar,
  ask,
  closeModal,
  confirm,
  Dialog,
  type Field,
  FieldRow,
  openMenu,
  Tag,
} from "./ui.tsx";

const words = (k: string) =>
  k
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (x) => x.toUpperCase())
    .replace("guild", "server");
const GROUPS: [string, (keyof typeof P)[]][] = [
  [
    "Server",
    [
      "VIEW_CHANNEL",
      "MANAGE_CHANNELS",
      "MANAGE_ROLES",
      "CREATE_GUILD_EXPRESSIONS",
      "MANAGE_GUILD_EXPRESSIONS",
      "VIEW_AUDIT_LOG",
      "VIEW_GUILD_INSIGHTS",
      "MANAGE_WEBHOOKS",
      "MANAGE_GUILD",
    ],
  ],
  [
    "Members",
    [
      "CREATE_INSTANT_INVITE",
      "CHANGE_NICKNAME",
      "MANAGE_NICKNAMES",
      "KICK_MEMBERS",
      "BAN_MEMBERS",
      "MODERATE_MEMBERS",
    ],
  ],
  [
    "Text channels",
    [
      "SEND_MESSAGES",
      "SEND_MESSAGES_IN_THREADS",
      "CREATE_PUBLIC_THREADS",
      "CREATE_PRIVATE_THREADS",
      "EMBED_LINKS",
      "ATTACH_FILES",
      "ADD_REACTIONS",
      "USE_EXTERNAL_EMOJIS",
      "USE_EXTERNAL_STICKERS",
      "MENTION_EVERYONE",
      "MANAGE_MESSAGES",
      "PIN_MESSAGES",
      "BYPASS_SLOWMODE",
      "MANAGE_THREADS",
      "READ_MESSAGE_HISTORY",
      "SEND_TTS_MESSAGES",
      "SEND_VOICE_MESSAGES",
      "SEND_POLLS",
    ],
  ],
  [
    "Voice channels",
    [
      "CONNECT",
      "SPEAK",
      "STREAM",
      "USE_SOUNDBOARD",
      "USE_EXTERNAL_SOUNDS",
      "USE_VAD",
      "PRIORITY_SPEAKER",
      "MUTE_MEMBERS",
      "DEAFEN_MEMBERS",
      "MOVE_MEMBERS",
      "SET_VOICE_CHANNEL_STATUS",
      "REQUEST_TO_SPEAK",
    ],
  ],
  [
    "Apps and events",
    [
      "USE_APPLICATION_COMMANDS",
      "USE_EMBEDDED_ACTIVITIES",
      "USE_EXTERNAL_APPS",
      "CREATE_EVENTS",
      "MANAGE_EVENTS",
    ],
  ],
  ["Advanced", ["ADMINISTRATOR"]],
];
const CHANNEL_GROUPS = GROUPS.map(([g, keys]): [string, (keyof typeof P)[]] => [
  g,
  g === "Server"
    ? ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_WEBHOOKS"]
    : g === "Members"
      ? ["CREATE_INSTANT_INVITE"]
      : g === "Advanced"
        ? []
        : keys,
]);

const ICONS: Record<string, [string, typeof Users]> = {
  Overview: ["", Settings],
  "Server Profile": ["", UserRound],
  "Server Tag": ["", TagIcon],
  Engagement: ["", Megaphone2],
  "Boost Perks": ["", Sparkle],
  Emoji: ["Expression", Smile],
  Stickers: ["Expression", Sticker],
  Soundboard: ["Expression", Music],
  Members: ["People", Users],
  Roles: ["People", Badge],
  Invites: ["People", UserPlus],
  Access: ["People", Key],
  "Requests to Join": ["People", Door],
  Apps: ["Apps", Bot],
  Integrations: ["Apps", Plug],
  Webhooks: ["Apps", Plug],
  "Safety Setup": ["Moderation", ShieldAlert],
  "Audit Log": ["Moderation", Clipboard],
  Bans: ["Moderation", Ban],
  AutoMod: ["Moderation", ShieldCheck],
  Community: ["Community", UsersRound],
  Onboarding: ["Community", Wave],
  "Server Template": ["Community", Grid],
  Permissions: ["", Lock],
  Tags: ["", TagIcon],
};
const GROUP_ORDER = ["", "Expression", "People", "Apps", "Moderation", "Community"];
function Full({
  title,
  tabs,
  end,
  start,
}: {
  start?: string;
  title: string;
  tabs: [string, () => ReactNode][] /** The last item, for example "delete". */;
  end?: [string, () => void];
}) {
  // A tab can go away while it is open, for example when the person loses a role.
  const [name, setName] = useState(start ?? tabs[0]![0]);
  const tab = tabs.find(([n]) => n === name) ?? tabs[0]!;
  const small = tabs.length < 8;
  return (
    <Dialog className="full" label={title}>
      <nav>
        <div>
          {GROUP_ORDER.map((group) => {
            const list = tabs.filter(([n]) => (small ? "" : (ICONS[n]?.[0] ?? "")) === group);
            return (
              list.length > 0 && (
                <section key={group}>
                  <h2>{group || title}</h2>
                  {list.map(([n]) => {
                    const Icon = ICONS[n]?.[1] ?? Settings;
                    return (
                      <button
                        key={n}
                        className={n === tab[0] ? "on" : ""}
                        aria-current={n === tab[0]}
                        onClick={() => setName(n)}
                      >
                        <Icon size={18} />
                        {n}
                      </button>
                    );
                  })}
                </section>
              )
            );
          })}
          {end && (
            <section>
              <button className="danger" onClick={end[1]}>
                <Trash2 size={18} />
                {end[0]}
              </button>
            </section>
          )}
        </div>
      </nav>
      <section key={tab[0]}>
        <div>
          <h1>{tab[0]}</h1>
          {tab[1]()}
        </div>
        <button className="close" onClick={closeModal} aria-label="Close">
          <i>
            <X size={16} />
          </i>
          <small>ESC</small>
        </button>
      </section>
    </Dialog>
  );
}

/** A form that shows a "save" bar only when something is different. */
export function Form({
  fields,
  save,
}: {
  fields: Field[];
  save: (changed: Record<string, any>) => Promise<unknown>;
}) {
  const start = Object.fromEntries(fields.map((f) => [f.name, f.value ?? ""]));
  const [v, setV] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const changed = Object.keys(v).filter((k) => v[k] !== start[k]);
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await save(Object.fromEntries(changed.map((k) => [k, v[k]]))).then(
          () => setV({}),
          () => {},
        );
        setBusy(false);
      }}
    >
      {fields.map((f) => (
        <FieldRow
          key={f.name}
          field={f}
          value={v[f.name] ?? start[f.name]}
          onChange={(x) => setV({ ...v, [f.name]: x })}
        />
      ))}
      {changed.length > 0 && (
        <div className="save">
          <span>You have changes that are not saved.</span>
          <button type="button" className="plain" onClick={() => setV({})}>
            Reset
          </button>
          <Button variant="success" disabled={busy}>
            Save changes
          </Button>
        </div>
      )}
    </form>
  );
}
const Dot = ({ r }: { r: Role }) => (
  <i className="dot" style={{ background: r.color ? hex(r.color) : "#99aab5" }} />
);
const orNull = (v: Record<string, any>, ...keys: string[]) =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, keys.includes(k) ? x || null : x]));

export function GuildSettings({ id, start }: { id: string; start?: string }) {
  const s = useStore();
  const g = s.view?.guilds.find((x) => x.id === id);
  if (!g) {
    return null;
  }
  const may = (p: bigint) => can(g.permissions, p);
  const tabs: [string, () => ReactNode][] = [];
  if (may(P.MANAGE_GUILD)) {
    tabs.push(
      ...(
        [
          ["Server Profile", Profile],
          ["Server Tag", ServerTag],
          ["Engagement", Engagement],
          ["Boost Perks", Boosts],
          ["Access", Access],
          ["Safety Setup", Safety],
        ] as const
      ).map(([name, Page]): [string, () => ReactNode] => [name, () => <Page g={g} />]),
    );
  }
  if (may(P.MANAGE_ROLES)) {
    tabs.push(["Roles", () => <Roles g={g} />]);
  }
  tabs.push(["Members", () => <Members g={g} />]);
  if (may(P.MANAGE_GUILD) && may(P.MANAGE_ROLES)) {
    tabs.push(["Apps", () => <Apps g={g} />]);
  }
  tabs.push(...moreTabs(g, may));
  if (may(P.BAN_MEMBERS)) {
    tabs.push(["Bans", () => <Bans g={g} />]);
  }
  if (may(P.VIEW_AUDIT_LOG)) {
    tabs.push(["Audit Log", () => <Audit g={g} />]);
  }
  const order = Object.keys(ICONS);
  tabs.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  return (
    <Full
      start={start}
      title={g.name}
      tabs={tabs}
      end={
        g.owner_id === s.me || s.power
          ? [
              "Delete Server",
              () =>
                confirm(
                  `Delete ${g.name}`,
                  "This deletes the server and all its messages. You cannot undo it.",
                  "Delete server",
                  async () => {
                    await control("guild/delete", {
                      guild_id: id,
                      ...(s.power ? {} : { user_id: s.me }),
                    });
                    set({ modal: null });
                  },
                ),
            ]
          : undefined
      }
    />
  );
}

function Roles({ g }: { g: Guild }) {
  const roles = [...g.roles].sort((a, b) => b.position - a.position);
  const [id, setId] = useState(roles[0]!.id);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("display");
  const r = roles.find((x) => x.id === id) ?? roles[0]!;
  const everyone = r.id === g.id;
  const has = g.members.filter((m) => m.roles.includes(r.id));
  const move = (by: number) =>
    as("PATCH", `/guilds/${g.id}/roles`, [{ id: r.id, position: r.position + by }]);
  const give = (user: string, on: boolean) =>
    as(on ? "PUT" : "DELETE", `/guilds/${g.id}/members/${user}/roles/${r.id}`).catch(() => {});
  return (
    <div className="split">
      <div className="side">
        <Button
          onClick={async () => {
            setId((await as("POST", `/guilds/${g.id}/roles`, { name: "new role" })).id);
            setTab("display");
          }}
        >
          <Plus size={16} /> Create Role
        </Button>
        <Input
          className="mb-2"
          placeholder="Search Roles"
          aria-label="Search roles"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {roles
          .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
          .map((x) => (
            <button key={x.id} className={x.id === r.id ? "on" : ""} onClick={() => setId(x.id)}>
              <Dot r={x} />
              {x.name}
              <small>
                {x.id === g.id ? "" : g.members.filter((m) => m.roles.includes(x.id)).length}
              </small>
            </button>
          ))}
      </div>
      <Tabs key={r.id} value={everyone ? "permissions" : tab} onValueChange={setTab}>
        {!everyone && (
          <TabsList className="mb-4">
            <TabsTrigger value="display">Display</TabsTrigger>
            <TabsTrigger value="permissions">Permissions</TabsTrigger>
            <TabsTrigger value="members">Members ({has.length})</TabsTrigger>
          </TabsList>
        )}
        <TabsContent value="display">
          <div className="row">
            <Button variant="secondary" onClick={() => move(1)}>
              <ArrowUp size={16} /> Higher
            </Button>
            <Button variant="secondary" onClick={() => move(-1)} disabled={r.position <= 1}>
              <ArrowDown size={16} /> Lower
            </Button>
            {!r.managed && (
              <Button
                variant="destructive"
                onClick={() => as("DELETE", `/guilds/${g.id}/roles/${r.id}`)}
              >
                <Trash2 size={16} /> Delete
              </Button>
            )}
          </div>
          <Form
            fields={[
              { name: "name", label: "Role name", value: r.name, required: true, max: 100 },
              {
                name: "color",
                label: "Color",
                type: "color",
                value: r.color ? hex(r.color) : "#99aab5",
              },
              ...(g.features.includes("ENHANCED_ROLE_COLORS")
                ? [
                    {
                      name: "second",
                      label: "Second color",
                      type: "color" as const,
                      value:
                        r.colors?.secondary_color != null
                          ? hex(r.colors.secondary_color)
                          : "#99aab5",
                      hint: "The name goes from the first color to this one.",
                    },
                    ...(r.colors?.secondary_color != null
                      ? [
                          {
                            name: "plain",
                            label: "Use one color only",
                            type: "checkbox" as const,
                            value: false,
                          },
                        ]
                      : []),
                  ]
                : []),
              ...(g.features.includes("ROLE_ICONS")
                ? [
                    { name: "icon", label: "Role icon", type: "file" as const },
                    {
                      name: "unicode_emoji",
                      label: "Or an emoji",
                      value: r.unicode_emoji ?? "",
                      max: 32,
                      hint: "It shows after the name. Leave it empty for none.",
                    },
                  ]
                : []),
              {
                name: "hoist",
                label: "Show members of this role in their own group",
                type: "checkbox",
                value: r.hoist,
              },
              {
                name: "mentionable",
                label: "Anyone can mention this role",
                type: "checkbox",
                value: r.mentionable,
              },
            ]}
            save={({ color, second, plain, unicode_emoji, ...v }) => {
              const rgb = (x: string) => parseInt(x.slice(1), 16);
              return as("PATCH", `/guilds/${g.id}/roles/${r.id}`, {
                ...v,
                ...(unicode_emoji !== undefined ? { unicode_emoji: unicode_emoji || null } : {}),
                ...(second || plain
                  ? {
                      colors: {
                        primary_color: color ? rgb(color) : r.color,
                        secondary_color: plain ? null : rgb(second),
                      },
                    }
                  : color
                    ? { color: rgb(color) }
                    : {}),
              });
            }}
          />
          {!g.features.includes("ROLE_ICONS") && (
            <p>
              Role icons need boost level 2, and a second color needs 3 boosts. Give boosts in Boost
              Perks.
            </p>
          )}
          {!r.managed && <LinkRule g={g} role={r} />}
        </TabsContent>
        <TabsContent value="permissions">
          {everyone && <p>These are the default permissions. All members have them.</p>}
          <Switches r={r} g={g} />
        </TabsContent>
        <TabsContent value="members">
          {r.managed ? (
            <p>Discord controls this role. You cannot give it or take it.</p>
          ) : (
            <Combo
              label="Add a member"
              placeholder="Add a member…"
              value={[]}
              onChange={(v) => give(v[0]!, true)}
              list={g.members
                .filter((m) => !m.roles.includes(r.id))
                .map((m) => ({
                  value: m.user.id,
                  label: nameOf(m.user, g),
                  icon: <Avatar user={m.user} size={20} />,
                }))}
            />
          )}
          <div className="people">
            {has.slice(0, 200).map((m) => (
              <div key={m.user.id} className="person">
                <Avatar user={m.user} />
                <span>
                  <b>{nameOf(m.user, g)}</b>
                  <small>{m.user.username}</small>
                </span>
                {!r.managed && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Take the role from ${m.user.username}`}
                    onClick={() => give(m.user.id, false)}
                  >
                    <X />
                  </Button>
                )}
              </div>
            ))}
          </div>
          {!has.length && <p>Nobody has this role.</p>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
function Switches({ r, g }: { r: Role; g: Guild }) {
  const [bits, setBits] = useState(BigInt(r.permissions));
  const changed = bits !== BigInt(r.permissions);
  return (
    <>
      {GROUPS.map(([name, keys]) => (
        <fieldset key={name}>
          <legend>{name}</legend>
          {keys.map((k) => (
            <Toggle key={k} on={!!(bits & P[k])} onChange={() => setBits(bits ^ P[k])}>
              {words(k)}
            </Toggle>
          ))}
        </fieldset>
      ))}
      {changed && (
        <div className="save">
          <span>You have changes that are not saved.</span>
          <button className="plain" onClick={() => setBits(BigInt(r.permissions))}>
            Reset
          </button>
          <Button
            variant="success"
            onClick={() =>
              as("PATCH", `/guilds/${g.id}/roles/${r.id}`, { permissions: String(bits) }).catch(
                () => {},
              )
            }
          >
            Save changes
          </Button>
        </div>
      )}
    </>
  );
}

const SORTS: Record<string, [string, (a: Member, b: Member) => number]> = {
  new: ["Newest members first", (a, b) => Date.parse(b.joined_at) - Date.parse(a.joined_at)],
  old: ["Oldest members first", (a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at)],
  name: ["By name", (a, b) => a.user.username.localeCompare(b.user.username)],
};
const day = (ms: number) => time(ms, "D");
function Members({ g }: { g: Guild }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("new");
  const [role, setRole] = useState("");
  const list = g.members
    .filter(
      (m) =>
        `${m.nick} ${m.user.username} ${m.user.id}`.toLowerCase().includes(q.toLowerCase()) &&
        (!role || m.roles.includes(role)),
    )
    .sort(SORTS[sort]![1]);
  const prune = () =>
    ask(
      "Prune Members",
      [
        {
          name: "days",
          label: "Did not write for",
          type: "select",
          value: "7",
          options: [
            ["1", "1 day"],
            ["7", "7 days"],
            ["30", "30 days"],
          ],
        },
        {
          name: "roles",
          label: "Also people with only these roles",
          type: "multi",
          options: g.roles.filter((r) => r.id !== g.id && !r.managed).map((r) => [r.id, r.name]),
        },
      ],
      "Count them",
      async (v) => {
        const { pruned } = await as(
          "GET",
          `/guilds/${g.id}/prune?days=${v.days}&include_roles=${(v.roles || []).join(",")}`,
        );
        if (!pruned) {
          return toast("There is nobody to remove.");
        }
        confirm(
          `Remove ${pruned} ${pruned === 1 ? "member" : "members"}`,
          "They can join again with an invite.",
          "Prune",
          () =>
            as("POST", `/guilds/${g.id}/prune`, {
              days: Number(v.days),
              include_roles: v.roles || [],
            }),
        );
      },
      false,
      "This kicks people who did nothing for some time and have no role.",
    );
  return (
    <>
      <div className="row">
        <Input
          placeholder="Search by name or ID"
          aria-label="Find a member"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Choice
          className="w-52"
          label="Role"
          value={role}
          onChange={setRole}
          list={options([
            ["", "All roles"],
            ...g.roles.filter((r) => r.id !== g.id).map((r): [string, string] => [r.id, r.name]),
          ])}
        />
        <Choice
          className="w-52"
          label="Sort"
          value={sort}
          onChange={setSort}
          list={options(Object.entries(SORTS).map(([k, [label]]) => [k, label]))}
        />
        {can(g.permissions, P.KICK_MEMBERS) && can(g.permissions, P.MANAGE_GUILD) && (
          <Button variant="secondary" onClick={prune}>
            Prune
          </Button>
        )}
      </div>
      <table className="member-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Member Since</th>
            <th>Joined Discord</th>
            <th>Roles</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.slice(0, 200).map((m) => (
            <tr key={m.user.id} onContextMenu={(e) => openMenu(e, memberMenu(m.user, g))}>
              <td>
                <div className="who">
                  <Avatar user={m.user} status={m.status} />
                  <span>
                    <b style={paint(m.user.id, g)}>{nameOf(m.user, g)}</b>
                    <Tag user={m.user} />
                    <small>
                      {m.user.username}
                      {m.pending && " • has not agreed to the rules"}
                    </small>
                  </span>
                </div>
              </td>
              <td>{day(Date.parse(m.joined_at))}</td>
              <td>{day(born(m.user.id))}</td>
              <td>{m.roles.map((r) => g.roles.find((x) => x.id === r)?.name).join(", ") || "—"}</td>
              <td>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`More for ${m.user.username}`}
                  onClick={(e) => openMenu(e, memberMenu(m.user, g))}
                >
                  <MoreHorizontal />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Showing {Math.min(list.length, 200)} of {g.members.length} members.
      </p>
    </>
  );
}
function Bans({ g }: { g: Guild }) {
  const [list, again] = useLoad<any[]>(`/guilds/${g.id}/bans?limit=1000`, /^GUILD_BAN/, []);
  const [q, setQ] = useState("");
  const found = list?.filter((b) =>
    `${b.user.username} ${b.user.id}`.toLowerCase().includes(q.toLowerCase()),
  );
  if (!found) {
    return <p>Loading…</p>;
  }
  return (
    <>
      <div className="row">
        <Input
          placeholder="Search bans by name or ID"
          aria-label="Search bans"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button
          variant="destructive"
          onClick={() =>
            ask(
              "Ban a person",
              [
                {
                  name: "user",
                  label: "User ID",
                  required: true,
                  max: 20,
                  hint: "This person does not have to be in the server.",
                },
                { name: "reason", label: "Reason", max: 512 },
              ],
              "Ban",
              (v) =>
                as(
                  "PUT",
                  `/guilds/${g.id}/bans/${encodeURIComponent(v.user.trim())}`,
                  {},
                  { reason: v.reason },
                ).then(again),
              true,
            )
          }
        >
          Ban by ID
        </Button>
      </div>
      <div className="people">
        {found.map((b) => (
          <div key={b.user.id} className="person">
            <Avatar user={b.user} />
            <span>
              <b>{b.user.username}</b>
              <small>{b.reason ?? "No reason"}</small>
            </span>
            <Button
              variant="secondary"
              onClick={() =>
                as("DELETE", `/guilds/${g.id}/bans/${b.user.id}`).then(again, () => {})
              }
            >
              Revoke Ban
            </Button>
          </div>
        ))}
      </div>
      {!found.length && <p>{list!.length ? "No ban fits this search." : "Nobody is banned."}</p>}
    </>
  );
}

/** Who can use which command of each bot. */
function Apps({ g }: { g: Guild }) {
  const s = useStore();
  const bots = s.server!.bots.filter((b) => g.members.some((m) => m.user.id === b.id));
  const [pick, setPick] = useState("");
  const [rules, setRules] = useState<{ id: string; type: number; permission: boolean }[] | null>(
    null,
  );
  const [app, id] = (pick || (bots[0] ? `${bots[0].id}:${bots[0].id}` : ":")).split(":") as [
    string,
    string,
  ];
  const path = `/applications/${app}/guilds/${g.id}/commands/${id}/permissions`;
  const all = (BigInt(g.id) - 1n).toString();
  useEffect(() => {
    setRules(null);
    if (app) {
      as("GET", path, undefined, { quiet: true }).then(
        (r) => setRules(r.permissions),
        () => setRules([]),
      );
    }
  }, [path]);
  if (!bots.length) {
    return <p>No bot is in this server.</p>;
  }
  const save = (next: NonNullable<typeof rules>) =>
    as("PUT", path, { permissions: next }).then(
      () => setRules(next),
      () => {},
    );
  const name = (r: { id: string; type: number }) =>
    r.type === 1
      ? `@${r.id === g.id ? "everyone" : (g.roles.find((x) => x.id === r.id)?.name ?? r.id)}`
      : r.type === 2
        ? (g.members.find((m) => m.user.id === r.id)?.user.username ?? r.id)
        : r.id === all
          ? "All channels"
          : `#${g.channels.find((c) => c.id === r.id)?.name ?? r.id}`;
  const free = (type: number, x: string) => !rules?.some((r) => r.type === type && r.id === x);
  return (
    <div className="split">
      <div className="side">
        {bots.map((b) => (
          <Fragment key={b.id}>
            <button className={id === b.id ? "on" : ""} onClick={() => setPick(`${b.id}:${b.id}`)}>
              <b>{s.server!.users.find((u) => u.id === b.id)?.username}</b>
              <small>all</small>
            </button>
            {b.commands
              .filter((c) => !c.guild_id || c.guild_id === g.id)
              .map((c) => (
                <button
                  key={c.id}
                  className={id === c.id ? "on" : ""}
                  onClick={() => setPick(`${b.id}:${c.id}`)}
                >
                  {c.type === 1 ? "/" : ""}
                  {c.name}
                </button>
              ))}
          </Fragment>
        ))}
      </div>
      <div>
        <p>
          {app === id
            ? "These rules are for all commands of this bot."
            : "These rules are for this command only. They replace the rules for all commands."}{" "}
          Administrators can always use all commands.
        </p>
        <Combo
          label="Add a role, a member or a channel"
          placeholder="Add a rule for…"
          value={[]}
          onChange={(v) => {
            const [type, x] = v[0]!.split(":");
            void save([...rules!, { id: x!, type: Number(type), permission: false }]);
          }}
          list={[
            ...g.roles
              .filter((r) => free(1, r.id))
              .map((r) => ({
                value: `1:${r.id}`,
                label: r.name,
                icon: <Dot r={r} />,
                group: "Roles",
              })),
            ...g.members
              .filter((m) => !m.user.bot && free(2, m.user.id))
              .map((m) => ({
                value: `2:${m.user.id}`,
                label: m.user.username,
                icon: <Avatar user={m.user} size={20} />,
                group: "Members",
              })),
            ...(free(3, all)
              ? [{ value: `3:${all}`, label: "All channels", group: "Channels" }]
              : []),
            ...g.channels
              .filter((c) => c.type !== 4 && free(3, c.id))
              .map((c) => ({ value: `3:${c.id}`, label: `#${c.name}`, group: "Channels" })),
          ]}
        />
        {rules?.map((r) => (
          <div key={`${r.type}${r.id}`} className="tri">
            <span>{name(r)}</span>
            <span className="flex items-center gap-2">
              <Tri
                label={name(r)}
                value={r.permission ? "1" : "0"}
                onChange={(v) =>
                  save(rules.map((x) => (x === r ? { ...r, permission: v === "1" } : x)))
                }
                items={[
                  ["0", "Deny", <X />, DENY],
                  ["1", "Allow", <Check />, ALLOW],
                ]}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Remove the rule"
                onClick={() => save(rules.filter((x) => x !== r))}
              >
                <Trash2 />
              </Button>
            </span>
          </div>
        ))}
        {rules && !rules.length && <p>No rules. The bot decides who can use its commands.</p>}
      </div>
    </div>
  );
}

const ACTIONS: Record<number, string> = {
  1: "changed the server",
  10: "created a channel",
  11: "changed a channel",
  12: "deleted a channel",
  13: "added channel permissions for",
  14: "changed channel permissions for",
  15: "removed channel permissions for",
  20: "kicked",
  21: "removed inactive members",
  22: "banned",
  23: "removed the ban of",
  24: "changed",
  25: "changed the roles of",
  26: "moved a member in voice",
  27: "disconnected a member from voice",
  28: "added the bot",
  30: "created the role",
  31: "changed the role",
  32: "deleted the role",
  72: "deleted a message of",
  73: "deleted many messages",
  74: "pinned a message of",
  75: "unpinned a message of",
  40: "created an invite",
  41: "changed an invite",
  42: "deleted an invite",
  50: "created the webhook",
  51: "changed the webhook",
  52: "deleted the webhook",
  60: "added the emoji",
  61: "changed the emoji",
  62: "deleted the emoji",
  80: "added an integration",
  81: "changed an integration",
  82: "removed an integration",
  83: "started the stage",
  84: "changed the stage",
  85: "ended the stage",
  130: "added the sound",
  131: "changed the sound",
  132: "deleted the sound",
  90: "added the sticker",
  91: "changed the sticker",
  92: "deleted the sticker",
  100: "created the event",
  101: "changed the event",
  102: "deleted the event",
  110: "created the thread",
  111: "changed the thread",
  112: "deleted the thread",
  140: "created the AutoMod rule",
  141: "changed the AutoMod rule",
  142: "deleted the AutoMod rule",
  143: "had a message blocked by AutoMod",
  144: "had a message flagged by AutoMod",
  145: "got a timeout from AutoMod",
  146: "was stopped by AutoMod",
  166: "set up onboarding",
  167: "changed onboarding",
  121: "changed who can use commands",
};
function Audit({ g }: { g: Guild }) {
  const [who, setWho] = useState("");
  const [action, setAction] = useState("");
  const [log] = useLoad<any>(
    `/guilds/${g.id}/audit-logs?limit=100${who && `&user_id=${who}`}${action && `&action_type=${action}`}`,
    /^GUILD_AUDIT_LOG_ENTRY_CREATE$/,
  );
  const name = (id: string) =>
    log.users.find((u: any) => u.id === id)?.username ??
    g.roles.find((r) => r.id === id)?.name ??
    g.channels.find((c) => c.id === id)?.name ??
    "";
  const filters = (
    <div className="mb-4 grid grid-cols-2 gap-3">
      <Choice
        label="Filter by user"
        value={who}
        onChange={setWho}
        list={options([
          ["", "All Users"],
          ...g.members.map((m): [string, string] => [m.user.id, m.user.username]),
        ])}
      />
      <Choice
        label="Filter by action"
        value={action}
        onChange={setAction}
        list={options([
          ["", "All Actions"],
          ...Object.entries(ACTIONS).map(([k, label]): [string, string] => [
            k,
            label.replace(/^./, (x) => x.toUpperCase()),
          ]),
        ])}
      />
    </div>
  );
  if (!log) {
    return filters;
  }
  return (
    <>
      {filters}
      {log.audit_log_entries.length ? (
        <div className="audit">
          {log.audit_log_entries.map((e: any) => (
            <details key={e.id}>
              <summary>
                <b>{name(e.user_id)}</b> {ACTIONS[e.action_type] ?? `did action ${e.action_type}`}{" "}
                <b>
                  {e.action_type === 1
                    ? ""
                    : name(e.target_id) ||
                      e.changes?.find((c: any) => c.key === "name")?.new_value ||
                      e.changes?.find((c: any) => c.key === "name")?.old_value}
                </b>
                <time>
                  {time(
                    Date.parse(new Date(Number(BigInt(e.id) >> 22n) + 1420070400000).toISOString()),
                    "R",
                  )}
                </time>
              </summary>
              {e.reason && <p>Reason: {e.reason}</p>}
              {e.changes?.map((c: any, i: number) => (
                <p key={i}>
                  {c.key}: {JSON.stringify(c.old_value ?? null)} →{" "}
                  {JSON.stringify(c.new_value ?? null)}
                </p>
              ))}
              {e.options && <p>{JSON.stringify(e.options)}</p>}
            </details>
          ))}
        </div>
      ) : (
        <p>{who || action ? "Nothing fits these filters." : "Nothing happened yet."}</p>
      )}
    </>
  );
}

const SLOW: [number, string][] = [
  [0, "Off"],
  [5, "5s"],
  [10, "10s"],
  [15, "15s"],
  [30, "30s"],
  [60, "1m"],
  [120, "2m"],
  [300, "5m"],
  [600, "10m"],
  [900, "15m"],
  [1800, "30m"],
  [3600, "1h"],
  [7200, "2h"],
  [21600, "6h"],
];
/** A bot can set any number of seconds, so the list also shows a value that Discord's own list does not have. */
const slowOptions = (now: number): [string, string][] =>
  [...SLOW, ...(SLOW.some(([n]) => n === now) ? [] : [[now, `${now}s`] as [number, string]])]
    .sort((a, b) => a[0] - b[0])
    .map(([n, label]) => [String(n), label]);

const SPOILER = 1 << 21;
const SEEN: [string, string][] = [
  ["all", "Default: always visible"],
  ["spoiler", "Spoiler Channel: people choose to see it"],
  ["adult", "Age-Restricted Channel"],
];
const seen = (c: Channel) => (c.nsfw ? "adult" : (c.flags ?? 0) & SPOILER ? "spoiler" : "all");
export function ChannelSettings({ id }: { id: string }) {
  const s = useStore();
  const g = guildOf(s);
  const c = g?.channels.find((x) => x.id === id);
  const [regions] = useLoad<any[]>(c?.type === 2 || c?.type === 13 ? "/voice/regions" : null);
  if (!g || !c) {
    return null;
  }
  const forum = isForum(c);
  const text = c.type === 0 || c.type === 5 || forum;
  const tabs: [string, () => ReactNode][] = [
    [
      "Overview",
      () => (
        <>
          <Form
            fields={[
              { name: "name", label: "Name", value: c.name, required: true, max: 100 },
              ...(text
                ? [
                    {
                      name: "topic",
                      label: forum ? "Guidelines for posts" : "Topic",
                      type: "textarea" as const,
                      value: c.topic ?? "",
                      max: forum ? 4096 : 1024,
                    },
                    {
                      name: "rate_limit_per_user",
                      label: "Slow mode",
                      type: "select" as const,
                      value: String(c.rate_limit_per_user ?? 0),
                      options: slowOptions(c.rate_limit_per_user ?? 0),
                    },
                    {
                      name: "see",
                      label: "Content visibility",
                      type: "select" as const,
                      value: seen(c),
                      options: SEEN,
                    },
                  ]
                : []),
              ...(text
                ? [
                    {
                      name: "default_auto_archive_duration",
                      label: "Close threads after no messages for",
                      type: "select" as const,
                      value: String(c.default_auto_archive_duration ?? 4320),
                      options: [
                        ["60", "1 hour"],
                        ["1440", "24 hours"],
                        ["4320", "3 days"],
                        ["10080", "1 week"],
                      ] as [string, string][],
                    },
                  ]
                : []),
              ...(c.type === 0 || c.type === 5
                ? [
                    {
                      name: "type",
                      label: "Type",
                      type: "select" as const,
                      value: String(c.type),
                      options: [
                        ["0", "Text"],
                        ["5", "Announcement"],
                      ] as [string, string][],
                    },
                  ]
                : []),
              ...(c.type === 2
                ? [
                    {
                      name: "see",
                      label: "Content visibility",
                      type: "select" as const,
                      value: seen(c),
                      options: SEEN,
                    },
                    {
                      name: "rate_limit_per_user",
                      label: "Slow mode",
                      type: "select" as const,
                      value: String(c.rate_limit_per_user ?? 0),
                      options: slowOptions(c.rate_limit_per_user ?? 0),
                    },
                    {
                      name: "user_limit",
                      label: "User limit",
                      type: "number" as const,
                      value: c.user_limit ?? 0,
                      min: 0,
                      max: 99,
                      hint: "0 means no limit.",
                    },
                  ]
                : []),
              ...(c.type === 2 || c.type === 13
                ? [
                    {
                      name: "bitrate",
                      label: "Bitrate",
                      type: "select" as const,
                      value: String(c.bitrate ?? 64000),
                      options: [
                        ...new Set([
                          8000,
                          16000,
                          32000,
                          64000,
                          96000,
                          ...(g.premium_tier > 0 ? [128000] : []),
                          ...(g.premium_tier > 1 ? [256000] : []),
                          ...(g.premium_tier > 2 ? [384000] : []),
                          c.bitrate ?? 64000,
                        ]),
                      ]
                        .sort((a, b) => a - b)
                        .map((n): [string, string] => [String(n), `${n / 1000} kbps`]),
                    },
                    {
                      name: "video_quality_mode",
                      label: "Video quality",
                      type: "select" as const,
                      value: String(c.video_quality_mode ?? 1),
                      options: [
                        ["1", "Auto"],
                        ["2", "720p"],
                      ] as [string, string][],
                    },
                    {
                      name: "rtc_region",
                      label: "Region override",
                      type: "select" as const,
                      value: c.rtc_region ?? "",
                      options: [
                        ["", "Automatic"],
                        ...(regions ?? []).map((x): [string, string] => [x.id, x.name]),
                      ] as [string, string][],
                    },
                  ]
                : []),
              ...(c.type !== 4
                ? [
                    {
                      name: "parent_id",
                      label: "Category",
                      type: "select" as const,
                      value: c.parent_id ?? "",
                      options: [
                        ["", "None"],
                        ...g.channels
                          .filter((x) => x.type === 4)
                          .map((x): [string, string] => [x.id, x.name]),
                      ] as [string, string][],
                    },
                  ]
                : []),
            ]}
            save={({ see, ...v }) =>
              as(
                "PATCH",
                `/channels/${id}`,
                Object.fromEntries(
                  Object.entries({
                    ...orNull(v, "topic", "parent_id", "rtc_region"),
                    ...(see !== undefined
                      ? {
                          nsfw: see === "adult",
                          flags: ((c.flags ?? 0) & ~SPOILER) | (see === "spoiler" ? SPOILER : 0),
                        }
                      : {}),
                  }).map(([k, x]) => [
                    k,
                    [
                      "bitrate",
                      "video_quality_mode",
                      "rate_limit_per_user",
                      "default_auto_archive_duration",
                      "type",
                    ].includes(k)
                      ? Number(x)
                      : x,
                  ]),
                ),
              )
            }
          />
        </>
      ),
    ],
  ];
  if (can(c.permissions, P.MANAGE_ROLES)) {
    tabs.push(["Permissions", () => <Overwrites g={g} id={id} />]);
  }
  if (forum && can(c.permissions, P.MANAGE_CHANNELS)) {
    tabs.splice(1, 0, ["Tags", () => <ForumTags c={c} />]);
  }
  if (c.type !== 4 && can(c.permissions, P.MANAGE_CHANNELS)) {
    tabs.push(["Invites", () => <Invites g={g} channel={c} />]);
  }
  if (c.type !== 4 && can(c.permissions, P.MANAGE_WEBHOOKS)) {
    tabs.push(["Webhooks", () => <Webhooks g={g} channel={c} />]);
  }
  return (
    <Full
      title={`${text ? "#" : ""}${c.name}`}
      tabs={tabs}
      end={[
        "Delete channel",
        () =>
          confirm(`Delete ${c.name}`, "You cannot undo this.", "Delete", async () => {
            await as("DELETE", `/channels/${id}`);
            set({ modal: null });
          }),
      ]}
    />
  );
}

function Overwrites({ g, id }: { g: Guild; id: string }) {
  const c = g.channels.find((x) => x.id === id)!;
  const list: Overwrite[] = c.permission_overwrites.some((o) => o.id === g.id)
    ? c.permission_overwrites
    : [{ id: g.id, type: 0, allow: "0", deny: "0" }, ...c.permission_overwrites];
  const [who, setWho] = useState(g.id);
  const o = list.find((x) => x.id === who) ?? list[0]!;
  const path = `/channels/${id}/permissions/${o.id}`;
  const name = (x: Overwrite) =>
    (x.type === 0
      ? g.roles.find((r) => r.id === x.id)?.name
      : g.members.find((m) => m.user.id === x.id)?.user.username) ?? x.id;
  const put = (bit: bigint, to: number) => {
    const allow = BigInt(o.allow) & ~bit;
    const deny = BigInt(o.deny) & ~bit;
    return as("PUT", path, {
      type: o.type,
      allow: String(to > 0 ? allow | bit : allow),
      deny: String(to < 0 ? deny | bit : deny),
    }).catch(() => {});
  };
  return (
    <>
      <Private g={g} c={c} />
      <div className="split">
        <div className="side">
          <Combo
            className="mb-2"
            label="Add a role or a member"
            placeholder="Add role or member…"
            value={[]}
            onChange={async (v) => {
              const [type, x] = v[0]!.split(":");
              await as("PUT", `/channels/${id}/permissions/${x}`, {
                type: Number(type),
                allow: "0",
                deny: "0",
              });
              setWho(x!);
            }}
            list={[
              ...g.roles
                .filter((r) => !list.some((x) => x.id === r.id))
                .map((r) => ({
                  value: `0:${r.id}`,
                  label: r.name,
                  icon: <Dot r={r} />,
                  group: "Roles",
                })),
              ...g.members
                .filter((m) => !list.some((x) => x.id === m.user.id))
                .map((m) => ({
                  value: `1:${m.user.id}`,
                  label: m.user.username,
                  icon: <Avatar user={m.user} size={20} />,
                  group: "Members",
                })),
            ]}
          />
          {list.map((x) => (
            <button key={x.id} className={x.id === o.id ? "on" : ""} onClick={() => setWho(x.id)}>
              {name(x)}
            </button>
          ))}
        </div>
        <div>
          <div className="row">
            <b>{name(o)}</b>
            <span className="space" />
            {c.permission_overwrites.some((x) => x.id === o.id) && (
              <Button
                variant="destructive"
                onClick={() => as("DELETE", path).then(() => setWho(g.id))}
              >
                Remove
              </Button>
            )}
          </div>
          {CHANNEL_GROUPS.filter(([, k]) => k.length).map(([title, keys]) => (
            <fieldset key={title}>
              <legend>{title}</legend>
              {keys.map((k) => {
                const now = BigInt(o.allow) & P[k] ? 1 : BigInt(o.deny) & P[k] ? -1 : 0;
                return (
                  <div key={k} className="tri">
                    <span>{words(k)}</span>
                    <Tri
                      label={words(k)}
                      value={String(now)}
                      onChange={(v) => put(P[k], Number(v))}
                      items={[
                        ["-1", "Deny", <X />, DENY],
                        ["0", "Inherit", <Slash />, INHERIT],
                        ["1", "Allow", <Check />, ALLOW],
                      ]}
                    />
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>
      </div>
    </>
  );
}
