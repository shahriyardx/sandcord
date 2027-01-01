import { Blocks, Check, Copy } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { asBot, control } from "./api.ts";
import { Activities, Lobbies, ShopCard } from "./apps.tsx";
import { EmojiImg } from "./extras.tsx";
import { LiveLog } from "./log.tsx";
import { copy } from "./members.tsx";
import {
  APP,
  Apps,
  type Bot,
  BotUser,
  botUser,
  Information,
  Installation,
  OAuth2,
  Portal,
  TOP,
  WebhookPage,
} from "./portal.tsx";
import { Card, DataTable, Nothing, Sheet, State, useRoute } from "./shell.tsx";
import { type Server, useStore } from "./store.ts";
import { ask, CloseButton, confirm, Dialog, GuildIcon, openMenu, openModal } from "./ui.tsx";

export function Developers() {
  const { server } = useStore();
  const [id, item, go, part] = useRoute("bots");
  const page = TOP.find((p) => p.id === id) ?? TOP[0]!;
  const bot = page.id === "bots" ? server?.bots.find((b) => b.id === item) : undefined;
  if (!server) {
    return <div className="loading">Loading…</div>;
  }
  if (bot) {
    return <BotPage key={bot.id} bot={bot} server={server} part={part ?? "information"} />;
  }
  const add = () =>
    ask(
      "Create an application",
      [{ name: "name", label: "Name", required: true, max: 32 }],
      "Create",
      async (v) => {
        const a = await control("app", { name: v.name });
        go(`bots/${a.id}`);
        setTimeout(() => showToken(a.token));
      },
      false,
      "A bot that connects with its own token shows up by itself. You need this only for a bot that has no token yet.",
    );
  if (page.id === "connect") {
    return (
      <Portal
        here="connect"
        title="Connect a Bot"
        about="Point your bot to sandcord with one setting."
      >
        <Connect />
      </Portal>
    );
  }
  if (page.id === "api") {
    return (
      <Portal
        here="api"
        title="API Log"
        about="The last 500 calls of your bots. Select one to see the request and the answer."
      >
        <Sheet>
          <LiveLog kinds={["rest", "gateway"]} />
        </Sheet>
      </Portal>
    );
  }
  const menu = (b: Bot, e: React.MouseEvent) =>
    openMenu(e, [
      { label: "Open", onClick: () => go(`bots/${b.id}`) },
      { label: "Get a token", onClick: () => newToken(b.id) },
      "-",
      { label: "Copy application ID", onClick: () => copy(b.id) },
    ]);
  return (
    <Portal
      here="bots"
      title="Applications"
      about="Your bots in this sandcord. A bot that connects shows up here by itself."
      action={<Button onClick={add}>New Application</Button>}
    >
      {server.bots.length ? (
        <Apps server={server} menu={menu} />
      ) : (
        <Nothing title="No application yet">
          Create one here, or start your own bot. It shows up when it connects.
        </Nothing>
      )}
    </Portal>
  );
}
const homes = (server: Server, b: Bot) =>
  server.guilds.filter((g) => g.members.some((m) => m.user.id === b.id));
const newToken = async (id: string) =>
  showToken((await control("app/token", { app_id: id })).token);
const showToken = (token: string) =>
  openModal(
    <Dialog label="Bot token">
      <header>
        <h2>Bot token</h2>
        <CloseButton />
      </header>
      <div className="fields">
        <p>Copy it now. sandcord does not save it. It works only here, not on real Discord.</p>
        <Code text={token} />
      </div>
    </Dialog>,
  );

