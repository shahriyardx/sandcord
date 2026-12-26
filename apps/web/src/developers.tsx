import { Copy, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { asBot, control } from "./api.ts";
import { Activities, Lobbies, LoginCard, ShopCard } from "./apps.tsx";
import { EmojiImg } from "./extras.tsx";
import { LiveLog } from "./log.tsx";
import { copy } from "./members.tsx";
import { Card, Shell } from "./shell.tsx";
import { type Server, useStore } from "./store.ts";
import { ask, Avatar, confirm, Dialog, Input, openModal } from "./ui.tsx";

export function Developers() {
  const { server } = useStore(), [tab, setTab] = useState("Bots"), [id, setId] = useState<string | null>(null);
  if (!server) return <div className="loading">Loading…</div>;
  const bot = server.bots.find((b) => b.id === id) ?? server.bots[0];
  return (
    <Shell here="/developers" tabs={["Bots", "Connect your bot", "API log"]} tab={tab} setTab={setTab}>
      {tab === "Connect your bot" ? <Connect /> : tab === "API log" ? <LiveLog kinds={["rest", "gateway"]} /> : <>
        <div className="row">
          {server.bots.map((b) => { const u = server.users.find((x) => x.id === b.id)!; return <button key={b.id} className={b === bot ? "choice on" : "choice"} onClick={() => setId(b.id)}><Avatar user={u} status={b.online ? "online" : "offline"} /> {u.username}</button>; })}
          <button className="button" onClick={() => ask("New bot", [{ name: "name", label: "Name", required: true, max: 32 }], "Create", async (v) => { const a = await control("app", { name: v.name }); setId(a.id); setTimeout(() => showToken(a.token)); })}><Plus size={16} /> New bot</button>
        </div>
        {bot ? <Bot key={bot.id} bot={bot} server={server} /> : <p>No bot yet. Create one here, or start your own bot: fakecord adds it when it connects.</p>}
      </>}
    </Shell>
  );
}

const showToken = (token: string) => openModal(
  <Dialog label="Bot token"><header><h2>Bot token</h2></header>
    <div className="fields"><p>Copy it now. fakecord does not save it. It works only here, not on real Discord.</p><pre>{token}</pre></div>
    <footer><button className="button" onClick={() => copy(token)}><Copy size={16} /> Copy</button></footer></Dialog>);

function Bot({ bot, server }: { bot: Server["bots"][number]; server: Server }) {
  const u = server.users.find((x) => x.id === bot.id)!, [name, setName] = useState(u.username), [url, setUrl] = useState(bot.interactions_endpoint_url ?? ""), away = server.guilds.filter((g) => !g.members.some((m) => m.user.id === bot.id)), here = server.guilds.filter((g) => !away.includes(g));
  const intent = (bit: number, label: string, hint: string) => <label className="check"><input type="checkbox" checked={!!(bot.privileged_intents & bit)} onChange={() => control("app/intents", { app_id: bot.id, privileged_intents: bot.privileged_intents ^ bit })} /><span>{label}<small>{hint}</small></span></label>;
  return (
    <div className="cards">
      <Card title="Identity">
        <Input field={{ name: "n", label: "Name", max: 32 }} value={name} onChange={setName} />
        <Input field={{ name: "a", label: "Picture", type: "file" }} value="" onChange={(avatar) => control("user", { user_id: bot.id, avatar })} />
        <div className="row"><button className="button" disabled={!name || name === u.username} onClick={() => control("user", { user_id: bot.id, username: name })}>Save</button><button className="button gray" onClick={() => copy(bot.id)}>Copy ID</button></div>
      </Card>
      <Card title="Token">
        <p>You can use the real token of your bot. fakecord reads only the bot ID from it. Or make a token for tests here.</p>
        <button className="button" onClick={async () => showToken((await control("app/token", { app_id: bot.id })).token)}>Make a token</button>
      </Card>
      <Card title="Privileged intents">
        {intent(1 << 8, "Presence", "Status and activity of members")}{intent(1 << 1, "Server members", "Member list, joins and leaves")}{intent(1 << 15, "Message content", "Text of messages that do not mention the bot")}
        <p>If a bot asks for an intent that is off, it is refused with code 4014, as on real Discord.</p>
      </Card>
      <Card title="Servers">
        {here.map((g) => <div key={g.id} className="person"><span><b>{g.name}</b></span><button className="button gray" onClick={() => confirm(`Remove ${u.username}`, `The bot leaves ${g.name}.`, "Remove", () => control("leave", { guild_id: g.id, user_id: bot.id }))}>Remove</button></div>)}
        {away.map((g) => <div key={g.id} className="person"><span><b>{g.name}</b></span><button className="button" onClick={() => control("join", { guild_id: g.id, user_id: bot.id })}>Add</button></div>)}
      </Card>
      <Card title={`Commands (${bot.commands.length})`}>
        {bot.commands.length ? <ul className="plainlist">{bot.commands.map((c) => <li key={c.id}><b>{c.type === 1 ? "/" : ""}{c.name}</b> <small>{c.type === 1 ? c.description : c.type === 2 ? "on a person" : c.type === 3 ? "on a message" : "activity"}{c.guild_id && ` • only in ${server.guilds.find((g) => g.id === c.guild_id)?.name}`}</small></li>)}</ul> : <p>This bot has no commands yet. It must send them to Discord first.</p>}
      </Card>
      <AppEmoji id={bot.id} />
      <ShopCard bot={bot} server={server} />
      <LoginCard bot={bot} />
      <Card title="Activities"><Activities app={bot.id} /></Card>
      <Lobbies app={bot.id} />
      <Card title="Commands by web address">
        <p>Only for bots that are a web server and do not stay connected. Leave it empty for all other bots.</p>
        <Input field={{ name: "url", label: "Interactions endpoint URL", placeholder: "http://localhost:3000/interactions" }} value={url} onChange={setUrl} />
        <div className="row"><button className="button" disabled={url === (bot.interactions_endpoint_url ?? "")} onClick={() => control("app/endpoint", { app_id: bot.id, url }).catch(() => {})}>Save</button><button className="button gray" onClick={() => copy(bot.public_key)}>Copy public key</button></div>
      </Card>
      <Card title="What this bot does"><LiveLog kinds={["rest", "event", "gateway"]} bot={bot.id} /></Card>
    </div>
  );
}

/** Emoji that belong to the bot. It can use them in all servers. */
function AppEmoji({ id }: { id: string }) {
  const base = `/applications/${id}/emojis`, [list, setList] = useState<any[]>([]), load = () => asBot(id, "GET", base).then((r) => setList(r.items), () => {});
  useEffect(() => { void load(); }, [id]);
  return <Card title={`Emoji of this bot (${list.length})`}><p>The bot can use these in all servers.</p>
    {list.map((e) => <div key={e.id} className="person"><EmojiImg e={e} size={32} /><span><b>:{e.name}:</b></span><button className="button gray" onClick={() => copy(`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`)}>Copy for bot</button><button className="button red" onClick={() => asBot(id, "DELETE", `${base}/${e.id}`).then(load, () => {})}>Delete</button></div>)}
    <button className="button gray" onClick={() => ask("Add emoji", [{ name: "name", label: "Name", required: true, max: 32 }, { name: "image", label: "Picture, 256 KB or less", type: "file" }], "Add", (v) => asBot(id, "POST", base, v).then(load))}><Plus size={16} /> Add emoji</button></Card>;
}

function Connect() {
  // fakecord needs a password on every address that is not this computer.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), url = location.origin.replace("localhost", "127.0.0.1") + (local ? "" : "/PASSWORD"), other = url !== "http://127.0.0.1:4500" ? `"${url}"` : "";
  const snippets: [string, string, string][] = [
    ["Python: discord.py, py-cord, disnake, nextcord and hikari", `import fakecord\nfakecord.connect(${other})\n\n# your bot, with no other change`, "Start it as always, for example: uv run main.py"],
    ["JavaScript and TypeScript: discord.js", `import { connect } from "fakecord";\nconnect(${other});\n\n// your bot, with no other change`, "Start it as always, for example: node bot.js or bun bot.ts"],
    ["Any other language or library", `API address:      ${url}/api/v10\nGateway address:  ${url.replace("http", "ws")}/gateway\nPictures address: ${url}/cdn`, "Find the settings for these addresses in your library."],
  ];
  return <div className="cards">
    <Card title="Install the helper"><p>Do this one time, in the folder of your bot. Put the path of your fakecord folder in place of /path/to/fakecord.</p><pre>{"Python:     uv add --editable /path/to/fakecord/packages/fakecord-python\nPython:     pip install -e /path/to/fakecord/packages/fakecord-python\nJavaScript: npm install /path/to/fakecord/packages/fakecord-js\nBun:        bun add /path/to/fakecord/packages/fakecord-js"}</pre>{!local && <p>In the code below, put your fakecord password in place of PASSWORD.</p>}</Card>
    {snippets.map(([title, code, note]) => <Card key={title} title={title}><pre>{code}</pre><div className="row"><button className="button gray" onClick={() => copy(code)}><Copy size={16} /> Copy</button></div><p>{note}</p></Card>)}
    <Card title="Go back to real Discord"><p>Set FAKECORD=off, or remove the two lines. While fakecord is on, your bot cannot reach real Discord.</p></Card></div>;
}
