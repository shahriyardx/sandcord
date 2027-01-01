// Apps: the "log in with Discord" page, the test shop, linked roles, activities and lobbies.

import { P } from "@sandcord/server/src/permissions.ts";
import { PROVIDERS } from "@sandcord/server/src/providers.ts";
import { Copy, Plus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { control, read } from "./api.ts";
import { Choice, Combo, options, Tick } from "./controls.tsx";
import { Grid, UserRound } from "./icons.tsx";
import { copy } from "./members.tsx";
import { Card, DataTable, Nothing, State } from "./shell.tsx";
import {
  type Guild,
  get,
  type Role,
  type Server,
  set,
  toast,
  type User,
  useStore,
} from "./store.ts";
import { Avatar, ask, confirm, Dialog, FieldRow, openModal } from "./ui.tsx";

type Any = Record<string, any>;
export type Bot = Server["bots"][number];
const people = (server: Server) => server.users.filter((u) => !u.bot);
const select = (users: User[]): [string, string][] =>
  users.map((u) => [u.id, u.global_name || u.username]);
const nameFor = (id: string) => {
  const u = get().server?.users.find((x) => x.id === id);
  return u?.global_name || u?.username || id;
};
const words = (k: string) =>
  k
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (x) => x.toUpperCase())
    .replace("guild", "server");
/** Loads sandcord data now, and again after each change. */
function useRead<T>(path: string, empty: T): T {
  const { server } = useStore();
  const [v, setV] = useState<T>(empty);
  useEffect(() => {
    let here = true;
    read(path).then(
      (x) => here && setV(x),
      () => {},
    );
    return () => {
      here = false;
    };
  }, [path, server]);
  return v;
}