/** A piece of code with a copy button. */
function Code({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-field">
      <div className="flex items-center justify-between border-b border-border py-1 pr-1 pl-3 text-xs text-muted-foreground">
        <span>{label ?? "Text"}</span>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            void copy(text);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? <Check /> : <Copy />}
          {done ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="m-0 max-w-none overflow-x-auto rounded-none border-0 bg-transparent p-3 font-mono text-[13px]/6 break-all whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  );
}

const ABOUT: Record<string, string> = {
  information:
    "What should we call your creation? What amazing things does it do? What icon should represent it?",
  installation: "Choose how people install your app, and which scopes and permissions it asks for.",
  oauth2:
    "Let people log in to your website, or act for them. Add a redirect URI and pick your scopes.",
  bot: "Bring your app to life with a bot user. It can be part of the chat and talk with people.",
  webhooks: "Configure webhooks for your app to receive events via HTTP.",
  servers: "Put your bot in a server, or take it out.",
  commands: "The commands that your bot has sent.",
  log: "What this bot does, as it happens. Select a line to see its data.",
  activities: "Apps that run inside a channel.",
  products: "Things that people can buy in your app. No real money.",
};
function BotPage({ bot, server, part }: { bot: Bot; server: Server; part: string }) {
  const u = botUser(server, bot);
  const here = homes(server, bot);
  const away = server.guilds.filter((g) => !here.includes(g));
  const at = APP.find((n) => n.id === part) ?? APP[0]!;
  const pages: Record<string, () => ReactNode> = {
    information: () => <Information bot={bot} server={server} />,
    installation: () => <Installation bot={bot} />,
    oauth2: () => <OAuth2 bot={bot} />,
    bot: () => <BotUser bot={bot} server={server} token={() => newToken(bot.id)} />,
    emojis: () => <AppEmoji id={bot.id} />,
    webhooks: () => <WebhookPage bot={bot} />,
    servers: () => (
      <Sheet>
        <DataTable
          rows={[...here, ...away]}
          id={(g) => g.id}
          empty={<Nothing title="No server" />}
          columns={[
            {
              name: "Server",
              cell: (g) => (
                <span className="flex items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-primary text-[11px] text-white">
                    <GuildIcon guild={g} size={32} />
                  </span>
                  <b className="font-medium">{g.name}</b>
                </span>
              ),
            },
            { name: "Members", cell: (g) => g.members.length },
            {
              name: "Bot",
              cell: (g) => (
                <State on={here.includes(g)}>
                  {here.includes(g) ? "Installed" : "Not installed"}
                </State>
              ),
            },
            {
              name: "",
              className: "text-right",
              cell: (g) =>
                here.includes(g) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      confirm(`Remove ${u.username}`, `The bot leaves ${g.name}.`, "Remove", () =>
                        control("leave", { guild_id: g.id, user_id: bot.id }),
                      )
                    }
                  >
                    Remove
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => control("join", { guild_id: g.id, user_id: bot.id })}
                  >
                    Install
                  </Button>
                ),
            },
          ]}
        />
      </Sheet>
    ),
    commands: () => (
      <Sheet>
        <DataTable
          rows={bot.commands}
          id={(c) => c.id}
          find={(c) => `${c.name} ${c.description}`}
          placeholder="Search a command"
          empty={
            <Nothing title="No commands yet">The bot must send them to Discord first.</Nothing>
          }
          columns={[
            {
              name: "Name",
              sort: (c) => c.name,
              cell: (c) => (
                <b className="font-mono text-[13px] font-medium">
                  {c.type === 1 ? "/" : ""}
                  {c.name}
                </b>
              ),
            },
            {
              name: "Type",
              sort: (c) => c.type,
              cell: (c) => (
                <Badge variant="secondary">
                  {["", "Slash", "On a person", "On a message", "Activity"][c.type]}
                </Badge>
              ),
            },
            {
              name: "Description",
              cell: (c) => <span className="text-muted-foreground">{c.description || "–"}</span>,
              className: "max-w-96 truncate",
            },
            {
              name: "Where",
              cell: (c) =>
                c.guild_id
                  ? (server.guilds.find((g) => g.id === c.guild_id)?.name ?? "A deleted server")
                  : "Everywhere",
            },
          ]}
          menu={(c) => [{ label: "Copy command ID", onClick: () => copy(c.id) }]}
        />
      </Sheet>
    ),
    log: () => (
      <Sheet>
        <LiveLog kinds={["event", "rest", "gateway"]} bot={bot.id} />
      </Sheet>
    ),
    activities: () => (
      <div className="grid gap-4">
        <Card title="Running now">
          <Activities app={bot.id} />
        </Card>
        <Lobbies app={bot.id} />
      </div>
    ),
    products: () => (
      <div className="grid gap-4">
        <ShopCard bot={bot} server={server} />
      </div>
    ),
  };
  return (
    <Portal bot={bot} here={at.id} title={at.name} about={ABOUT[at.id]}>
      {pages[at.id]!()}
    </Portal>
  );
}

