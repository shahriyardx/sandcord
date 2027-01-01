import {
  Bot,
  CircleAlert,
  FileText,
  Plus,
  Server as ServerIcon,
  UsersRound,
  Zap,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { control } from "./api.ts";
import { Choice, options } from "./controls.tsx";
import { fill, join, newGuild } from "./discord.tsx";
import { clock, type Entry, isBad, LiveLog, Name, Result, useLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { CopyField, Field } from "./portal.tsx";
import {
  ADMIN,
  Box,
  Card,
  DataTable,
  day,
  Frame,
  Line,
  made,
  NavList,
  Nothing,
  Sheet,
  State,
  useRoute,
} from "./shell.tsx";
import { Simulate } from "./simulate.tsx";
import { type Server, set, type User, useStore } from "./store.ts";
import { Avatar, ask, confirm, GuildIcon, Tag } from "./ui.tsx";

export function Admin() {
  const { server } = useStore();
  const [id, , go] = useRoute("overview");
  const page = ADMIN.find((p) => p.id === id) ?? ADMIN[0]!;
  if (!server) {
    return <div className="loading">Loading…</div>;
  }
  const action =
    page.id === "servers" ? (
      <Button onClick={newGuild}>
        <Plus /> Create Server
      </Button>
    ) : page.id === "people" ? (
      <Button onClick={newPerson}>
        <Plus /> New Person
      </Button>
    ) : page.id === "overview" ? (
      <Button onClick={() => go("simulate")}>
        <Zap /> Simulate an Event
      </Button>
    ) : undefined;
  return (
    <Frame
      admin
      wide={page.id !== "settings"}
      here={page.id}
      title={page.name}
      about={page.about}
      action={action}
      nav={<NavList list={ADMIN} here={page.id} />}
    >
      {page.id === "overview" ? (
        <Overview server={server} />
      ) : page.id === "simulate" ? (
        <Simulate server={server} />
      ) : page.id === "log" ? (
        <Sheet>
          <LiveLog kinds={["event", "rest", "gateway"]} />
        </Sheet>
      ) : page.id === "servers" ? (
        <Servers server={server} />
      ) : page.id === "people" ? (
        <People server={server} />
      ) : (
        <Settings server={server} />
      )}
    </Frame>
  );
}
const Who = ({ user, note, status }: { user: User; note?: ReactNode; status?: string }) => (
  <span className="flex min-w-0 items-center gap-3">
    <Avatar user={user} size={32} status={status} />
    <span className="min-w-0 leading-tight">
      <span className="flex items-center font-medium">
        {user.global_name || user.username}
        <Tag user={user} />
      </span>
      {note && <small className="text-xs text-muted-foreground">{note}</small>}
    </span>
  </span>
);
const Crest = ({ g }: { g: Server["guilds"][number] }) => (
  <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-primary text-xs font-medium text-white">
    <GuildIcon guild={g} size={36} />
  </span>
);

// ---- Overview ----
const MINUTES = 30;
/** How much happened in each of the last 30 minutes. */
function Chart({ log }: { log: Entry[] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const bars = useMemo(() => {
    const end = Math.floor(Math.max(now, Date.now()) / 60_000);
    const all = Array.from({ length: MINUTES }, (_, i) => ({
      at: (end - MINUTES + 1 + i) * 60_000,
      events: 0,
      calls: 0,
      bad: 0,
    }));
    for (const e of log) {
      const b = all[Math.floor(Date.parse(e.at) / 60_000) - end + MINUTES - 1];
      if (b) {
        if (e.kind === "event") {
          b.events++;
        } else if (e.kind === "rest") {
          if (isBad(e)) {
            b.bad++;
          } else {
            b.calls++;
          }
        }
      }
    }
    return all;
  }, [log, now]);
  const most = Math.max(4, ...bars.map((b) => b.events + b.calls + b.bad));
  const top = most <= 4 ? 4 : Math.ceil(most / 10) * 10;
  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  return (
    <figure className="m-0">
      <div
        className="relative h-52 pl-9"
        role="img"
        aria-label={`Activity of the last ${MINUTES} minutes`}
      >
        {[1, 0.5, 0].map((f) => (
          <div
            key={f}
            className="absolute right-0 left-9 border-t border-border"
            style={{ bottom: `${f * 100}%` }}
          >
            <span className="absolute -top-2 -left-9 w-7 text-right text-[11px] text-muted-foreground tabular-nums">
              {Math.round(top * f)}
            </span>
          </div>
        ))}
        <div className="absolute inset-0 left-9 flex items-end gap-[3px]">
          {bars.map((b) => (
            <div
              key={b.at}
              title={`${time(b.at)}: ${b.events} events, ${b.calls} calls, ${b.bad} errors`}
              className="flex h-full flex-1 flex-col justify-end hover:bg-white/5"
            >
              {(
                [
                  ["bad", "var(--chart-4)"],
                  ["calls", "var(--chart-2)"],
                  ["events", "var(--chart-1)"],
                ] as const
              ).map(
                ([k, color]) =>
                  b[k] > 0 && (
                    <i
                      key={k}
                      className="mt-[2px] rounded-[2px]"
                      style={{ height: `${(b[k] / top) * 100}%`, minHeight: 2, background: color }}
                    />
                  ),
              )}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 flex items-center gap-4 pl-9 text-xs text-muted-foreground">
        <span>{time(bars[0]!.at)}</span>
        <span className="flex flex-1 justify-center gap-4">
          {[
            ["Events", "--chart-1"],
            ["API calls", "--chart-2"],
            ["Errors", "--chart-4"],
          ].map(([n, c]) => (
            <span key={n} className="flex items-center gap-1.5">
              <i className="size-2 rounded-[2px]" style={{ background: `var(${c})` }} />
              {n}
            </span>
          ))}
        </span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
const Stat = ({
  label,
  value,
  note,
  icon,
  color,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  icon: ReactNode;
  color: string;
}) => (
  <section className="flex items-center gap-4 rounded-lg border border-border bg-card p-4">
    <span
      className="grid size-11 shrink-0 place-items-center rounded-lg [&_svg]:size-5"
      style={{ background: `${color}26`, color }}
    >
      {icon}
    </span>
    <span className="min-w-0">
      <small className="block text-[13px] text-muted-foreground">{label}</small>
      <b className="text-xl font-semibold text-white tabular-nums">{value}</b>{" "}
      <small className="text-xs whitespace-nowrap text-muted-foreground">{note}</small>
    </span>
  </section>
);
function Overview({ server }: { server: Server }) {
  const [log] = useLog();
  const people = server.users.filter((u) => !u.bot).length;
  const online = server.bots.filter((b) => b.online).length;
  const calls = log.filter((e) => e.kind === "rest");
  const bad = calls.filter(isBad);
  const events = log.filter((e) => e.kind === "event");
  const seen = (id: string) => log.find((e) => e.app_id === id && e.kind !== "event");
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Servers"
          value={server.guilds.length}
          note={`${server.guilds.reduce((n, g) => n + g.channels.length, 0)} channels`}
          icon={<ServerIcon />}
          color="#5865f2"
        />
        <Stat
          label="People"
          value={people}
          note={`${server.bots.length} ${server.bots.length === 1 ? "bot" : "bots"} not counted`}
          icon={<UsersRound />}
          color="#45a366"
        />
        <Stat
          label="Bots online"
          value={`${online} / ${server.bots.length}`}
          note={`${events.length} events in the log`}
          icon={<Bot />}
          color="#f0b232"
        />
        <Stat
          label="API errors"
          value={calls.length ? `${Math.round((bad.length / calls.length) * 100)}%` : "0%"}
          note={`${bad.length} of ${calls.length} calls`}
          icon={<CircleAlert />}
          color="#f0545a"
        />
      </div>
      <Card title="Activity" about={`Events and API calls in the last ${MINUTES} minutes`}>
        <Chart log={log} />
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card
          flush
          title="Bots"
          action={
            <Button asChild variant="ghost" size="sm">
              <a href="/developers#bots">View all</a>
            </Button>
          }
        >
          <DataTable
            rows={server.bots}
            id={(b) => b.id}
            open={(b) => {
              location.href = `/developers#bots/${b.id}`;
            }}
            size={6}
            empty={
              <Nothing title="No bot yet">
                Connect your bot, or create one in the Developer Portal.
              </Nothing>
            }
            columns={[
              { name: "Bot", cell: (b) => <Who user={server.users.find((u) => u.id === b.id)!} /> },
              {
                name: "Status",
                cell: (b) => <State on={b.online}>{b.online ? "Online" : "Offline"}</State>,
              },
              {
                name: "Servers",
                cell: (b) =>
                  server.guilds.filter((g) => g.members.some((m) => m.user.id === b.id)).length,
              },
              {
                name: "Last call",
                cell: (b) => (
                  <span className="text-muted-foreground">
                    {seen(b.id) ? clock(seen(b.id)!.at) : "–"}
                  </span>
                ),
              },
            ]}
          />
        </Card>
        <Card
          flush
          title="Last errors"
          action={
            <Button asChild variant="ghost" size="sm">
              <a href="/admin#log">Open the log</a>
            </Button>
          }
        >
          {bad.length ? (
            <ul>
              {bad.slice(0, 6).map((e) => (
                <li
                  key={e.n}
                  className="flex items-center gap-3 border-b border-border px-5 py-2.5 last:border-0"
                >
                  <span className="text-xs text-muted-foreground tabular-nums">{clock(e.at)}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <Name e={e} />
                  </span>
                  <small className="max-w-40 truncate text-xs text-muted-foreground">
                    {(e.response as any)?.message}
                  </small>
                  <Result e={e} />
                </li>
              ))}
            </ul>
          ) : (
            <Nothing title="No errors">All API calls of your bots worked.</Nothing>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---- Servers and people ----
function Servers({ server }: { server: Server }) {
  type G = Server["guilds"][number];
  const owner = (g: G) => server.users.find((u) => u.id === g.owner_id);
  const enter = (g: G) => {
    set({ guildId: g.id });
    location.href = "/";
  };
  return (
    <Sheet>
      <DataTable
        rows={server.guilds}
        id={(g) => g.id}
        find={(g) => `${g.name} ${g.id}`}
        placeholder="Search by name or ID"
        open={enter}
        empty={<Nothing title="No server">Create one with the button above.</Nothing>}
        columns={[
          {
            name: "Server",
            sort: (g) => g.name.toLowerCase(),
            cell: (g) => (
              <span className="flex items-center gap-3">
                <Crest g={g} />
                <span className="leading-tight">
                  <b className="font-medium">{g.name}</b>
                  <small className="block font-mono text-xs text-muted-foreground">{g.id}</small>
                </span>
              </span>
            ),
          },
          {
            name: "Owner",
            sort: (g) => owner(g)?.username ?? "",
            cell: (g) =>
              owner(g) ? (
                <span className="flex items-center gap-2">
                  <Avatar user={owner(g)!} size={20} />
                  {owner(g)!.username}
                </span>
              ) : (
                "–"
              ),
          },
          {
            name: "Members",
            sort: (g) => g.members.length,
            cell: (g) => g.members.length.toLocaleString(),
          },
          { name: "Channels", sort: (g) => g.channels.length, cell: (g) => g.channels.length },
          { name: "Roles", sort: (g) => g.roles.length, cell: (g) => g.roles.length },
          { name: "Bots", cell: (g) => g.members.filter((m) => m.user.bot).length },
          {
            name: "Created",
            sort: (g) => made(g.id),
            cell: (g) => <span className="text-muted-foreground">{day(made(g.id))}</span>,
          },
        ]}
        menu={(g) => [
          { label: "Open", onClick: () => enter(g) },
          { label: "Fill with members…", onClick: () => fill(g) },
          { label: "Someone joins…", onClick: () => join(g as any) },
          "-",
          { label: "Copy server ID", onClick: () => copy(g.id) },
          "-",
          {
            label: "Delete server",
            danger: true,
            onClick: () =>
              confirm(
                `Delete ${g.name}`,
                "This deletes the server and all its messages. You cannot undo it.",
                "Delete",
                () => control("guild/delete", { guild_id: g.id }),
              ),
          },
        ]}
      />
    </Sheet>
  );
}
const newPerson = () =>
  ask(
    "New person",
    [{ name: "username", label: "Username", required: true, max: 32 }],
    "Create",
    (v) => control("user", { username: v.username }),
  );
function People({ server }: { server: Server }) {
  const [kind, setKind] = useState("");
  const rows = useMemo(
    () => server.users.filter((u) => !kind || !!u.bot === (kind === "bot")),
    [server, kind],
  );
  const be = (u: User) => {
    set({ me: u.id });
    location.href = "/";
  };
  const inside = useMemo(() => {
    const all = new Map<string, string[]>();
    for (const g of server.guilds) {
      for (const m of g.members) {
        all.set(m.user.id, [...(all.get(m.user.id) ?? []), g.name]);
      }
    }
    return all;
  }, [server]);
  return (
    <Sheet>
      <DataTable
        rows={rows}
        id={(u) => u.id}
        find={(u) => `${u.username} ${u.global_name ?? ""} ${u.id}`}
        placeholder="Search by name or ID"
        empty={<Nothing title="Nobody" />}
        tools={
          <Choice
            className="h-9! w-36"
            label="Type"
            value={kind}
            onChange={setKind}
            list={options([
              ["", "Everybody"],
              ["person", "People"],
              ["bot", "Bots"],
            ])}
          />
        }
        columns={[
          {
            name: "Name",
            sort: (u) => u.username.toLowerCase(),
            cell: (u) => <Who user={u} note={u.username} />,
          },
          {
            name: "ID",
            cell: (u) => <span className="font-mono text-xs text-muted-foreground">{u.id}</span>,
            className: "max-lg:hidden",
          },
          {
            name: "Servers",
            sort: (u) => inside.get(u.id)?.length ?? 0,
            cell: (u) => {
              const list = inside.get(u.id) ?? [];
              return (
                <span className="flex flex-wrap gap-1">
                  {list.slice(0, 2).map((n, i) => (
                    <Badge key={i} variant="secondary">
                      {n}
                    </Badge>
                  ))}
                  {list.length > 2 && <Badge variant="outline">+{list.length - 2}</Badge>}
                  {!list.length && <span className="text-muted-foreground">None</span>}
                </span>
              );
            },
          },
          {
            name: "Created",
            sort: (u) => made(u.id),
            cell: (u) => <span className="text-muted-foreground">{day(made(u.id))}</span>,
            className: "max-md:hidden",
          },
        ]}
        menu={(u) => [
          ...(u.bot
            ? [
                {
                  label: "Open bot",
                  onClick: () => {
                    location.href = `/developers#bots/${u.id}`;
                  },
                },
              ]
            : [
                { label: "Act as this person", onClick: () => be(u) },
                { label: "New random look", onClick: () => control("look", { user_id: u.id }) },
              ]),
          "-",
          { label: "Copy user ID", onClick: () => copy(u.id) },
        ]}
      />
    </Sheet>
  );
}

function Settings({ server }: { server: Server }) {
  const address = location.origin.replace("localhost", "127.0.0.1");
  return (
    <>
      <Box title="API">
        <Line
          title="Real rate limits"
          about="Answer with error 429 when a bot is too fast, with the limits that real Discord sends: for example 5 messages in 5 seconds for each channel, 5 new commands in 20 seconds, and 50 requests in a second in total. Use it to test how your bot waits. It turns off when the server restarts."
        >
          <Switch
            aria-label="Real rate limits"
            checked={server.rate_limits}
            onCheckedChange={(on) => control("rate-limits", { on })}
          />
        </Line>
      </Box>
      <Box title="Server">
        <Field
          label="Address for bots"
          about="Use this in your library. The page Connect a Bot has the lines."
        >
          <CopyField label="Address for bots" value={address} />
        </Field>
        <Button asChild variant="secondary" className="mt-4">
          <a href="/developers#connect" className="text-foreground hover:no-underline">
            <FileText /> Connect a Bot
          </a>
        </Button>
      </Box>
      <Box title="Danger Zone">
        <Line
          title="Delete everything"
          about="Deletes all servers, people and messages, and makes the first test server again. Your bots stay."
        >
          <Button
            variant="destructive"
            onClick={() =>
              confirm("Delete everything", "You cannot undo this.", "Delete everything", () =>
                control("reset"),
              )
            }
          >
            Delete Everything
          </Button>
        </Line>
      </Box>
    </>
  );
}
