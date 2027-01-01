// The page Simulate: choose one thing at the left, fill in what it needs, press one button, and see what the bots did.
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BellRing,
  CircleAlert,
  CircleDot,
  Clock,
  CloudOff,
  Ellipsis,
  Gavel,
  Hourglass,
  ListChecks,
  MailQuestion,
  MessageSquare,
  PencilLine,
  PlugZap,
  Repeat,
  Rocket,
  Shield,
  ShoppingBag,
  Timer,
  TriangleAlert,
  Unplug,
  UserMinus,
  UserPlus,
  UsersRound,
  UserX,
  Volume2,
  VolumeX,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { asBot, control, read } from "./api.ts";
import { Choice, Combo, options } from "./controls.tsx";
import { newGuild } from "./discord.tsx";
import { clock, Name, Result, useLog } from "./log.tsx";
import { Card, Nothing, useRoute } from "./shell.tsx";
import { isText, type Server, toast, type User } from "./store.ts";
import { Avatar } from "./ui.tsx";

/** The requests that bots make most: the request, its name in the list, and its words in a sentence. */
const REQUESTS: [string, string, string][] = [
  ["POST /channels/*/messages", "Send a message", "sends a message"],
  [
    "POST /interactions/*/*/callback",
    "Answer a command or a button",
    "answers a command or a button",
  ],
  ["PATCH /channels/*/messages/*", "Edit a message", "edits a message"],
  ["DELETE /channels/*/messages/*", "Delete a message", "deletes a message"],
  ["PUT /guilds/*/members/*/roles/*", "Give a role", "gives a role"],
  ["PATCH /guilds/*/members/*", "Change a member", "changes a member"],
  ["PUT /guilds/*/bans/*", "Ban a member", "bans a member"],
  ["", "Anything", "asks Discord for anything"],
  ["other", "Another request…", "makes this request"],
];
const ERRORS: [string, string][] = [
  ["500", "500 Discord has an error"],
  ["503", "503 Discord is not available"],
  ["429", "429 The bot is too fast"],
  ["403", "403 The bot has no permission"],
  ["404", "404 Not found"],
  ["400", "400 The data is wrong"],
  ["401", "401 The token is wrong"],
];
const TIMES: [string, string, string][] = [
  ["1", "One time", "The next time"],
  ["3", "3 times", "The next 3 times"],
  ["10", "10 times", "The next 10 times"],
  ["all", "Until I stop it", "Each time"],
];
const DELAYS: [string, string][] = [
  ["1", "1 second"],
  ["5", "5 seconds"],
  ["15", "15 seconds"],
  ["60", "60 seconds"],
];
const DOWN: [string, string][] = [
  ["10", "10 seconds"],
  ["60", "1 minute"],
  ["", "Until I stop it"],
];
const JUMPS: [string, string][] = [
  ["60", "1 hour"],
  ["1440", "1 day"],
  ["10080", "1 week"],
  ["43200", "30 days"],
];
const BOOSTS: [string, string][] = [
  ["1", "1"],
  ["2", "2, enough for level 1"],
  ["7", "7, enough for level 2"],
  ["14", "14, enough for level 3"],
  ["0", "0, stop boosting"],
];
const PAUSES: [string, string][] = [
  ["1", "60 seconds"],
  ["10", "10 minutes"],
  ["60", "1 hour"],
  ["1440", "1 day"],
  ["10080", "1 week"],
  ["0", "End the timeout"],
];
const STATES: [string, string][] = [
  ["online", "Online"],
  ["idle", "Idle"],
  ["dnd", "Do Not Disturb"],
  ["offline", "Offline"],
];
/** Discord's API as an admin. An error shows as a message. */
const admin = (method: string, path: string, body?: unknown) =>
  asBot("system", method, path, body).catch((e) => {
    toast((e as Error).message, true);
    throw e;
  });
/** What only some actions need, so the page reads it when such an action is open. */
interface Extra {
  of: string;
  events?: { id: string; name: string }[];
  questions?: {
    enabled: boolean;
    prompts: {
      id: string;
      title: string;
      single_select: boolean;
      required: boolean;
      options: { id: string; title: string }[];
    }[];
  };
  shop?: { id: string; name: string; guild: boolean; bot: string }[];
}
const two = (list: [string, string, string][]) =>
  options(list.map(([v, l]): [string, string] => [v, l]));

type Fault = {
  id: string;
  text: string;
  status: number | null;
  delay: number;
  lost: boolean;
  method: string | null;
  path: string | null;
  times: number | null;
  app_id: string | null;
};
type Failing = { faults: Fault[]; outages: { guild_id: string; until: number | null }[] };
interface Action {
  id: string;
  group: string;
  icon: ReactNode;
  name: string /** What happens, with the chosen values in it. */;
  says: ReactNode;
  fields?: ReactNode;
  button: string;
  danger?: boolean;
  off?: boolean;
  run: () => Promise<unknown>;
}