// ---- The page where a person lets an app in ----
const SCOPES: Record<string, string> = {
  identify: "See your username and picture",
  email: "See your email address",
  connections: "See your connected accounts",
  guilds: "See which servers you are in",
  "guilds.join": "Add you to servers",
  "guilds.members.read": "See your nickname and roles in servers",
  bot: "Add a bot to a server",
  "applications.commands": "Create commands",
  "webhook.incoming": "Add a webhook to a channel",
  "role_connections.write": "Change what your linked roles know about you",
  openid: "Confirm who you are",
  "applications.commands.update": "Change the commands of the app",
  "applications.commands.permissions.update": "Change who can use the commands",
  "applications.entitlements": "See what you bought",
  "sdk.social_layer": "Send messages and join lobbies for you",
};
/** What was in the address. The server checks each value again. */
export function readLink(search: string): Any {
  const q = new URLSearchParams(search);
  const out: Any = {};
  for (const k of [
    "client_id",
    "response_type",
    "redirect_uri",
    "scope",
    "state",
    "permissions",
    "guild_id",
    "integration_type",
    "code_challenge",
    "code_challenge_method",
    "nonce",
    "prompt",
  ]) {
    if (q.has(k)) {
      out[k] = q.get(k);
    }
  }
  return out;
}
export function Authorize() {
  const { server, me } = useStore();
  const link = readLink(location.search);
  const [info, setInfo] = useState<Any | null>(null);
  const [wrong, setWrong] = useState("");
  const [guild, setGuild] = useState("");
  const [channel, setChannel] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [way, setWay] = useState<string | undefined>(link.integration_type);
  const post = (more: object) =>
    fetch("/sandcord/oauth2/authorize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...link,
        ...(way ? { integration_type: way } : {}),
        user_id: me,
        ...more,
      }),
    }).then(async (r) => {
      const b = await r.json();
      if (!r.ok) {
        throw new Error(
          [b.message, ...Object.values(b.errors ?? {}).map((e: any) => e._errors?.[0]?.message)]
            .filter(Boolean)
            .join(": "),
        );
      }
      return b;
    });
  const finish = (more: object) => {
    setBusy(true);
    post(more).then(
      (r) => {
        if (r.location) {
          location.href = r.location;
        } else {
          setDone(true);
        }
      },
      (e) => {
        setBusy(false);
        setWrong(e.message);
      },
    );
  };
  useEffect(() => {
    if (!me) {
      return;
    }
    let here = true;
    setInfo(null);
    setWrong("");
    post({ check: true }).then(
      (i) => {
        if (!here) {
          return;
        }
        if (link.prompt === "none" && i.authorized) {
          return finish({});
        }
        setInfo(i);
        setGuild(i.guilds.find((g: Any) => g.id === link.guild_id)?.id ?? i.guilds[0]?.id ?? "");
        setChannel("");
      },
      (e) => here && setWrong(e.message),
    );
    return () => {
      here = false;
    };
  }, [me, way]);
  if (!server) {
    return <div className="loading">Loading…</div>;
  }
  const perms = info
    ? Object.entries(P)
        .filter(([, bit]) => BigInt(info.permissions) & bit)
        .map(([k]) => words(k))
    : [];
  const channels = server.guilds
    .filter((g) => info?.guilds.some((x: Any) => x.id === g.id))
    .flatMap((g) =>
      g.channels
        .filter((c) => c.type === 0 || c.type === 5)
        .map((c): [string, string] => [c.id, `${g.name} / #${c.name}`]),
    );
  return (
    <main className="authorize">
      <section>
        <FieldRow
          field={{ name: "who", label: "You are", type: "select", options: select(people(server)) }}
          value={me}
          onChange={(id) => set({ me: id })}
        />
        {wrong ? (
          <>
            <h1>This address does not work</h1>
            <p role="alert">{wrong}</p>
          </>
        ) : done ? (
          <>
            <h1>Done</h1>
            <p>
              {info?.own
                ? `You can use ${info.application.name} in all your servers and chats now.`
                : `${info?.application.name} is now in your server.`}
            </p>
            <Button asChild>
              <a href="/">Open the server</a>
            </Button>
          </>
        ) : info && !way && !link.scope && info.ways.length > 1 ? (
          <>
            <h1>
              <Avatar user={{ ...info.application.bot }} size={48} /> {info.application.name}
            </h1>
            <p>Where do you want to add this app?</p>
            <div className="grid gap-2">
              {(
                [
                  ["1", "Add to My Apps", "Use this app everywhere!", <UserRound size={24} />],
                  ["0", "Add to Server", "Customize your server", <Grid size={24} />],
                ] as const
              )
                .filter(([id]) => info.ways.includes(id))
                .map(([id, name, about, icon]) => (
                  <button
                    key={id}
                    className="flex items-center gap-4 rounded-lg border border-border bg-black/20 p-4 text-left hover:bg-white/5"
                    onClick={() => setWay(id)}
                  >
                    {icon}
                    <span>
                      <b className="block text-white">{name}</b>
                      <small className="text-muted-foreground">{about}</small>
                    </span>
                  </button>
                ))}
            </div>
          </>
        ) : (
          info && (
            <>
              <h1>
                <Avatar user={{ ...info.application.bot }} size={48} /> {info.application.name}
              </h1>
              <p>wants to do this:</p>
              <ul>
                {info.scopes.map((s: string) => (
                  <li key={s}>{SCOPES[s] ?? s}</li>
                ))}
              </ul>
              {info.needs_guild &&
                (info.guilds.length ? (
                  <FieldRow
                    field={{
                      name: "g",
                      label: "Add to server",
                      type: "select",
                      options: info.guilds.map((g: Any) => [
                        g.id,
                        g.added ? `${g.name} (already there)` : g.name,
                      ]),
                    }}
                    value={guild}
                    onChange={setGuild}
                  />
                ) : (
                  <p role="alert">
                    You need the right “Manage server” in a server. Choose another person above.
                  </p>
                ))}
              {info.needs_guild && (
                <p>
                  <small>
                    {perms.length
                      ? `Rights of the bot: ${perms.join(", ")}`
                      : "The bot gets no special rights."}
                  </small>
                </p>
              )}
              {info.needs_channel && (
                <FieldRow
                  field={{
                    name: "c",
                    label: "Channel",
                    type: "select",
                    options: [["", "Choose a channel"], ...channels],
                  }}
                  value={channel}
                  onChange={setChannel}
                />
              )}
              {info.redirect && (
                <p>
                  <small>
                    After this you go to{" "}
                    {new URL(info.redirect).origin === "null"
                      ? info.redirect
                      : new URL(info.redirect).origin}
                  </small>
                </p>
              )}
              <footer>
                <button className="plain" disabled={busy} onClick={() => finish({ deny: true })}>
                  Cancel
                </button>
                <Button
                  disabled={
                    busy || (info.needs_guild && !guild) || (info.needs_channel && !channel)
                  }
                  onClick={() =>
                    finish({ guild_id: guild || undefined, channel_id: channel || undefined })
                  }
                >
                  Authorize
                </Button>
              </footer>
            </>
          )
        )}
      </section>
    </main>
  );
}

