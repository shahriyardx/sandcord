import { Blocks, Check, Copy, KeyRound, Plus, ShieldCheck } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { asBot, control } from "./api.ts";
import { Activities, Lobbies, LoginCard, ShopCard } from "./apps.tsx";
import { FilePick } from "./controls.tsx";
import { EmojiImg } from "./extras.tsx";
import { LiveLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { Card, DataTable, day, DEVELOPER, made, Nothing, Setting, Shell, State, useRoute } from "./shell.tsx";
import { type Server, useStore } from "./store.ts";
import { ask, Avatar, CloseButton, confirm, Dialog, GuildIcon, openModal } from "./ui.tsx";

type Bot = Server["bots"][number];
export function Developers() {
  const { server } = useStore(), [id, item, go] = useRoute("bots"), page = DEVELOPER.find((p) => p.id === id) ?? DEVELOPER[0]!, bot = page.id === "bots" ? server?.bots.find((b) => b.id === item) : undefined;
  if (!server) return <div className="loading">Loading…</div>;
  if (bot) return <BotPage key={bot.id} bot={bot} server={server} />;
  const add = () => ask("New bot", [{ name: "name", label: "Name", required: true, max: 32 }], "Create", async (v) => { const a = await control("app", { name: v.name }); go(`bots/${a.id}`); setTimeout(() => showToken(a.token)); }, false, "A bot that connects with its own token shows up by itself. You need this only for a bot that has no token yet.");
  return (
    <Shell base="/developers" page={page} actions={page.id === "bots" ? <Button onClick={add}><Plus /> New bot</Button> : undefined}>
      {page.id === "connect" ? <Connect /> : page.id === "api" ? <Card flush title="API calls" about="The last 500. Select one to see the request and the answer."><LiveLog kinds={["rest", "gateway"]} /></Card> : (
        <Card flush title="Your bots" about="Select one to open its settings.">
          <DataTable rows={server.bots} id={(b) => b.id} find={(b) => `${server.users.find((u) => u.id === b.id)?.username} ${b.id}`} placeholder="Search by name or ID" open={(b) => go(`bots/${b.id}`)} empty={<Nothing title="No bot yet">Create one here, or start your own bot. It shows up when it connects.</Nothing>}
            columns={[
              { name: "Bot", sort: (b) => server.users.find((u) => u.id === b.id)!.username.toLowerCase(), cell: (b) => { const u = server.users.find((x) => x.id === b.id)!; return <span className="flex items-center gap-3"><Avatar user={u} size={36} /><span className="leading-tight"><b className="font-medium">{u.username}</b><small className="block font-mono text-xs text-muted-foreground">{b.id}</small></span></span>; } },
              { name: "Status", sort: (b) => Number(b.online), cell: (b) => <State on={b.online}>{b.online ? "Online" : "Offline"}</State> },
              { name: "Servers", sort: (b) => homes(server, b).length, cell: (b) => homes(server, b).length }, { name: "Commands", sort: (b) => b.commands.length, cell: (b) => b.commands.length },
              { name: "Created", sort: (b) => made(b.id), cell: (b) => <span className="text-muted-foreground">{day(made(b.id))}</span>, className: "max-md:hidden" }]}
            menu={(b) => [{ label: "Open", onClick: () => go(`bots/${b.id}`) }, { label: "Make a token", onClick: () => newToken(b.id) }, "-", { label: "Copy bot ID", onClick: () => copy(b.id) }]} /></Card>)}
    </Shell>
  );
}
const homes = (server: Server, b: Bot) => server.guilds.filter((g) => g.members.some((m) => m.user.id === b.id));
const newToken = async (id: string) => showToken((await control("app/token", { app_id: id })).token);
const showToken = (token: string) => openModal(
  <Dialog label="Bot token"><header><h2>Bot token</h2><CloseButton /></header>
    <div className="fields"><p>Copy it now. sandcord does not save it. It works only here, not on real Discord.</p><Code text={token} /></div></Dialog>);

/** A piece of code with a copy button. */
function Code({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <div className="overflow-hidden rounded-lg border border-border bg-field"><div className="flex items-center justify-between border-b border-border py-1 pr-1 pl-3 text-xs text-muted-foreground"><span>{label ?? "Text"}</span><Button variant="ghost" size="xs" onClick={() => { void copy(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? <Check /> : <Copy />}{done ? "Copied" : "Copy"}</Button></div><pre className="m-0 max-w-none overflow-x-auto rounded-none border-0 bg-transparent p-3 font-mono text-[13px]/6 break-all whitespace-pre-wrap">{text}</pre></div>;
}

const INTENTS = [[1 << 8, "Presence", "Status and activity of members."], [1 << 1, "Server members", "The member list, joins and leaves."], [1 << 15, "Message content", "The text of messages that do not mention the bot."]] as const;
function BotPage({ bot, server }: { bot: Bot; server: Server }) {
  const u = server.users.find((x) => x.id === bot.id)!, [name, setName] = useState(u.username), [url, setUrl] = useState(bot.interactions_endpoint_url ?? ""), here = homes(server, bot), away = server.guilds.filter((g) => !here.includes(g));
  const head = (
    <div className="mb-6 flex flex-wrap items-center gap-4"><Avatar user={u} size={56} status={bot.online ? "online" : "offline"} /><div className="min-w-0 flex-1"><h1 className="flex items-center gap-2.5 text-xl font-semibold text-white">{u.username}<Badge variant="outline" className={bot.online ? "text-[#7ddb9d]" : "text-muted-foreground"}>{bot.online ? "Online" : "Offline"}</Badge></h1><p className="mt-0.5 font-mono text-[13px] text-muted-foreground">{bot.id}</p></div>
      <Button variant="secondary" onClick={() => copy(bot.id)}><Copy /> Copy ID</Button><Button onClick={() => newToken(bot.id)}><KeyRound /> Make a token</Button></div>);
  const tab = (value: string, children: ReactNode) => <TabsContent value={value} className="grid gap-4">{children}</TabsContent>;
  return (
    <Shell base="/developers" page={DEVELOPER[0]!} trail={u.username} title={head}>
      <Tabs defaultValue="general" className="gap-5">
        <TabsList variant="line" className="w-full justify-start overflow-x-auto overflow-y-hidden border-b border-border">{[["general", "General"], ["servers", "Servers"], ["commands", "Commands"], ["emoji", "Emoji"], ["login", "OAuth2"], ["shop", "Shop"], ["games", "Activities"], ["log", "Log"]].map(([v, n]) => <TabsTrigger key={v} value={v!} className="flex-none px-3">{n}</TabsTrigger>)}</TabsList>
        {tab("general", <>
          <Card title="Identity"><div>
            <Setting title="Name" about="What people see in Discord."><Input className="w-64" aria-label="Name" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} /><Button disabled={!name || name === u.username} onClick={() => control("user", { user_id: bot.id, username: name })}>Save</Button></Setting>
            <Setting title="Picture" about="PNG, JPEG, GIF or WebP."><FilePick label="Picture" value="" onChange={(avatar) => { if (avatar) void control("user", { user_id: bot.id, avatar }); }} /></Setting></div></Card>
          <Card title="Token" about="You can use the real token of your bot. sandcord reads only the bot ID from it, and does not store it."><Button variant="secondary" onClick={() => newToken(bot.id)}><KeyRound /> Make a token for tests</Button></Card>
          <Card title="Privileged intents" about="If a bot asks for one that is off, it is refused with code 4014, as on real Discord.">{INTENTS.map(([bit, title, about]) => <Setting key={bit} title={title} about={about}><Switch aria-label={title} checked={!!(bot.privileged_intents & bit)} onCheckedChange={() => control("app/intents", { app_id: bot.id, privileged_intents: bot.privileged_intents ^ bit })} /></Setting>)}</Card>
          <Card title="Interactions endpoint" about="Only for a bot that is a web server and does not stay connected. Leave it empty for all other bots."><div>
            <Setting title="Address"><Input className="w-96 max-w-full" aria-label="Interactions endpoint URL" placeholder="http://localhost:3000/interactions" value={url} onChange={(e) => setUrl(e.target.value)} /><Button disabled={url === (bot.interactions_endpoint_url ?? "")} onClick={() => control("app/endpoint", { app_id: bot.id, url }).catch(() => {})}>Save</Button></Setting>
            <Setting title="Public key" about="Your bot checks our signature with it."><Button variant="secondary" onClick={() => copy(bot.public_key)}><ShieldCheck /> Copy public key</Button></Setting></div></Card>
          <Card title="Webhook events" about="Discord can also tell a web address about some events, for example when somebody adds the app."><WebhookEvents bot={bot} /></Card></>)}
        {tab("servers", <Card flush title="Servers" about="Where this bot is, and where it can go."><DataTable rows={[...here, ...away]} id={(g) => g.id} empty={<Nothing title="No server" />} columns={[
          { name: "Server", cell: (g) => <span className="flex items-center gap-3"><span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-primary text-[11px] text-white"><GuildIcon guild={g} size={32} /></span><b className="font-medium">{g.name}</b></span> }, { name: "Members", cell: (g) => g.members.length }, { name: "Bot", cell: (g) => <State on={here.includes(g)}>{here.includes(g) ? "Installed" : "Not installed"}</State> },
          { name: "", className: "text-right", cell: (g) => here.includes(g) ? <Button size="sm" variant="outline" onClick={() => confirm(`Remove ${u.username}`, `The bot leaves ${g.name}.`, "Remove", () => control("leave", { guild_id: g.id, user_id: bot.id }))}>Remove</Button> : <Button size="sm" onClick={() => control("join", { guild_id: g.id, user_id: bot.id })}>Install</Button> }]} /></Card>)}
        {tab("commands", <Card flush title="Commands" about="The commands that the bot has sent to Discord."><DataTable rows={bot.commands} id={(c) => c.id} find={(c) => `${c.name} ${c.description}`} placeholder="Search a command" empty={<Nothing title="No commands yet">The bot must send them to Discord first.</Nothing>} columns={[
          { name: "Name", sort: (c) => c.name, cell: (c) => <b className="font-mono text-[13px] font-medium">{c.type === 1 ? "/" : ""}{c.name}</b> }, { name: "Type", sort: (c) => c.type, cell: (c) => <Badge variant="secondary">{["", "Slash", "On a person", "On a message", "Activity"][c.type]}</Badge> }, { name: "Description", cell: (c) => <span className="text-muted-foreground">{c.description || "–"}</span>, className: "max-w-96 truncate" },
          { name: "Where", cell: (c) => c.guild_id ? server.guilds.find((g) => g.id === c.guild_id)?.name ?? "A deleted server" : "Everywhere" }]} menu={(c) => [{ label: "Copy command ID", onClick: () => copy(c.id) }]} /></Card>)}
        {tab("emoji", <AppEmoji id={bot.id} />)}
        {tab("login", <LoginCard bot={bot} />)}
        {tab("shop", <ShopCard bot={bot} server={server} />)}
        {tab("games", <><Card title="Activities" about="Apps that run inside a channel."><Activities app={bot.id} /></Card><Lobbies app={bot.id} /></>)}
        {tab("log", <Card flush title="What this bot does" about="Select a line to see its data."><LiveLog kinds={["event", "rest", "gateway"]} bot={bot.id} /></Card>)}
      </Tabs>
    </Shell>
  );
}

/** Emoji that belong to the bot. It can use them in all servers. */
function AppEmoji({ id }: { id: string }) {
  const base = `/applications/${id}/emojis`, [list, setList] = useState<any[]>([]), load = () => asBot(id, "GET", base).then((r) => setList(r.items), () => {});
  useEffect(() => { void load(); }, [id]);
  const add = () => ask("Add emoji", [{ name: "name", label: "Name", required: true, max: 32 }, { name: "image", label: "Picture, 256 KB or less", type: "file", required: true }], "Add", (v) => asBot(id, "POST", base, v).then(load));
  return <Card flush title="Emoji of this bot" about="The bot can use these in all servers." action={<Button size="sm" onClick={add}><Plus /> Add emoji</Button>}><DataTable rows={list} id={(e) => e.id} empty={<Nothing title="No emoji yet" />} columns={[
    { name: "Emoji", cell: (e) => <span className="flex items-center gap-3"><EmojiImg e={e} size={32} /><b className="font-medium">:{e.name}:</b></span> }, { name: "For your code", cell: (e) => <code className="bg-transparent p-0 text-xs text-muted-foreground">{`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`}</code> }]}
    menu={(e) => [{ label: "Copy for bot", onClick: () => copy(`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`) }, "-", { label: "Delete", danger: true, onClick: () => asBot(id, "DELETE", `${base}/${e.id}`).then(load) }]} /></Card>;
}

function Connect() {
  // sandcord needs a password on every address that is not this computer.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), url = location.origin.replace("localhost", "127.0.0.1") + (local ? "" : "/PASSWORD"), other = url !== "http://127.0.0.1:4500" ? `"${url}"` : "", home = "/path/to/sandcord/packages";
  const Step = ({ n, title, about, children }: { n: number; title: string; about: ReactNode; children?: ReactNode }) => <section className="relative grid gap-3 pb-8 pl-12 last:pb-0"><span className="absolute top-0 left-0 grid size-8 place-items-center rounded-full border border-border bg-secondary text-sm font-semibold">{n}</span><div><h3 className="pt-1 text-[15px] font-semibold text-white">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{about}</p></div>{children}</section>;
  /** Install, two lines, start. `why` says when to use the helper, for a library that can also do it by itself. */
  const helper = (install: [string, string][], code: string, label: string, start: string, why?: string) => <Card title={why ? "With the helper" : "Three steps"} about={why}><div>
    <Step n={1} title="Install the helper" about="Do this one time, in the folder of your bot. Put the path of your sandcord folder in place of /path/to/sandcord."><div className="grid gap-2">{install.map(([n, t]) => <Code key={n} label={n} text={t} />)}</div></Step>
    <Step n={2} title="Add two lines" about="Put them before the code that creates the bot."><Code label={label} text={code} /></Step>
    <Step n={3} title="Start your bot as always" about="It shows up on the Bots page when it connects."><Code label="Terminal" text={start} /></Step></div></Card>;
  const own = (label: string, code: string, start: string, more: ReactNode) => <Card title={<span className="flex items-center gap-2">Set the address <Badge>Recommended</Badge></span>} about="The library can use another address by itself, so there is nothing to install."><div className="grid gap-3">
    <Code label={label} text={code} /><Code label="Start your bot as always" text={start} />{more}</div></Card>;
  const py = [["uv", `uv add --editable ${home}/sandcord-python`], ["pip", `pip install -e ${home}/sandcord-python`]] as [string, string][], pyCode = `import sandcord\nsandcord.connect(${other})\n\n# your bot, with no other change`;
  return (
    <div className="grid max-w-4xl gap-4">
      {!local && <Card title="This sandcord has a password" about="Put it in place of PASSWORD in the code below." />}
      <Tabs defaultValue="hikari" className="gap-4">
        <TabsList><TabsTrigger value="hikari">hikari</TabsTrigger><TabsTrigger value="djs">discord.js</TabsTrigger><TabsTrigger value="dpy">discord.py</TabsTrigger><TabsTrigger value="other">Other</TabsTrigger></TabsList>
        <TabsContent value="hikari" className="grid gap-4">
          {own("main.py", `bot = hikari.GatewayBot(\n    token,\n    rest_url="${url}/api/v10",\n)`, "uv run main.py", <p>Remove the line to go back to real Discord. Pictures of people do not load this way, because hikari has no option for their address.</p>)}
          {helper(py, pyCode, "main.py", "uv run main.py", "Use it if your bot reads pictures, for example for a welcome card. It also blocks real Discord, so a mistake cannot reach it.")}</TabsContent>
        <TabsContent value="djs" className="grid gap-4">
          {own("index.js", `const client = new Client({\n  intents: [/* your intents */],\n  rest: { api: "${url}/api", cdn: "${url}/cdn" },\n});`, "node index.js", <p>Remove the line to go back to real Discord. Do you have a second file that sends your commands with <code>new REST()</code>? Give it the same address, or it talks to real Discord: <code>{`new REST({ api: "${url}/api" })`}</code></p>)}
          {helper([["npm", `npm install ${home}/sandcord-js`], ["Bun", `bun add ${home}/sandcord-js`]], `import { connect } from "sandcord";\nconnect(${other});\n\n// your bot, with no other change`, "index.js", "node index.js", "Use it if your bot plays or records sound in voice channels. It also blocks real Discord, so a mistake cannot reach it.")}</TabsContent>
        <TabsContent value="dpy">{helper(py, pyCode, "main.py: discord.py, py-cord, disnake, nextcord", "uv run main.py")}</TabsContent>
        <TabsContent value="other"><Card title="Addresses" about="Find the settings for these addresses in your library."><div className="grid gap-2"><Code label="API" text={`${url}/api/v10`} /><Code label="Gateway" text={`${url.replace("http", "ws")}/gateway`} /><Code label="Pictures" text={`${url}/cdn`} /></div></Card></TabsContent>
      </Tabs>
      <Card title={<span className="flex items-center gap-2"><Blocks className="size-4" /> Go back to real Discord</span>} about="With the address option: remove the line. With the helper: set SANDCORD=off, or remove the two lines." />
    </div>
  );
}

const EVENTS: [string, string][] = [["APPLICATION_AUTHORIZED", "Somebody adds the app"], ["APPLICATION_DEAUTHORIZED", "Somebody removes the login of the app"], ["ENTITLEMENT_CREATE", "Somebody buys something"], ["ENTITLEMENT_UPDATE", "A purchase changes"], ["ENTITLEMENT_DELETE", "A purchase is gone"], ["LOBBY_MESSAGE_CREATE", "A message in a game lobby"]];
function WebhookEvents({ bot }: { bot: Server["bots"][number] }) {
  const [url, setUrl] = useState(bot.event_webhooks_url ?? ""), save = (types: string[], to = bot.event_webhooks_url) => control("app/events", { app_id: bot.id, url: to || null, types }).catch(() => {});
  return <div><Setting title="Address" about="It must answer a signed ping with status 204."><Input className="w-96 max-w-full" aria-label="Webhook events URL" placeholder="http://localhost:3000/events" value={url} onChange={(e) => setUrl(e.target.value)} /><Button disabled={url === (bot.event_webhooks_url ?? "")} onClick={() => save(bot.event_webhooks_types, url)}>Save</Button></Setting>
    {EVENTS.map(([type, text]) => <Setting key={type} title={text} about={type}><Switch aria-label={text} checked={bot.event_webhooks_types.includes(type)} onCheckedChange={(on) => save(on ? [...bot.event_webhooks_types, type] : bot.event_webhooks_types.filter((x) => x !== type))} /></Setting>)}</div>;
}