/** A problem in plain words. One that the terminal made can have a request that is not in our list. */
const plain = (f: Fault, bot: string) => {
  const asked = `${f.method ?? ""} ${f.path ?? ""}`.trim();
  const known = REQUESTS.find(([v]) => v === asked && v !== "other");
  const what = [
    f.status && `Error ${f.status}`,
    f.delay && `A slow answer (${f.delay} s)`,
    f.lost && "No answer",
  ]
    .filter(Boolean)
    .join(" and ");
  return `${what}, ${f.times === null ? "each time" : f.times === 1 ? "the next time" : `the next ${f.times} times`} ${bot} ${known ? known[2] : `asks for ${asked}`}`;
};
const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-w-0 content-start gap-1.5">
    <b className="text-[13px] font-semibold">{label}</b>
    {children}
  </div>
);
const B = ({ children }: { children: ReactNode }) => (
  <b className="font-semibold text-white">{children}</b>
);

export function Simulate({ server }: { server: Server }) {
  const [, item, go] = useRoute("simulate");
  const [log] = useLog();
  const [last, setLast] = useState({ id: "", at: "" });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<Failing>({ faults: [], outages: [] });
  const [gid, setGid] = useState("");
  const [uid, setUid] = useState("");
  const [cid, setCid] = useState("");
  const [rid, setRid] = useState("");
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [text, setText] = useState("!ping");
  const [many, setMany] = useState("10");
  const [count, setCount] = useState("25");
  const [boosts, setBoosts] = useState("2");
  const [jump, setJump] = useState("1440");
  const [what, setWhat] = useState(REQUESTS[0]![0]);
  const [other, setOther] = useState("");
  const [times, setTimes] = useState("1");
  const [status, setStatus] = useState("500");
  const [delay, setDelay] = useState("5");
  const [down, setDown] = useState("10");
  const [bot, setBot] = useState("");
  const [resume, setResume] = useState("yes");
  const load = () => read("faults").then(setNow, () => {});
  // A failure also ends by itself, and the terminal can change it, so the page looks again each second.
  useEffect(() => {
    void load();
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, []);

  const g = server.guilds.find((x) => x.id === gid) ?? server.guilds[0];
  const [extra, setExtra] = useState<Extra>({ of: "" });
  const [pause, setPause] = useState("10");
  const [nick, setNick] = useState("");
  const [roleId, setRoleId] = useState("");
  const [give, setGive] = useState("yes");
  const [mood, setMood] = useState("dnd");
  const [asker, setAsker] = useState("");
  const [why, setWhy] = useState("I like your server.");
  const [replies, setReplies] = useState<Record<string, string[]>>({});
  const [eventId, setEventId] = useState("");
  const [likes, setLikes] = useState("yes");
  const [skuId, setSkuId] = useState("");
  const wants = `${item} ${g?.id}`;
  const botIds = server.bots.map((b) => b.id).join(" ");
  useEffect(() => {
    if (!g || !["interest", "answers", "buy"].includes(item ?? "")) {
      return;
    }
    let here = true;
    const keep = (x: Omit<Extra, "of">) => {
      if (here) {
        setExtra({ of: wants, ...x });
      }
    };
    if (item === "interest") {
      admin("GET", `/guilds/${g.id}/scheduled-events`).then(
        (events) => keep({ events }),
        () => {},
      );
    } else if (item === "answers") {
      admin("GET", `/guilds/${g.id}/onboarding`).then(
        (questions) => keep({ questions }),
        () => {},
      );
    } else {
      void Promise.all(
        botIds
          .split(" ")
          .filter(Boolean)
          .map((id) =>
            read(`shop/${id}`).then((x) =>
              x.skus.map((k: { id: string; name: string; guild: boolean }) => ({ ...k, bot: id })),
            ),
          ),
      ).then(
        (all) => keep({ shop: all.flat() }),
        () => {},
      );
    }
    return () => {
      here = false;
    };
  }, [wants, botIds]);
  if (!g) {
    return (
      <Card title="No server">
        <Nothing title="There is no server">
          Make one first.{" "}
          <Button className="mt-3" onClick={newGuild}>
            Create server
          </Button>
        </Nothing>
      </Card>
    );
  }
  const people = g.members.filter((m) => !m.user.bot);
  const texts = g.channels.filter(isText);
  const rooms = g.channels.filter((c) => c.type === 2 || c.type === 13);
  const outside = server.users.filter((u) => !u.bot && !g.members.some((m) => m.user.id === u.id));
  const user = (
    people.find((m) => m.user.id === uid) ??
    people.find((m) => m.user.id !== g.owner_id) ??
    people[0]
  )?.user;
  const channel =
    texts.find((c) => c.id === cid) ?? texts.find((c) => c.id === g.system_channel_id) ?? texts[0];
  const room = rooms.find((c) => c.id === rid) ?? rooms[0];
  const comer = outside.find((u) => u.id === newId);
  const online = server.bots.filter((b) => b.online);
  const nameOf = (id: string) => server.users.find((u) => u.id === id)?.username ?? id;
  const dropped = online.find((b) => b.id === bot) ?? online[0];
  const who = <B>{user?.username ?? "Nobody"}</B>;
  const base = { guild_id: g.id, user_id: user?.id, channel_id: channel?.id };
  const isDown = now.outages.some((o) => o.guild_id === g.id);
  const act =
    (path: string, more: object = {}) =>
    () =>
      control(path, { ...base, ...more });
  const say = async (n: number) => {
    for (let i = 1; i <= n; i++) {
      await control("message", { ...base, content: n === 1 ? text : `${text} ${i}` });
    }
  };

  // ---- The fields ----
  const face = (u: User, label = u.username) => ({
    value: u.id,
    label,
    icon: <Avatar user={u} size={20} />,
  });
  const fServer = server.guilds.length > 1 && (
    <Field label="Server">
      <Choice
        label="Server"
        value={g.id}
        onChange={setGid}
        list={server.guilds.map((x) => ({ value: x.id, label: x.name }))}
      />
    </Field>
  );
  const fPerson = (
    <Field label="Person">
      <Combo
        label="Person"
        value={user ? [user.id] : []}
        onChange={(v) => setUid(v[0]!)}
        list={people.map((m) => face(m.user, m.nick || m.user.username))}
      />
    </Field>
  );
  const fChannel = (
    <Field label="Channel">
      <Choice
        label="Channel"
        value={channel?.id ?? ""}
        onChange={setCid}
        list={texts.map((c) => ({ value: c.id, label: `#${c.name}` }))}
      />
    </Field>
  );
  const fRoom = (
    <Field label="Voice channel">
      <Choice
        label="Voice channel"
        value={room?.id ?? ""}
        onChange={setRid}
        list={rooms.map((c) => ({ value: c.id, label: c.name }))}
      />
    </Field>
  );
  const fText = (
    <Field label="Text">
      <Input aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} />
    </Field>
  );
  const number = (label: string, value: string, set: (v: string) => void, max: number) => (
    <Field label={label}>
      <Input
        type="number"
        aria-label={label}
        min={1}
        max={max}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </Field>
  );
  const some = (v: string, max: number) =>
    Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= max;
  const fBot = server.bots.length > 1 && (
    <Field label="Which bot">
      <Choice
        label="Which bot"
        value={bot}
        onChange={setBot}
        list={options([
          ["", "Every bot"],
          ...server.bots.map((b): [string, string] => [b.id, nameOf(b.id)]),
        ])}
      />
    </Field>
  );
  const fRequest = (
    <>
      <Field label="When the bot tries to">
        <Choice
          label="When the bot tries to"
          value={what}
          onChange={setWhat}
          list={two(REQUESTS)}
        />
        {what === "other" && (
          <Input
            aria-label="Method and path"
            placeholder="PATCH /guilds/*"
            value={other}
            onChange={(e) => setOther(e.target.value)}
          />
        )}
      </Field>
      <Field label="How often">
        <Choice label="How often" value={times} onChange={setTimes} list={two(TIMES)} />
      </Field>
    </>
  );

  const more = extra.of === wants ? extra : ({ of: "" } as Extra);
  const roles = g.roles.filter((x) => x.id !== g.id && !x.managed);
  const role = roles.find((x) => x.id === roleId) ?? roles[0];
  const event = more.events?.find((x) => x.id === eventId) ?? more.events?.[0];
  const sku = more.shop?.find((x) => x.id === skuId) ?? more.shop?.[0];
  const prompts = more.questions?.enabled ? more.questions.prompts : [];
  const link = (href: string, text: string) => (
    <a href={href} className="text-[#8ea1ff]">
      {text}
    </a>
  );
  const member = `/guilds/${g.id}/members/${user?.id}`;
  // ---- Trouble ----
  const [, method, path] =
    /^(?:([a-z]+)\s+)?(\/\S*)?$/i.exec((what === "other" ? other : what).trim()) ?? [];
  const missing = what === "other" && !path;
  const when = (
    <>
      {TIMES.find(([v]) => v === times)![2]} {bot ? <B>{nameOf(bot)}</B> : "a bot"}{" "}
      <B>{REQUESTS.find(([v]) => v === what)![2]}</B>
    </>
  );
  const fail = (more: object) => () =>
    control("fault", {
      ...more,
      method,
      path,
      app_id: bot || undefined,
      times: times === "all" ? null : Number(times),
    }).then(load);

  const LIST: Action[] = [
    {
      id: "join",
      group: "People",
      icon: <UserPlus />,
      name: "Someone joins",
      says: (
        <>
          {comer ? (
            <B>{comer.username}</B>
          ) : newName.trim() ? (
            <B>{newName.trim()}</B>
          ) : (
            "A new person"
          )}{" "}
          joins <B>{g.name}</B>. Use it to test welcome messages.
        </>
      ),
      button: "Join",
      fields: (
        <>
          {fServer}
          <Field label="Who">
            <Combo
              label="Who"
              value={[comer?.id ?? ""]}
              onChange={(v) => setNewId(v[0] ?? "")}
              list={[
                { value: "", label: "A new person", icon: <UserPlus className="size-4" /> },
                ...outside.map((u) => face(u)),
              ]}
            />
          </Field>
          {!comer && (
            <Field label="Name">
              <Input
                aria-label="Name"
                placeholder="A random name"
                maxLength={32}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </Field>
          )}
        </>
      ),
      run: () =>
        control("join", {
          guild_id: g.id,
          ...(comer ? { user_id: comer.id } : newName.trim() ? { username: newName.trim() } : {}),
        }).then(() => {
          setNewId("");
          setNewName("");
        }),
    },
    {
      id: "ask",
      group: "People",
      icon: <MailQuestion />,
      name: "Someone asks to join",
      says: (
        <>
          {asker.trim() ? <B>{asker.trim()}</B> : "A new person"} asks to join <B>{g.name}</B>. A
          moderator says yes or no in Server Settings, under Requests to Join. Bots hear nothing
          about it here.
        </>
      ),
      button: "Ask",
      off: !asker.trim(),
      fields: (
        <>
          {fServer}
          <Field label="Name">
            <Input
              aria-label="Name"
              maxLength={32}
              value={asker}
              onChange={(e) => setAsker(e.target.value)}
            />
          </Field>
          <Field label="Why">
            <Input aria-label="Why" value={why} onChange={(e) => setWhy(e.target.value)} />
          </Field>
        </>
      ),
      run: () =>
        control("join-request", {
          guild_id: g.id,
          username: asker.trim(),
          answers: { "Why do you want to join?": why },
        }).then(() => setAsker("")),
    },
    {
      id: "answers",
      group: "People",
      icon: <ListChecks />,
      name: "Answer the questions",
      says: prompts.length ? (
        <>
          {who} answers the questions of <B>{g.name}</B>, and gets the roles of the answers.
        </>
      ) : (
        "This server asks new members nothing. In Server Settings, make it a community, then turn on Onboarding and add a question."
      ),
      button: "Send answers",
      off: !user || !prompts.length || prompts.some((x) => x.required && !replies[x.id]?.length),
      fields: (
        <>
          {fServer}
          {prompts.length > 0 && fPerson}
          {prompts.map((x) => (
            <Field key={x.id} label={`${x.title}${x.required ? " *" : ""}`}>
              <Combo
                label={x.title}
                min={0}
                max={x.single_select ? 1 : 25}
                value={replies[x.id] ?? []}
                onChange={(v) => setReplies({ ...replies, [x.id]: v })}
                list={x.options.map((o) => ({ value: o.id, label: o.title }))}
              />
            </Field>
          ))}
        </>
      ),
      run: () =>
        control("onboarding", {
          guild_id: g.id,
          user_id: user!.id,
          option_ids: prompts.flatMap((x) => replies[x.id] ?? []),
        }),
    },
    {
      id: "leave",
      group: "People",
      icon: <UserMinus />,
      name: "Someone leaves",
      says: (
        <>
          {who} leaves <B>{g.name}</B>.
        </>
      ),
      button: "Leave",
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
        </>
      ),
      run: act("leave"),
    },
    {
      id: "role",
      group: "Members",
      icon: <Shield />,
      name: "Give or take a role",
      says: role ? (
        <>
          {who} {give === "yes" ? "gets" : "loses"} the role <B>{role.name}</B>.
        </>
      ) : (
        "This server has no role that you can give."
      ),
      button: give === "yes" ? "Give the role" : "Take the role",
      off: !user || !role,
      fields: (
        <>
          {fServer}
          {fPerson}
          <Field label="Role">
            <Choice
              label="Role"
              value={role?.id ?? ""}
              onChange={setRoleId}
              list={roles.map((x) => ({ value: x.id, label: x.name }))}
            />
          </Field>
          <Field label="What">
            <Choice
              label="What"
              value={give}
              onChange={setGive}
              list={options([
                ["yes", "Give"],
                ["no", "Take away"],
              ])}
            />
          </Field>
        </>
      ),
      run: () => admin(give === "yes" ? "PUT" : "DELETE", `${member}/roles/${role!.id}`),
    },
    {
      id: "nick",
      group: "Members",
      icon: <PencilLine />,
      name: "Change a nickname",
      says: nick.trim() ? (
        <>
          {who} has the name <B>{nick.trim()}</B> in <B>{g.name}</B>.
        </>
      ) : people.find((m) => m.user.id === user?.id)?.nick ? (
        <>{who} loses the nickname.</>
      ) : (
        <>{who} has no nickname yet. Write one.</>
      ),
      button: "Change",
      off: !user || (!nick.trim() && !people.find((m) => m.user.id === user.id)?.nick),
      fields: (
        <>
          {fServer}
          {fPerson}
          <Field label="Nickname">
            <Input
              aria-label="Nickname"
              placeholder="Leave it empty to remove it"
              maxLength={32}
              value={nick}
              onChange={(e) => setNick(e.target.value)}
            />
          </Field>
        </>
      ),
      run: () => admin("PATCH", member, { nick: nick.trim() || null }),
    },
    {
      id: "status",
      group: "Members",
      icon: <CircleDot />,
      name: "Change the status",
      says: (
        <>
          {who} is now <B>{STATES.find(([v]) => v === mood)![1]}</B>. The bot needs the intent for
          presences to hear it.
        </>
      ),
      button: "Change",
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
          <Field label="Status">
            <Choice label="Status" value={mood} onChange={setMood} list={options(STATES)} />
          </Field>
        </>
      ),
      run: () => control("presence", { user_id: user!.id, status: mood }),
    },
    {
      id: "interest",
      group: "Members",
      icon: <BellRing />,
      name: "Interest in an event",
      says: event ? (
        <>
          {who} {likes === "yes" ? "is interested" : "is not interested any more"} in{" "}
          <B>{event.name}</B>.
        </>
      ) : (
        "This server has no event. Make one in the Discord window: click Events."
      ),
      button: likes === "yes" ? "Interested" : "Not interested",
      off: !user || !event,
      fields: (
        <>
          {fServer}
          {event && (
            <>
              {fPerson}
              <Field label="Event">
                <Choice
                  label="Event"
                  value={event.id}
                  onChange={setEventId}
                  list={more.events!.map((x) => ({ value: x.id, label: x.name }))}
                />
              </Field>
              <Field label="What">
                <Choice
                  label="What"
                  value={likes}
                  onChange={setLikes}
                  list={options([
                    ["yes", "Interested"],
                    ["no", "Not interested"],
                  ])}
                />
              </Field>
            </>
          )}
        </>
      ),
      run: () =>
        control("event/interest", { user_id: user!.id, event_id: event!.id, on: likes === "yes" }),
    },
    {
      id: "timeout",
      group: "Members",
      icon: <Hourglass />,
      name: "Timeout",
      says:
        pause === "0" ? (
          <>The timeout of {who} ends.</>
        ) : (
          <>
            A moderator gives {who} a timeout of <B>{PAUSES.find(([v]) => v === pause)![1]}</B>. In
            this time the person cannot write or talk.
          </>
        ),
      button: pause === "0" ? "End timeout" : "Timeout",
      danger: pause !== "0",
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
          <Field label="How long">
            <Choice label="How long" value={pause} onChange={setPause} list={options(PAUSES)} />
          </Field>
        </>
      ),
      run: () =>
        admin("PATCH", member, {
          communication_disabled_until:
            pause === "0" ? null : new Date(Date.now() + Number(pause) * 60_000).toISOString(),
        }),
    },
    {
      id: "kick",
      group: "Members",
      icon: <UserX />,
      name: "Kick",
      says: <>A moderator kicks {who}. It is in the audit log.</>,
      button: "Kick",
      danger: true,
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
        </>
      ),
      run: act("kick"),
    },
    {
      id: "ban",
      group: "Members",
      icon: <Gavel />,
      name: "Ban",
      says: <>A moderator bans {who}. It is in the audit log.</>,
      button: "Ban",
      danger: true,
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
        </>
      ),
      run: act("ban"),
    },
    {
      id: "boost",
      group: "Members",
      icon: <Rocket />,
      name: "Boost the server",
      says:
        boosts === "0" ? (
          <>{who} stops boosting, and loses the booster role.</>
        ) : (
          <>
            {who} gives{" "}
            <B>
              {boosts} {boosts === "1" ? "boost" : "boosts"}
            </B>
            . Now the server has{" "}
            <B>
              {g.premium_subscription_count}{" "}
              {g.premium_subscription_count === 1 ? "boost" : "boosts"}
            </B>{" "}
            and level <B>{g.premium_tier}</B>.
          </>
        ),
      button: boosts === "0" ? "Stop boosting" : "Boost",
      danger: boosts === "0",
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
          <Field label="Boosts of this person">
            <Choice
              label="Boosts of this person"
              value={boosts}
              onChange={setBoosts}
              list={options(BOOSTS)}
            />
          </Field>
        </>
      ),
      run: act("boost", { count: Number(boosts) }),
    },
    {
      id: "fill",
      group: "People",
      icon: <UsersRound />,
      name: "Fill the server",
      says: (
        <>
          <B>{count || 0}</B> people come in at one time. The bots hear no join events. They connect
          again and read the new list.
        </>
      ),
      button: "Add people",
      off: !some(count, 1000),
      fields: (
        <>
          {fServer}
          {number("How many", count, setCount, 1000)}
        </>
      ),
      run: () => control("populate", { guild_id: g.id, count: Number(count) }),
    },
    {
      id: "message",
      group: "Messages",
      icon: <MessageSquare />,
      name: "Send a message",
      says: (
        <>
          {who} writes in <B>#{channel?.name}</B>.
        </>
      ),
      button: "Send",
      off: !text || !user || !channel,
      fields: (
        <>
          {fServer}
          {fPerson}
          {fChannel}
          {fText}
        </>
      ),
      run: () => say(1),
    },
    {
      id: "spam",
      group: "Messages",
      icon: <Repeat />,
      name: "Send many messages",
      says: (
        <>
          {who} writes the text <B>{many || 0}</B> times in <B>#{channel?.name}</B>. Use it to test
          a spam filter.
        </>
      ),
      button: "Send all",
      off: !text || !user || !channel || !some(many, 200),
      fields: (
        <>
          {fServer}
          {fPerson}
          {fChannel}
          {fText}
          {number("How many", many, setMany, 200)}
        </>
      ),
      run: () => say(Number(many)),
    },
    {
      id: "typing",
      group: "Messages",
      icon: <Ellipsis />,
      name: "Start typing",
      says: (
        <>
          {who} types in <B>#{channel?.name}</B>, and sends nothing.
        </>
      ),
      button: "Type",
      off: !user || !channel,
      fields: (
        <>
          {fServer}
          {fPerson}
          {fChannel}
        </>
      ),
      run: act("typing"),
    },
    {
      id: "buy",
      group: "Shop",
      icon: <ShoppingBag />,
      name: "Buy a product",
      says: sku ? (
        <>
          {who} buys <B>{sku.name}</B> of <B>{nameOf(sku.bot)}</B>
          {sku.guild ? (
            <>
              {" "}
              for <B>{g.name}</B>
            </>
          ) : (
            ""
          )}
          . No real money.
        </>
      ) : (
        <>
          Your bots sell nothing yet. Make a product in the{" "}
          {link("/developers#bots", "Developer Portal")}: open your bot, then Products.
        </>
      ),
      button: "Buy",
      off: !user || !sku,
      fields: sku && (
        <>
          {sku.guild && fServer}
          {fPerson}
          <Field label="Product">
            <Choice
              label="Product"
              value={sku.id}
              onChange={setSkuId}
              list={more.shop!.map((x) => ({ value: x.id, label: x.name }))}
            />
          </Field>
        </>
      ),
      run: () =>
        control("buy", {
          user_id: user!.id,
          sku_id: sku!.id,
          ...(sku!.guild ? { guild_id: g.id } : {}),
        }),
    },
    {
      id: "voice",
      group: "Voice and time",
      icon: <Volume2 />,
      name: "Join voice",
      says: room ? (
        <>
          {who} goes into the voice channel <B>{room.name}</B>.
        </>
      ) : (
        "This server has no voice channel."
      ),
      button: "Join voice",
      off: !user || !room,
      fields: (
        <>
          {fServer}
          {fPerson}
          {room && fRoom}
        </>
      ),
      run: act("voice", { channel_id: room?.id }),
    },
    {
      id: "hangup",
      group: "Voice and time",
      icon: <VolumeX />,
      name: "Leave voice",
      says: <>{who} leaves the voice channel.</>,
      button: "Leave voice",
      off: !user,
      fields: (
        <>
          {fServer}
          {fPerson}
        </>
      ),
      run: act("voice", { channel_id: null }),
    },
    {
      id: "clock",
      group: "Voice and time",
      icon: <Clock />,
      name: "Jump forward in time",
      says: (
        <>
          The clock of Discord jumps by <B>{JUMPS.find(([v]) => v === jump)![1]}</B>. Polls,
          invites, plans, threads and events that end in this time end now.
        </>
      ),
      button: "Jump",
      fields: (
        <Field label="How far">
          <Choice label="How far" value={jump} onChange={setJump} list={options(JUMPS)} />
        </Field>
      ),
      run: () => control("tick", { minutes: Number(jump) }),
    },
    {
      id: "error",
      group: "Discord has a problem",
      icon: <CircleAlert />,
      name: "Error",
      says: (
        <>
          {when}, it gets the error <B>{status}</B>, and Discord does nothing.
        </>
      ),
      button: "Turn on",
      danger: true,
      off: missing,
      fields: (
        <>
          <Field label="Error">
            <Choice label="Error" value={status} onChange={setStatus} list={options(ERRORS)} />
          </Field>
          {fRequest}
          {fBot}
        </>
      ),
      run: fail({ status: Number(status), ...(status === "429" ? { retry_after: 5 } : {}) }),
    },
    {
      id: "slow",
      group: "Discord has a problem",
      icon: <Timer />,
      name: "Slow answer",
      says: (
        <>
          {when}, the answer comes <B>{DELAYS.find(([v]) => v === delay)![1]}</B> late. A command
          must get its answer in 3 seconds.
        </>
      ),
      button: "Turn on",
      danger: true,
      off: missing,
      fields: (
        <>
          <Field label="How late">
            <Choice label="How late" value={delay} onChange={setDelay} list={options(DELAYS)} />
          </Field>
          {fRequest}
          {fBot}
        </>
      ),
      run: fail({ delay: Number(delay) }),
    },
    {
      id: "lost",
      group: "Discord has a problem",
      icon: <Unplug />,
      name: "Lost answer",
      says: <>{when}, Discord does it, but the bot hears nothing. Does your bot do it two times?</>,
      button: "Turn on",
      danger: true,
      off: missing,
      fields: (
        <>
          {fRequest}
          {fBot}
        </>
      ),
      run: fail({ lost: true }),
    },
    {
      id: "outage",
      group: "Discord has a problem",
      icon: <CloudOff />,
      name: "Server is down",
      says: (
        <>
          <B>{g.name}</B> is not available for all bots. You can still use it.
        </>
      ),
      button: "Take it down",
      danger: true,
      off: isDown,
      fields: (
        <>
          {fServer}
          <Field label="How long">
            <Choice label="How long" value={down} onChange={setDown} list={options(DOWN)} />
          </Field>
        </>
      ),
      run: () =>
        control("outage", { guild_id: g.id, seconds: down ? Number(down) : undefined }).then(load),
    },
    {
      id: "drop",
      group: "Discord has a problem",
      icon: <PlugZap />,
      name: "Connection drops",
      says: dropped ? (
        <>
          <B>{nameOf(dropped.id)}</B> loses its connection.{" "}
          {resume === "yes"
            ? "It can connect again and get what it missed."
            : "It must start again from zero."}
        </>
      ) : (
        "No bot is online."
      ),
      button: "Drop it",
      danger: true,
      off: !dropped,
      fields: (
        <>
          {online.length > 1 && (
            <Field label="Which bot">
              <Choice
                label="Which bot"
                value={dropped!.id}
                onChange={setBot}
                list={options(online.map((b): [string, string] => [b.id, nameOf(b.id)]))}
              />
            </Field>
          )}
          <Field label="After that">
            <Choice
              label="After that"
              value={resume}
              onChange={setResume}
              list={options([
                ["yes", "The bot can continue"],
                ["no", "The bot must start again"],
              ])}
            />
          </Field>
        </>
      ),
      run: () => control("disconnect", { app_id: dropped!.id, resumable: resume === "yes" }),
    },
  ];
  const a = LIST.find((x) => x.id === item) ?? LIST[0]!;
  const groups = [...new Set(LIST.map((x) => x.group))];
  const open = (id: string) => go(`simulate/${id}`);
  const since = last.id === a.id ? last.at : "";
  const after = since ? log.filter((e) => e.at >= since) : [];
  const press = async () => {
    setLast({ id: a.id, at: new Date().toISOString() });
    setBusy(true);
    try {
      await a.run();
    } catch {
      /* The page shows the error already. */
    } finally {
      setBusy(false);
    }
  };
  const trouble = [
    ...now.faults.map((f) => ({
      id: f.id,
      text: plain(f, f.app_id ? nameOf(f.app_id) : "a bot"),
      stop: () => control("fault/clear", { id: f.id }),
    })),
    ...now.outages.map((o) => ({
      id: o.guild_id,
      text: `${server.guilds.find((x) => x.id === o.guild_id)?.name} is down${o.until ? ` for ${Math.max(0, Math.ceil((o.until - Date.now()) / 1000))} seconds` : ""}`,
      stop: () => control("outage", { guild_id: o.guild_id, on: false }),
    })),
  ];

  return (
    <div className="grid items-start gap-6 md:grid-cols-[210px_minmax(0,1fr)]">
      <nav aria-label="Actions" className="max-md:hidden">
        {groups.map((n) => (
          <div key={n} className="mb-5">
            <h2 className="mb-1.5 px-2.5 text-xs font-semibold text-muted-foreground">{n}</h2>
            {LIST.filter((x) => x.group === n).map((x) => (
              <button
                key={x.id}
                type="button"
                aria-current={x === a ? "true" : undefined}
                onClick={() => open(x.id)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-muted-foreground hover:bg-white/5 hover:text-white [&_svg]:size-4 [&_svg]:shrink-0",
                  x === a && "bg-white/10 text-white",
                )}
              >
                {x.icon}
                {x.name}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="md:hidden">
        <Field label="What happens">
          <Combo
            label="What happens"
            value={[a.id]}
            onChange={(v) => open(v[0]!)}
            list={LIST.map((x) => ({ value: x.id, label: x.name, group: x.group }))}
          />
        </Field>
      </div>

      <div className="grid max-w-2xl min-w-0 gap-4">
        {!online.length && (
          <p
            role="status"
            className="flex items-center gap-3 rounded-lg border border-[#f0b232]/40 bg-[#f0b232]/10 px-4 py-3 text-sm"
          >
            <TriangleAlert className="size-4 shrink-0 text-[#f0b232]" />
            <span className="flex-1">No bot is online, so nobody reacts to this.</span>
            <Button asChild size="sm" variant="secondary">
              <a href="/developers#connect" className="text-foreground no-underline!">
                Connect a bot
              </a>
            </Button>
          </p>
        )}
        {trouble.length > 0 && (
          <section
            aria-label="Problems that are on"
            className="rounded-lg border border-[#f0545a]/40 bg-[#f0545a]/10 px-4 py-1.5"
          >
            {trouble.map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-1.5 text-sm">
                <CircleAlert className="size-4 shrink-0 text-[#f0545a]" />
                <span className="min-w-0 flex-1 break-words">{t.text}</span>
                <Button size="sm" variant="secondary" onClick={() => t.stop().then(load, () => {})}>
                  Stop
                </Button>
              </div>
            ))}
          </section>
        )}

        <form
          className="rounded-lg border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!a.off && !busy) {
              void press();
            }
          }}
        >
          <h2 className="text-lg font-semibold text-white">{a.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{a.says}</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">{a.fields}</div>
          <Button
            type="submit"
            className="mt-5"
            variant={a.danger ? "destructive" : "default"}
            disabled={a.off || busy}
          >
            {a.button}
          </Button>
        </form>

        <Card
          flush
          title="What happened"
          about={
            since
              ? "Since you pressed the button. The newest is on top."
              : "Press the button. Here you see what your bot hears, and what it does."
          }
          action={
            <Button asChild variant="ghost" size="sm">
              <a href="#log">Full log</a>
            </Button>
          }
        >
          {after.length > 0 ? (
            <ul className="max-h-96 overflow-y-auto">
              {after.slice(0, 60).map((e) => {
                const out = e.kind === "rest";
                return (
                  <li
                    key={e.n}
                    className="flex items-center gap-3 border-b border-border px-5 py-2 last:border-0"
                  >
                    <span className="flex w-24 shrink-0 items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">
                      {out ? (
                        <>
                          <ArrowUpFromLine /> Bot does
                        </>
                      ) : e.kind === "event" ? (
                        <>
                          <ArrowDownToLine /> Bot hears
                        </>
                      ) : (
                        <>
                          <PlugZap /> Bot
                        </>
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <Name e={e} />
                      {(e.skipped || e.made_up) && (
                        <small className="ml-2 text-xs text-muted-foreground">
                          {e.skipped ?? "on purpose"}
                        </small>
                      )}
                    </span>
                    <Result e={e} />
                    <time className="text-xs text-muted-foreground tabular-nums max-sm:hidden">
                      {clock(e.at)}
                    </time>
                  </li>
                );
              })}
            </ul>
          ) : since ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              {online.length ? (
                a.id === "error" || a.id === "slow" || a.id === "lost" ? (
                  <>
                    It is on. Now make your bot do it. For example:{" "}
                    <button
                      type="button"
                      className="font-medium text-[#8ea1ff] hover:underline"
                      onClick={() => open("message")}
                    >
                      send a message
                    </button>{" "}
                    that the bot answers.
                  </>
                ) : (
                  "Done. No bot heard or did anything yet."
                )
              ) : (
                "Done. No bot is online, so nothing came back."
              )}
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