// ---- The test shop ----
const KINDS: Record<number, string> = {
  2: "one time",
  3: "can be used up",
  5: "plan for each month",
};
interface Sku {
  id: string;
  name: string;
  type: number;
  guild: boolean;
}
interface Shop {
  skus: Sku[];
  entitlements: Any[];
  subscriptions: Any[];
}
const noShop: Shop = { skus: [], entitlements: [], subscriptions: [] };
const kind = (s: Sku) => `${s.guild ? "server " : ""}${KINDS[s.type]}`;

/** A premium button opens this. */
export async function openBuy(appId: string, skuId: string): Promise<void> {
  const s = ((await read(`shop/${appId}`)) as Shop).skus.find((x) => x.id === skuId);
  const guild = get().guildId;
  if (!s) {
    return toast(
      "This product does not exist. Make it on the developer page, and use its ID in the button.",
      true,
    );
  }
  if (s.guild && guild === "home") {
    return toast("This plan is for a server. Open a server first.", true);
  }
  confirmBuy(s, get().me!, s.guild ? guild : undefined);
}
const confirmBuy = (s: Sku, user_id: string, guild_id?: string) =>
  ask(
    `Buy ${s.name}`,
    [],
    "Buy (no real money)",
    () =>
      control("buy", { user_id, sku_id: s.id, guild_id }).then(() =>
        toast(`You own ${s.name} now.`),
      ),
    false,
    `Type: ${kind(s)}. Buyer: ${nameFor(user_id)}. The bot gets the same events as for a real purchase.`,
  );