/** Emoji that belong to the bot. It can use them in all servers. */
function AppEmoji({ id }: { id: string }) {
  const base = `/applications/${id}/emojis`;
  const [list, setList] = useState<any[]>([]);
  const load = () =>
    asBot(id, "GET", base).then(
      (r) => setList(r.items),
      () => {},
    );
  useEffect(() => {
    void load();
  }, [id]);
  const add = () =>
    ask(
      "Add emoji",
      [
        { name: "name", label: "Name", required: true, max: 32 },
        { name: "image", label: "Picture, 256 KB or less", type: "file", required: true },
      ],
      "Add",
      (v) => asBot(id, "POST", base, v).then(load),
    );
  if (!list.length) {
    return (
      <div className="mx-auto mt-10 max-w-sm text-center">
        <b className="text-base text-white">0 Emojis Uploaded</b>
        <p className="mt-1 text-base text-muted-foreground">
          Get the party started by uploading an emoji. Up to 2,000 custom emojis can be uploaded by
          an app
        </p>
        <div className="mt-6 text-left text-[13px] text-muted-foreground">
          <b className="text-sm text-white">Upload Requirements</b>
          <ul className="mt-2 grid list-disc gap-1.5 pl-5">
            <li>File Type: JPEG, PNG, GIF, WEBP</li>
            <li>Max file size: 256 KB</li>
            <li>Recommended dimensions: 128 x 128</li>
            <li>
              Naming: Emoji names must be at least 2 characters long and can only contain
              alphanumeric characters and underscores
            </li>
          </ul>
        </div>
        <Button className="mt-6" onClick={add}>
          Upload Emoji
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className="mb-4 flex items-center">
        <span className="flex-1 text-sm text-muted-foreground">
          {list.length} of 2,000. The bot can use these in all servers.
        </span>
        <Button onClick={add}>Upload Emoji</Button>
      </div>
      <Sheet>
        <DataTable
          rows={list}
          id={(e) => e.id}
          empty={null}
          columns={[
            {
              name: "Emoji",
              cell: (e) => (
                <span className="flex items-center gap-3">
                  <EmojiImg e={e} size={32} />
                  <b className="font-medium">:{e.name}:</b>
                </span>
              ),
            },
            {
              name: "For your code",
              cell: (e) => (
                <code className="bg-transparent p-0 text-xs text-muted-foreground">{`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`}</code>
              ),
            },
          ]}
          menu={(e) => [
            {
              label: "Copy for bot",
              onClick: () => copy(`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`),
            },
            "-",
            {
              label: "Delete",
              danger: true,
              onClick: () => asBot(id, "DELETE", `${base}/${e.id}`).then(load),
            },
          ]}
        />
      </Sheet>
    </>
  );
}

function Connect() {
  // sandcord needs a password on every address that is not this computer.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const url = location.origin.replace("localhost", "127.0.0.1") + (local ? "" : "/PASSWORD");
  const other = url !== "http://127.0.0.1:4500" ? `"${url}"` : "";
  const lines = (about: string, code: [string, string][], more?: ReactNode) => (
    <Card title="Set the address" about={about}>
      <div className="grid gap-3">
        {code.map(([label, text]) => (
          <Code key={label} label={label} text={text} />
        ))}
        {more}
      </div>
    </Card>
  );
  const before =
    "Put these lines before the code that makes the bot. Then start your bot as always.";
  return (
    <div className="grid max-w-4xl gap-4">
      {!local && (
        <Card
          title="This sandcord has a password"
          about="Put it in place of PASSWORD in the code below."
        />
      )}
      <Tabs defaultValue="hikari" className="gap-4">
        <TabsList>
          {[
            ["hikari", "hikari"],
            ["djs", "discord.js"],
            ["dpy", "discord.py"],
            ["pycord", "py-cord"],
            ["forks", "disnake, nextcord"],
            ["voice", "Voice bots"],
            ["other", "Other"],
          ].map(([v, n]) => (
            <TabsTrigger key={v} value={v!}>
              {n}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="hikari">
          {lines("Then start your bot as always. It shows up under Applications.", [
            ["main.py", `bot = hikari.GatewayBot(\n    token,\n    rest_url="${url}/api/v10",\n)`],
            ["Only if your bot reads pictures", `hikari.urls.CDN_URL = "${url}/cdn"`],
          ])}
        </TabsContent>
        <TabsContent value="djs">
          {lines(
            "Then start your bot as always. It shows up under Applications.",
            [
              [
                "index.js",
                `const client = new Client({\n  intents: [/* your intents */],\n  rest: { api: "${url}/api", cdn: "${url}/cdn" },\n});`,
              ],
            ],
            <p>
              Do you have a second file that sends your commands with <code>new REST()</code>? Give
              it the same address, or it talks to real Discord:{" "}
              <code>{`new REST({ api: "${url}/api" })`}</code>
            </p>,
          )}
        </TabsContent>
        <TabsContent value="dpy">
          {lines(before, [
            [
              "main.py",
              `import discord, yarl\n\ndiscord.http.Route.BASE = "${url}/api/v10"\ndiscord.asset.Asset.BASE = "${url}/cdn"\ndiscord.gateway.DiscordWebSocket.DEFAULT_GATEWAY = yarl.URL("${url.replace("http", "ws")}/gateway")`,
            ],
          ])}
        </TabsContent>
        <TabsContent value="pycord">
          {lines(before, [
            [
              "main.py",
              `import discord\n\ndiscord.http.Route.API_BASE_URL = "${url}/api/v{API_VERSION}"\ndiscord.asset.Asset.BASE = "${url}/cdn"`,
            ],
          ])}
        </TabsContent>
        <TabsContent value="forks">
          {lines(
            before,
            ["disnake", "nextcord"].map((x) => [
              x,
              `import ${x}\n\n${x}.http.Route.BASE = "${url}/api/v10"\n${x}.asset.Asset.BASE = "${url}/cdn"`,
            ]),
          )}
        </TabsContent>
        <TabsContent value="voice">
          <Card
            title="Bots that play or record sound"
            about="Voice libraries want an encrypted line, and sandcord has none. The sandcord package has two lines that change this. They take the place of the address lines, and they also block real Discord."
          >
            <div className="grid gap-3">
              <Code label="discord.py: install" text="pip install sandcord" />
              <Code label="main.py" text={`import sandcord\nsandcord.connect(${other})`} />
              <Code label="discord.js: install" text="npm install --save-dev sandcord" />
              <Code
                label="index.js"
                text={`import { connect } from "sandcord";\nconnect(${other});`}
              />
            </div>
          </Card>
        </TabsContent>
        <TabsContent value="other">
          <Card title="Addresses" about="Find the settings for these addresses in your library.">
            <div className="grid gap-2">
              <Code label="API" text={`${url}/api/v10`} />
              <Code label="Gateway" text={`${url.replace("http", "ws")}/gateway`} />
              <Code label="Pictures" text={`${url}/cdn`} />
            </div>
          </Card>
        </TabsContent>
      </Tabs>
      <Card
        title={
          <span className="flex items-center gap-2">
            <Blocks className="size-4" /> Go back to real Discord
          </span>
        }
        about="Remove the lines. Your bot then talks to real Discord again."
      />
    </div>
  );
}