export function ShopCard({ bot, server }: { bot: Bot; server: Server }) {
  const shop = useRead<Shop>(`shop/${bot.id}`, noShop);
  const skuName = (id: string) => shop.skus.find((s) => s.id === id)?.name ?? id;
  const act = (id: string, action: string) => () =>
    control("subscription", { subscription_id: id, action }).catch(() => {});
  const add = () =>
    ask(
      "New product",
      [
        { name: "name", label: "Name", required: true, max: 100 },
        {
          name: "type",
          label: "Type",
          type: "select",
          value: "5",
          options: [
            ["5", "Plan for each month, for a person"],
            ["5g", "Plan for each month, for a server"],
            ["2", "One time, stays for ever"],
            ["3", "One time, can be used up"],
          ],
        },
      ],
      "Create",
      (v) =>
        control("sku", {
          app_id: bot.id,
          name: v.name,
          type: parseInt(v.type),
          guild: v.type === "5g",
        }),
    );
  const sell = (s: Sku) =>
    ask(
      `Somebody buys ${s.name}`,
      [
        {
          name: "user_id",
          label: "Who",
          type: "select",
          value: get().me,
          options: select(people(server)),
        },
        ...(s.guild
          ? [
              {
                name: "guild_id",
                label: "For server",
                type: "select" as const,
                value: server.guilds[0]?.id,
                options: server.guilds.map((g): [string, string] => [g.id, g.name]),
              },
            ]
          : []),
      ],
      "Buy",
      (v) => control("buy", { ...v, sku_id: s.id }),
    );
  const state = (e: Any) =>
    e.deleted
      ? "Refunded"
      : e.consumed
        ? "Used"
        : e.ends_at && Date.parse(e.ends_at) <= Date.now()
          ? "Ended"
          : "Active";
  return (
    <>
      <Card
        flush
        title="Products"
        about="For premium bots. No real money. Use the ID of a product in your bot."
        action={
          <Button size="sm" onClick={add}>
            <Plus /> New product
          </Button>
        }
      >
        <DataTable
          rows={shop.skus}
          id={(x) => x.id}
          empty={<Nothing title="No products yet">Make one, and let a person buy it.</Nothing>}
          columns={[
            { name: "Product", cell: (x) => <b className="font-medium">{x.name}</b> },
            { name: "Type", cell: (x) => <Badge variant="secondary">{kind(x)}</Badge> },
            {
              name: "ID",
              cell: (x) => <span className="font-mono text-xs text-muted-foreground">{x.id}</span>,
            },
            {
              name: "",
              className: "text-right",
              cell: (x) => (
                <Button size="sm" variant="secondary" onClick={() => sell(x)}>
                  Buy as…
                </Button>
              ),
            },
          ]}
          menu={(x) => [
            { label: "Buy as…", onClick: () => sell(x) },
            { label: "Copy product ID", onClick: () => copy(x.id) },
            "-",
            {
              label: "Delete",
              danger: true,
              onClick: () =>
                confirm(
                  `Delete ${x.name}`,
                  "All that people bought of it ends too.",
                  "Delete",
                  () => control("sku/delete", { sku_id: x.id }),
                ),
            },
          ]}
        />
      </Card>
      {shop.subscriptions.length > 0 && (
        <Card flush title="Plans" about="Plans that people pay for each month.">
          <DataTable
            rows={shop.subscriptions}
            id={(x) => x.id}
            empty={null}
            columns={[
              { name: "Buyer", cell: (x) => nameFor(x.user_id) },
              { name: "Product", cell: (x) => skuName(x.sku_ids[0]) },
              {
                name: "Status",
                cell: (x) => (
                  <State on={x.status !== 1}>{["Active", "Ended", "Ends soon"][x.status]}</State>
                ),
              },
              {
                name: "Until",
                cell: (x) => (
                  <span className="text-muted-foreground">
                    {x.status === 1
                      ? "–"
                      : new Date(x.current_period_end).toLocaleDateString(undefined, {
                          dateStyle: "medium",
                        })}
                  </span>
                ),
              },
            ]}
            menu={(x) =>
              x.status === 1
                ? [{ label: "Copy plan ID", onClick: () => copy(x.id) }]
                : [
                    ...(x.status === 0
                      ? [
                          { label: "Pay for the next month", onClick: act(x.id, "renew") },
                          { label: "Cancel", onClick: act(x.id, "cancel") },
                        ]
                      : [{ label: "Take the cancel back", onClick: act(x.id, "resume") }]),
                    { label: "Copy plan ID", onClick: () => copy(x.id) },
                    "-",
                    { label: "End now", danger: true, onClick: act(x.id, "end") },
                    { label: "Refund", danger: true, onClick: act(x.id, "refund") },
                  ]
            }
          />
        </Card>
      )}
      {shop.entitlements.length > 0 && (
        <Card flush title="What people own">
          <DataTable
            rows={shop.entitlements}
            id={(e) => e.id}
            empty={null}
            columns={[
              {
                name: "Owner",
                cell: (e) =>
                  e.guild_id
                    ? (server.guilds.find((g) => g.id === e.guild_id)?.name ?? "A deleted server")
                    : nameFor(e.user_id),
              },
              { name: "Product", cell: (e) => skuName(e.sku_id) },
              { name: "Status", cell: (e) => <State on={state(e) === "Active"}>{state(e)}</State> },
              {
                name: "ID",
                cell: (e) => (
                  <span className="font-mono text-xs text-muted-foreground">{e.id}</span>
                ),
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}

// ---- Login with Discord ----
export const loginAddress = (
  origin: string,
  id: string,
  scopes: string[],
  redirect: string,
  permissions = "8",
) => {
  const q = new URLSearchParams({ client_id: id });
  const more = scopes.some((s) => s !== "bot" && s !== "applications.commands");
  if (more) {
    q.set("response_type", "code");
    q.set("redirect_uri", redirect);
  }
  q.set("scope", scopes.join(" "));
  if (scopes.includes("bot")) {
    q.set("permissions", permissions);
  }
  return `${origin}/oauth2/authorize?${q}`;
};

// ---- Linked roles ----
const RULE = [
  "",
  "at most",
  "at least",
  "exactly",
  "not",
  "at least this many days ago",
  "at most this many days ago",
  "is",
  "is not",
];
export function LinkRule({ g, role }: { g: Guild; role: Role }) {
  const { server } = useStore();
  const bots = server!.bots.filter((b) => g.members.some((m) => m.user.id === b.id));
  const raw = role.links;
  const [open, setOpen] = useState(false);
  if (!raw && !open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Make this a linked role…
      </Button>
    );
  }
  return <LinkForm key={JSON.stringify(raw)} g={g} role={role} bots={bots} raw={raw} />;
}
function LinkForm({
  g,
  role,
  bots,
  raw,
}: {
  g: Guild;
  role: Role;
  bots: Bot[];
  raw: Role["links"];
}) {
  const [app, setApp] = useState(raw?.app_id ?? bots[0]?.id ?? "");
  const [rules, setRules] = useState<Record<string, number>>(
    Object.fromEntries((raw?.rules ?? []).map((r) => [r.key, r.value])),
  );
  const bot = bots.find((b) => b.id === app);
  const save = (app_id: string | null) =>
    control("role/links", {
      guild_id: g.id,
      role_id: role.id,
      app_id,
      rules: Object.entries(rules)
        .filter(([k]) => bot?.role_metadata.some((m) => m.key === k))
        .map(([key, value]) => ({ key, value })),
    }).then(
      () => toast("Saved."),
      () => {},
    );
  return (
    <div className="fields">
      <h3>Linked role</h3>
      <p>Members get this role when their data in the app fits these rules.</p>
      <FieldRow
        field={{
          name: "app",
          label: "App",
          type: "select",
          options: bots.map((b) => [b.id, nameFor(b.id)]),
        }}
        value={app}
        onChange={(v) => {
          setApp(v);
          setRules({});
        }}
      />
      {bot && !bot.role_metadata.length && (
        <p>This app gave no data fields. Then an account link is enough to get the role.</p>
      )}
      {bot?.role_metadata.map((m) => {
        const on = m.key in rules;
        const yes = m.type > 6;
        return (
          <div key={m.key} className="row">
            <Tick
              on={on}
              onChange={() => {
                const { [m.key]: _, ...rest } = rules;
                setRules(on ? rest : { ...rules, [m.key]: 1 });
              }}
            >
              {m.name} {RULE[m.type]}
              <small>{m.description}</small>
            </Tick>
            {on &&
              (yes ? (
                <Choice
                  label={m.name}
                  className="w-24"
                  value={String(rules[m.key])}
                  onChange={(v) => setRules({ ...rules, [m.key]: Number(v) })}
                  list={options([
                    ["1", "yes"],
                    ["0", "no"],
                  ])}
                />
              ) : (
                <Input
                  type="number"
                  aria-label={m.name}
                  value={rules[m.key]}
                  onChange={(e) => setRules({ ...rules, [m.key]: Number(e.target.value) })}
                  style={{ width: 100 }}
                />
              ))}
          </div>
        );
      })}
      <div className="row">
        <Button disabled={!bot} onClick={() => save(app)}>
          Save rules
        </Button>
        {raw && (
          <Button variant="destructive" onClick={() => save(null)}>
            Make it a normal role
          </Button>
        )}
      </div>
    </div>
  );
}
/** The roles of a server that a person can get from an app. */
export function linkedRoles(g: Guild): void {
  const roles = g.roles.filter((r) => r.links);
  openModal(
    <Dialog label="Linked roles">
      <header>
        <h2>Linked roles</h2>
      </header>
      <div className="fields">
        {roles.map((r) => {
          const bot = get().server!.bots.find((b) => b.id === r.links!.app_id);
          const url = bot?.role_connections_verification_url;
          return (
            <div key={r.id} className="person">
              <span>
                <b>{r.name}</b>
                <small>{bot ? nameFor(bot.id) : "Unknown app"}</small>
              </span>
              {url ? (
                <Button asChild>
                  <a href={url} target="_blank" rel="noreferrer">
                    Connect
                  </a>
                </Button>
              ) : (
                <small>The app has no page for this yet.</small>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>,
  );
}
export const editConnections = (user: User) =>
  ask(
    "Connected accounts",
    [
      {
        name: "list",
        label: "One on each line",
        type: "textarea",
        value: (user.connections ?? []).map((c) => `${c.type} ${c.name}`).join("\n"),
        placeholder: "github my-name",
        hint: `Services: ${PROVIDERS.join(", ")}`,
      },
    ],
    "Save",
    (v) =>
      control("connections", {
        user_id: user.id,
        connections: String(v.list)
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => {
            const [type = "", ...name] = x.split(/\s+/);
            return { type: type.toLowerCase(), name: name.join(" ") };
          }),
      }),
  );

// ---- Activities and lobbies ----
interface Activity {
  application_id: string;
  instance_id: string;
  location: { channel_id: string };
  users: string[];
}
export const showActivity = (id: string) =>
  openModal(
    <Dialog label="Activity">
      <header>
        <h2>Activity</h2>
      </header>
      <div className="fields">
        <Activities only={id} />
      </div>
    </Dialog>,
  );
export function Activities({ only, app }: { only?: string; app?: string }) {
  const { server } = useStore();
  const all = useRead<Activity[]>("activities", []).filter(
    (a) => (!only || a.instance_id === only) && (!app || a.application_id === app),
  );
  const go = (a: Activity, user_id: string, on: boolean) =>
    control("activity", { instance_id: a.instance_id, user_id, on }).catch(() => {});
  if (!all.length) {
    return (
      <p>
        No activity runs now. It starts when a bot answers a command or button with “launch
        activity”.
      </p>
    );
  }
  return (
    <>
      {all.map(
        (a): ReactNode => (
          <div key={a.instance_id}>
            <p>
              <b>{nameFor(a.application_id)}</b> runs in #
              {server!.guilds.flatMap((g) => g.channels).find((c) => c.id === a.location.channel_id)
                ?.name ?? "a private chat"}
              . sandcord does not show the app itself, only who is in it.
            </p>
            {a.users
              .filter((u) => server!.users.some((x) => x.id === u))
              .map((u) => (
                <div key={u} className="person">
                  <Avatar user={server!.users.find((x) => x.id === u)!} />
                  <span>
                    <b>{nameFor(u)}</b>
                  </span>
                  <Button variant="secondary" onClick={() => go(a, u, false)}>
                    Leaves
                  </Button>
                </div>
              ))}
            <div className="row">
              <Combo
                className="w-60"
                label="Someone joins"
                placeholder="Someone joins…"
                value={[]}
                onChange={(v) => go(a, v[0]!, true)}
                list={people(server!)
                  .filter((u) => !a.users.includes(u.id))
                  .map((u) => ({
                    value: u.id,
                    label: u.username,
                    icon: <Avatar user={u} size={20} />,
                  }))}
              />
              <Button variant="secondary" onClick={() => copy(a.instance_id)}>
                Copy ID
              </Button>
            </div>
          </div>
        ),
      )}
    </>
  );
}
export function Lobbies({ app }: { app: string }) {
  const [n, again] = useState(0);
  const all = useRead<Any[]>(`lobbies?${n}`, []).filter((l) => l.application_id === app);
  return (
    <Card
      title={`Lobbies (${all.length})`}
      about="Rooms for players of a game. Your game or bot makes them with the API."
    >
      {all.map((l) => (
        <details key={l.id}>
          <summary>
            {l.id} • {l.members.length} people{l.linked_channel && ` • #${l.linked_channel.name}`}
          </summary>
          {l.metadata && <pre>{JSON.stringify(l.metadata, null, 2)}</pre>}
          <ul className="plainlist">
            {l.members.map((m: Any) => (
              <li key={m.id}>
                <b>{nameFor(m.id)}</b>{" "}
                <small>
                  {m.additional_name} {m.metadata && JSON.stringify(m.metadata)}
                </small>
              </li>
            ))}
          </ul>
          <ul className="plainlist">
            {l.messages.slice(-20).map((m: Any) => (
              <li key={m.id}>
                <b>{nameFor(m.user_id)}</b>: {m.content}
              </li>
            ))}
          </ul>
        </details>
      ))}
      <Button variant="secondary" onClick={() => again(n + 1)}>
        Look again
      </Button>
    </Card>
  );
}
