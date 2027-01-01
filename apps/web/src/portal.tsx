// The developer pages. They have the same places and names as Discord's Developer Portal.
import {
  ArrowLeft,
  Cable,
  Check,
  Copy,
  ExternalLink,
  Grid2x2,
  ImageUp,
  LayoutGrid,
  ScrollText,
  Server as Servers,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { P } from "../../server/src/permissions.ts";
import { control } from "./api.ts";
import { loginAddress } from "./apps.tsx";
import { Choice, Combo, Tick } from "./controls.tsx";
import { copy } from "./members.tsx";
import { Box, Frame, Line, type Nav, NavGroups, NavList } from "./shell.tsx";
import { type Server, toast, useStore } from "./store.ts";
import { avatarUrl } from "./ui.tsx";

export type Bot = Server["bots"][number];
export const botUser = (server: Server, b: Bot) => server.users.find((u) => u.id === b.id)!;

// ---- The frame ----
export const TOP: Nav[] = [
  { id: "bots", name: "Applications", icon: LayoutGrid },
  { id: "connect", name: "Connect a Bot", icon: Cable },
  { id: "api", name: "API Log", icon: ScrollText },
];
export const APP: Nav[] = [
  { id: "information", name: "General Information", group: "Overview" },
  { id: "installation", name: "Installation", group: "Overview" },
  { id: "oauth2", name: "OAuth2", group: "Overview" },
  { id: "bot", name: "Bot", group: "Overview" },
  { id: "emojis", name: "Emojis", group: "Overview" },
  { id: "webhooks", name: "Webhooks", group: "Overview" },
  { id: "servers", name: "Servers", group: "Testing" },
  { id: "commands", name: "Commands", group: "Testing" },
  { id: "log", name: "Log", group: "Testing" },
  { id: "activities", name: "Activities", group: "Activities" },
  { id: "products", name: "Products", group: "Premium Apps" },
];
export function Portal({
  bot,
  here,
  title,
  about,
  action,
  children,
}: {
  bot?: Bot;
  here: string;
  title: string;
  about?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { server } = useStore();
  return (
    <Frame
      admin={false}
      here={here}
      title={title}
      about={about}
      action={action}
      trail={bot && botUser(server!, bot).username}
      nav={
        bot ? (
          <>
            <a
              href="#bots"
              className="mb-3 flex items-center gap-1.5 px-1 text-sm font-medium whitespace-nowrap text-foreground no-underline max-md:mb-0"
            >
              <ArrowLeft className="size-4" /> Applications
            </a>
            <Choice
              label="Application"
              className="mb-4 max-md:mb-0 max-md:w-44 max-md:shrink-0"
              value={bot.id}
              onChange={(id) => {
                if (id) {
                  location.hash = `bots/${id}/${here}`;
                }
              }}
              list={server!.bots.map((b) => ({
                value: b.id,
                label: botUser(server!, b).username,
                icon: (
                  <img src={avatarUrl(botUser(server!, b))} alt="" className="size-5 rounded" />
                ),
              }))}
            />
            <NavGroups list={APP} here={here} href={(id) => `#bots/${bot.id}/${id}`} />
          </>
        ) : (
          <NavList list={TOP} here={here} />
        )
      }
    >
      {children}
    </Frame>
  );
}

// ---- Parts ----
export const Field = ({
  label,
  about,
  children,
  className,
}: {
  label: string;
  about?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn("mt-5 first:mt-0", className)}>
    <h3 className="text-sm font-semibold text-white">{label}</h3>
    {about && <p className="mt-1 text-[13px] text-muted-foreground">{about}</p>}
    <div className="mt-2">{children}</div>
  </div>
);
/** A value that a person can only copy. The button is inside the field. */
export function CopyField({
  label,
  value,
  empty,
}: {
  label: string;
  value: string;
  empty?: string;
}) {
  const [done, setDone] = useState(false);
  return (
    <div className="relative">
      <Input
        readOnly
        aria-label={label}
        value={value}
        placeholder={empty}
        className="h-10 pr-12 font-mono text-[13px]"
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button
        size="icon-sm"
        className="absolute top-1.5 right-1.5"
        aria-label={`Copy ${label}`}
        title="Copy"
        disabled={!value}
        onClick={() => {
          void copy(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

/** Values that a person can change, with the bar for "save" and "reset". */
function useDraft<T extends object>(
  saved: T,
): [T, (more: Partial<T>) => void, (save: (v: T) => Promise<unknown>) => ReactNode] {
  const text = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(draft) !== text;
  // A change from outside, for example from the bot, shows only when nobody edits.
  const last = useRef(text);
  useEffect(() => {
    if (JSON.stringify(draft) === last.current) {
      setDraft(saved);
    }
    last.current = text;
  }, [text]);
  const bar = (save: (v: T) => Promise<unknown>) =>
    changed && (
      <div
        role="status"
        className="fixed bottom-5 z-10 flex w-[min(720px,calc(100vw-32px))] items-center gap-2 rounded-lg border border-border bg-popover p-2.5 pl-4 shadow-2xl max-md:left-4 md:left-[calc(50vw+116px)] md:-translate-x-1/2"
      >
        <span className="flex-1 text-sm font-medium">Careful — you have unsaved changes!</span>
        <Button variant="ghost" size="sm" className="h-8" onClick={() => setDraft(saved)}>
          Reset
        </Button>
        <Button
          variant="success"
          size="sm"
          className="h-8 px-3"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            save(draft)
              .then(
                () => toast("Saved."),
                () => {},
              )
              .finally(() => setBusy(false));
          }}
        >
          Save Changes
        </Button>
      </div>
    );
  return [draft, (more) => setDraft((d) => ({ ...d, ...more })), bar];
}
function Upload({
  label,
  value,
  onChange,
  className,
  children,
}: {
  label: string;
  value: string | null;
  onChange: (data: string) => void;
  className: string;
  children?: ReactNode;
}) {
  const file = useRef<HTMLInputElement>(null);
  const load = (f?: File) => {
    if (!f) {
      return;
    }
    const r = new FileReader();
    r.onload = () => onChange(String(r.result));
    r.readAsDataURL(f);
  };
  return (
    <button
      type="button"
      aria-label={`${label}: choose a picture`}
      className={cn(
        "group relative grid place-items-center overflow-hidden rounded-lg bg-field text-xs text-muted-foreground",
        !value && "border border-dashed border-input",
        className,
      )}
      onClick={() => file.current?.click()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        load(e.dataTransfer.files[0]);
      }}
    >
      {value ? (
        <>
          <img src={value} alt="" className="size-full object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/60 font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            Change
          </span>
        </>
      ) : (
        <span className="grid justify-items-center gap-1.5">
          <ImageUp className="size-5" />
          {children ?? "Drag or click to upload"}
        </span>
      )}
      <input
        ref={file}
        type="file"
        tabIndex={-1}
        aria-hidden
        hidden
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(e) => {
          load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </button>
  );
}
const Specs = ({ size, ratio }: { size: string; ratio: string }) => (
  <p className="mt-2 text-xs/5 text-muted-foreground">
    <b>Dimensions:</b> {size}
    <br />
    <b>Aspect Ratio:</b> {ratio}
    <br />
    <b>File Types:</b> PNG, GIF, JPG, WEBP
  </p>
);
const settings = (bot: Bot, more: object) => control("app/settings", { app_id: bot.id, ...more });

// ---- Permissions ----
type Right = [name: string, key: keyof typeof P];
export const RIGHTS: [string, Right[]][] = [
  [
    "General Permissions",
    [
      ["Administrator", "ADMINISTRATOR"],
      ["View Audit Log", "VIEW_AUDIT_LOG"],
      ["Manage Server", "MANAGE_GUILD"],
      ["Manage Roles", "MANAGE_ROLES"],
      ["Manage Channels", "MANAGE_CHANNELS"],
      ["Kick Members", "KICK_MEMBERS"],
      ["Ban Members", "BAN_MEMBERS"],
      ["Create Instant Invite", "CREATE_INSTANT_INVITE"],
      ["Change Nickname", "CHANGE_NICKNAME"],
      ["Manage Nicknames", "MANAGE_NICKNAMES"],
      ["Manage Expressions", "MANAGE_GUILD_EXPRESSIONS"],
      ["Create Expressions", "CREATE_GUILD_EXPRESSIONS"],
      ["Manage Webhooks", "MANAGE_WEBHOOKS"],
      ["View Channels", "VIEW_CHANNEL"],
      ["Manage Events", "MANAGE_EVENTS"],
      ["Create Events", "CREATE_EVENTS"],
      ["Moderate Members", "MODERATE_MEMBERS"],
      ["View Server Insights", "VIEW_GUILD_INSIGHTS"],
      ["View Server Subscription Insights", "VIEW_CREATOR_MONETIZATION_ANALYTICS"],
    ],
  ],
  [
    "Text Permissions",
    [
      ["Send Messages", "SEND_MESSAGES"],
      ["Create Public Threads", "CREATE_PUBLIC_THREADS"],
      ["Create Private Threads", "CREATE_PRIVATE_THREADS"],
      ["Send Messages in Threads", "SEND_MESSAGES_IN_THREADS"],
      ["Send TTS Messages", "SEND_TTS_MESSAGES"],
      ["Manage Messages", "MANAGE_MESSAGES"],
      ["Pin Messages", "PIN_MESSAGES"],
      ["Manage Threads", "MANAGE_THREADS"],
      ["Embed Links", "EMBED_LINKS"],
      ["Attach Files", "ATTACH_FILES"],
      ["Read Message History", "READ_MESSAGE_HISTORY"],
      ["Mention Everyone", "MENTION_EVERYONE"],
      ["Use External Emojis", "USE_EXTERNAL_EMOJIS"],
      ["Use External Stickers", "USE_EXTERNAL_STICKERS"],
      ["Add Reactions", "ADD_REACTIONS"],
      ["Use Slash Commands", "USE_APPLICATION_COMMANDS"],
      ["Use External Apps", "USE_EXTERNAL_APPS"],
      ["Create Polls", "SEND_POLLS"],
      ["Bypass Slowmode", "BYPASS_SLOWMODE"],
      ["Send Voice Messages", "SEND_VOICE_MESSAGES"],
    ],
  ],
  [
    "Voice Permissions",
    [
      ["Connect", "CONNECT"],
      ["Speak", "SPEAK"],
      ["Video", "STREAM"],
      ["Mute Members", "MUTE_MEMBERS"],
      ["Deafen Members", "DEAFEN_MEMBERS"],
      ["Move Members", "MOVE_MEMBERS"],
      ["Use Voice Activity", "USE_VAD"],
      ["Priority Speaker", "PRIORITY_SPEAKER"],
      ["Request To Speak", "REQUEST_TO_SPEAK"],
      ["Use Embedded Activities", "USE_EMBEDDED_ACTIVITIES"],
      ["Use Soundboard", "USE_SOUNDBOARD"],
      ["Use External Sounds", "USE_EXTERNAL_SOUNDS"],
      ["Set Voice Channel Status", "SET_VOICE_CHANNEL_STATUS"],
    ],
  ],
];
const ALL_RIGHTS = RIGHTS.flatMap(([, list]) => list);
const cols = "grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3";
const Permissions = ({ value, onChange }: { value: bigint; onChange: (v: bigint) => void }) => (
  <div className={cols}>
    {RIGHTS.map(([group, list]) => (
      <fieldset key={group} className="block border-0 p-0">
        <legend className="float-none mb-2.5 text-sm font-semibold text-white">{group}</legend>
        <div className="grid gap-2">
          {list.map(([name, key]) => (
            <Tick key={key} on={!!(value & P[key])} onChange={() => onChange(value ^ P[key])}>
              {name}
            </Tick>
          ))}
        </div>
      </fieldset>
    ))}
  </div>
);
const Well = ({ children }: { children: ReactNode }) => (
  <div className="rounded-md bg-muted/60 p-4 text-sm">{children}</div>
);

// ---- Pages of an app ----
export function Information({ bot, server }: { bot: Bot; server: Server }) {
  const u = botUser(server, bot);
  const [d, put, bar] = useDraft({
    name: u.username,
    avatar: "",
    description: bot.description,
    tags: bot.tags,
    endpoint: bot.interactions_endpoint_url ?? "",
    verify: bot.role_connections_verification_url ?? "",
  });
  const [tag, setTag] = useState("");
  const homes = server.guilds.filter((g) => g.members.some((m) => m.user.id === bot.id)).length;
  const save = async (v: typeof d) => {
    if (v.name !== u.username || v.avatar) {
      await control("user", {
        user_id: bot.id,
        username: v.name,
        ...(v.avatar ? { avatar: v.avatar } : {}),
      });
    }
    await settings(bot, {
      description: v.description,
      tags: v.tags,
      role_connections_verification_url: v.verify || null,
    });
    // This one can fail: sandcord calls the address first, as Discord does.
    if (v.endpoint !== (bot.interactions_endpoint_url ?? "")) {
      await control("app/endpoint", { app_id: bot.id, url: v.endpoint });
    }
    put({ avatar: "" });
  };
  const add = () => {
    const t = tag.trim();
    if (t && !d.tags.includes(t) && d.tags.length < 5) {
      put({ tags: [...d.tags, t] });
    }
    setTag("");
  };
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-8 max-md:grid-cols-1">
      <div>
        <h3 className="mb-2 text-sm font-semibold text-white">App Icon</h3>
        <Upload
          label="App icon"
          value={d.avatar || avatarUrl(u)}
          onChange={(avatar) => put({ avatar })}
          className="size-[120px]"
        />
        <Specs size="1024x1024" ratio="1:1" />
      </div>
      <div>
        <Field label="Name">
          <Input
            aria-label="Name"
            className="h-10"
            maxLength={32}
            value={d.name}
            onChange={(e) => put({ name: e.target.value })}
          />
        </Field>
        <Field
          label="Description (maximum 400 characters)"
          about="Your description will appear in the About Me section of your bot's profile."
        >
          <Textarea
            aria-label="Description"
            rows={4}
            maxLength={400}
            value={d.description}
            onChange={(e) => put({ description: e.target.value })}
          />
        </Field>
        <Field
          label="Tags (maximum 5)"
          about="Add up to 5 tags to describe the content and functionality of your application."
        >
          <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-field px-2 py-1.5">
            {d.tags.map((t) => (
              <span
                key={t}
                className="flex items-center gap-1 rounded bg-accent px-2 py-0.5 text-[13px]"
              >
                {t}
                <button
                  aria-label={`Remove ${t}`}
                  onClick={() => put({ tags: d.tags.filter((x) => x !== t) })}
                >
                  ×
                </button>
              </span>
            ))}
            {d.tags.length < 5 && (
              <input
                aria-label="Add a tag"
                className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none"
                maxLength={20}
                placeholder={d.tags.length ? "" : "Write a tag and press Enter"}
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                onBlur={add}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    add();
                  }
                  if (e.key === "Backspace" && !tag) {
                    put({ tags: d.tags.slice(0, -1) });
                  }
                }}
              />
            )}
          </div>
        </Field>
        <Field label="Application ID">
          <CopyField label="Application ID" value={bot.id} />
        </Field>
        <Field label="Public Key" about="Your app checks with it that a request comes from here.">
          <CopyField label="Public Key" value={bot.public_key} />
        </Field>
        <Field
          label="Install Count"
          about="The number of servers and people that have installed your application."
        >
          <p className="flex items-center gap-2 text-sm">
            <Servers className="size-4" /> {homes} {homes === 1 ? "Server" : "Servers"},{" "}
            {bot.user_installs.length} {bot.user_installs.length === 1 ? "Person" : "People"}
          </p>
        </Field>
        <Field
          label="Interactions Endpoint URL"
          about="You can optionally configure an interactions endpoint to receive interactions via HTTP POSTs rather than over Gateway with a bot user."
        >
          <Input
            aria-label="Interactions Endpoint URL"
            className="h-10"
            placeholder="http://localhost:3000/api/interactions"
            value={d.endpoint}
            onChange={(e) => put({ endpoint: e.target.value })}
          />
        </Field>
        <Field
          label="Linked Roles Verification URL"
          about="You can configure a verification URL to enable your application as a requirement in a server role's Links settings."
        >
          <Input
            aria-label="Linked Roles Verification URL"
            className="h-10"
            placeholder="http://localhost:3000/verify-user"
            value={d.verify}
            onChange={(e) => put({ verify: e.target.value })}
          />
        </Field>
        {bar(save)}
      </div>
    </div>
  );
}

export function Installation({ bot }: { bot: Bot }) {
  const [d, put, bar] = useDraft({
    scopes: bot.install_params?.scopes ?? ["bot", "applications.commands"],
    permissions: bot.install_params?.permissions ?? "0",
    ways: bot.ways,
  });
  const way = (id: string) => (on: boolean) =>
    put({ ways: on ? [...d.ways, id].sort() : d.ways.filter((x) => x !== id) });
  const link = `${location.origin}/oauth2/authorize?client_id=${bot.id}`;
  const bits = BigInt(d.permissions);
  return (
    <>
      <Box
        title="Installation Contexts"
        about="Choose where your app can be installed. You must have at least one. A command also needs the matching integration_types."
      >
        <div className="grid gap-3">
          <Tick
            on={d.ways.includes("1")}
            onChange={way("1")}
            hint="A person adds the app, and uses its commands in all servers and chats. Nobody else sees them."
          >
            User Install
          </Tick>
          <Tick
            on={d.ways.includes("0")}
            onChange={way("0")}
            hint="Somebody with the right Manage Server adds the app for all members."
          >
            Guild Install
          </Tick>
        </div>
      </Box>
      <Box
        title="Install Link"
        about="People add your app with this link. It uses the default settings below."
      >
        <CopyField label="Install Link" value={link} />
        <Button asChild variant="secondary" className="mt-3">
          <a href={link} target="_blank" rel="noreferrer">
            Open the link <ExternalLink />
          </a>
        </Button>
      </Box>
      {d.ways.includes("0") && (
        <Box
          title="Default Install Settings: Guild Install"
          about="Choose the default set of scopes and permissions your app will request."
        >
          <Field label="Scopes">
            <Combo
              label="Scopes"
              max={Infinity}
              value={d.scopes}
              onChange={(scopes) => put({ scopes })}
              list={["applications.commands", "bot"].map((s) => ({ value: s, label: s }))}
              placeholder="Select scopes"
            />
          </Field>
          {d.scopes.includes("bot") && (
            <Field label="Permissions">
              <Combo
                label="Permissions"
                max={Infinity}
                value={ALL_RIGHTS.filter(([, k]) => bits & P[k]).map(([, k]) => k)}
                onChange={(keys) =>
                  put({
                    permissions: keys
                      .reduce((sum, k) => sum | P[k as keyof typeof P], 0n)
                      .toString(),
                  })
                }
                list={ALL_RIGHTS.map(([name, k]) => ({ value: k, label: name }))}
                placeholder="Select permissions"
              />
            </Field>
          )}
        </Box>
      )}
      {bar(({ ways, ...install_params }) =>
        ways.length
          ? settings(bot, {
              install_params,
              integration_types_config: Object.fromEntries(
                ways.map((w) => [
                  w,
                  {
                    oauth2_install_params:
                      w === "1"
                        ? { scopes: ["applications.commands"], permissions: "0" }
                        : install_params,
                  },
                ]),
              ),
            })
          : (toast("Choose at least one place.", true), Promise.reject()),
      )}
    </>
  );
}

/** All scopes that sandcord knows and that make sense on this page, in the order of Discord. */
const SCOPES = [
  "identify",
  "email",
  "connections",
  "guilds",
  "guilds.join",
  "guilds.members.read",
  "gdm.join",
  "application_identities.write",
  "bot",
  "rpc",
  "rpc.notifications.read",
  "rpc.voice.read",
  "rpc.voice.write",
  "rpc.video.read",
  "rpc.video.write",
  "rpc.screenshare.read",
  "rpc.screenshare.write",
  "rpc.activities.write",
  "webhook.incoming",
  "messages.read",
  "applications.builds.read",
  "applications.commands",
  "applications.store.update",
  "applications.entitlements",
  "role_connections.write",
  "openid",
  "applications.commands.permissions.update",
];
export function OAuth2({ bot }: { bot: Bot }) {
  const [d, put, bar] = useDraft({ redirects: bot.redirect_uris });
  const [scopes, setScopes] = useState<string[]>([]);
  const [bits, setBits] = useState(0n);
  const [to, setTo] = useState("");
  const more = scopes.some((s) => s !== "bot" && s !== "applications.commands");
  const saved = bot.redirect_uris;
  const redirect = saved.includes(to) ? to : (saved[0] ?? "http://localhost:3000/callback");
  const address = scopes.length
    ? loginAddress(location.origin, bot.id, scopes, redirect, bits.toString())
    : "";
  return (
    <>
      <Box title="Client information">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Client ID">
            <CopyField label="Client ID" value={bot.id} />
          </Field>
          <Field label="Client Secret" className="sm:mt-0">
            <Input
              disabled
              aria-label="Client Secret"
              className="h-10"
              value=""
              placeholder="Any secret works here"
            />
          </Field>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          sandcord does not check the secret and does not save it, so your website can keep the one
          it has. Use <code>{location.origin}/api</code> in place of{" "}
          <code>https://discord.com/api</code>.
        </p>
        <div className="mt-4 border-t border-border pt-4">
          <Line
            title="Public Client"
            about="Turn this on for an app that cannot keep a secret, for example a game on a phone. It can then refresh a login without the secret."
          >
            <Switch
              aria-label="Public Client"
              checked={bot.public_client}
              onCheckedChange={(on) => void settings(bot, { public_client: on }).catch(() => {})}
            />
          </Line>
        </div>
      </Box>
      <Box
        title="Redirects"
        about="If you pass a URI in an OAuth request, it must exactly match one of the URIs you enter here. With no entry, sandcord accepts every http address."
      >
        {d.redirects.map((r, i) => (
          <div key={i} className="mb-2.5 flex items-center gap-2">
            <Input
              aria-label={`Redirect ${i + 1}`}
              className="h-10"
              autoFocus={!r}
              placeholder="http://localhost:3000/callback"
              value={r}
              onChange={(e) =>
                put({ redirects: d.redirects.map((x, n) => (n === i ? e.target.value : x)) })
              }
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove redirect ${i + 1}`}
              onClick={() => put({ redirects: d.redirects.filter((_, n) => n !== i) })}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {d.redirects.length < 10 && (
          <Button onClick={() => put({ redirects: [...d.redirects, ""] })}>
            {d.redirects.length ? "Add Another" : "Add Redirect"}
          </Button>
        )}
      </Box>
      <Box
        title="OAuth2 URL Generator"
        about="Generate an invite link for your application by picking the scopes and permissions it needs to function, then share the URL with others. These selections only build the URL and aren't saved to your application."
      >
        <Field label="Scopes">
          <Well>
            <div className={cols}>
              {SCOPES.map((s) => (
                <Tick
                  key={s}
                  on={scopes.includes(s)}
                  onChange={() =>
                    setScopes(scopes.includes(s) ? scopes.filter((x) => x !== s) : [...scopes, s])
                  }
                >
                  {s}
                </Tick>
              ))}
            </div>
          </Well>
        </Field>
        {scopes.includes("bot") && (
          <Field label="Bot Permissions">
            <Well>
              <Permissions value={bits} onChange={setBits} />
            </Well>
          </Field>
        )}
        {more &&
          (saved.length ? (
            <Field
              label="Select Redirect URL"
              about="The person goes back to this address after the login."
            >
              <Choice
                label="Redirect URL"
                value={redirect}
                onChange={setTo}
                list={saved.map((r) => ({ value: r, label: r }))}
              />
            </Field>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground">
              The address below goes back to <code>{redirect}</code>. Add a redirect above to use
              your own.
            </p>
          ))}
        <Field label="Generated URL">
          <CopyField
            label="Generated URL"
            value={address}
            empty="Please select at least one OAuth2 scope"
          />
        </Field>
        {address && (
          <Button asChild variant="secondary" className="mt-3">
            <a href={address} target="_blank" rel="noreferrer">
              Try it <ExternalLink />
            </a>
          </Button>
        )}
      </Box>
      {bot.role_metadata.length > 0 && (
        <Box
          title="Linked role data"
          about="Your app sent these fields. A server can use them in a linked role."
        >
          {bot.role_metadata.map((m) => (
            <Line key={m.key} title={m.name} about={m.description}>
              <code className="text-xs">{m.key}</code>
            </Line>
          ))}
        </Box>
      )}
      {bar((v) =>
        settings(bot, { redirect_uris: v.redirects.map((x) => x.trim()).filter(Boolean) }).then(
          () => put({ redirects: v.redirects.map((x) => x.trim()).filter(Boolean) }),
        ),
      )}
    </>
  );
}

const INTENTS: [number, string, string][] = [
  [1 << 8, "Presence Intent", "Required for your bot to receive Presence Update events."],
  [
    1 << 1,
    "Server Members Intent",
    "Required for your bot to receive events listed under GUILD_MEMBERS.",
  ],
  [
    1 << 15,
    "Message Content Intent",
    "Required for your bot to receive message content in most messages.",
  ],
];
export function BotUser({ bot, server, token }: { bot: Bot; server: Server; token: () => void }) {
  const u = botUser(server, bot);
  const banner = (u as { banner?: string | null }).banner;
  const [d, put, bar] = useDraft({ name: u.username, avatar: "", banner: "" });
  const [bits, setBits] = useState(0n);
  const row = "grid grid-cols-[150px_minmax(0,1fr)] gap-4 mb-7 max-md:grid-cols-1";
  return (
    <>
      <div className={row}>
        <div>
          <h3 className="text-sm font-semibold text-white">Icon</h3>
          <Specs size="1024x1024" ratio="1:1" />
        </div>
        <Upload
          label="Icon"
          value={d.avatar || avatarUrl(u)}
          onChange={(avatar) => put({ avatar })}
          className="size-[104px]"
        />
      </div>
      <div className={row}>
        <div>
          <h3 className="text-sm font-semibold text-white">Banner</h3>
          <Specs size="680x240" ratio="17:6" />
        </div>
        <Upload
          label="Banner"
          value={d.banner || (banner ? `/cdn/banners/${u.id}/${banner}.png` : null)}
          onChange={(b) => put({ banner: b })}
          className="h-[106px] w-[300px] max-w-full"
        />
      </div>
      <Field label="Username">
        <Input
          aria-label="Username"
          className="h-10"
          maxLength={32}
          value={d.name}
          onChange={(e) => put({ name: e.target.value })}
        />
      </Field>
      <Field
        label="Token"
        about="You can also use the real token of your bot: sandcord reads only the bot ID from it and does not store it. This button makes a token that works only here."
      >
        <Button onClick={token}>Get a Token</Button>
      </Field>
      <div className="mt-8 mb-8">
        <h2 className="text-lg font-semibold text-white">Privileged Gateway Intents</h2>
        <p className="mt-1.5 mb-4 text-sm text-muted-foreground">
          If your bot asks for one that is off, it is refused with code 4014, as on real Discord.
        </p>
        <div className="md:pl-3">
          {INTENTS.map(([bit, title, about]) => (
            <Line key={bit} title={title} about={about}>
              <Switch
                aria-label={title}
                checked={!!(bot.privileged_intents & bit)}
                onCheckedChange={() =>
                  control("app/intents", {
                    app_id: bot.id,
                    privileged_intents: bot.privileged_intents ^ bit,
                  })
                }
              />
            </Line>
          ))}
        </div>
      </div>
      <Box
        title="Bot Permissions"
        about="Need some help with bit math? Use the tool below to calculate the permissions integer for your bot based on the features it needs."
      >
        <Permissions value={bits} onChange={setBits} />
        <Field label="Permissions Integer">
          <CopyField label="Permissions Integer" value={bits.toString()} />
        </Field>
      </Box>
      {bar(async (v) => {
        await control("user", {
          user_id: bot.id,
          username: v.name,
          ...(v.avatar ? { avatar: v.avatar } : {}),
          ...(v.banner ? { banner: v.banner } : {}),
        });
        put({ avatar: "", banner: "" });
      })}
    </>
  );
}

const HOOKS: [string, [string, string][]][] = [
  [
    "Applications",
    [
      ["Application Authorized", "APPLICATION_AUTHORIZED"],
      ["Application Deauthorized", "APPLICATION_DEAUTHORIZED"],
    ],
  ],
  [
    "Entitlements",
    [
      ["Entitlement Create", "ENTITLEMENT_CREATE"],
      ["Entitlement Update", "ENTITLEMENT_UPDATE"],
      ["Entitlement Delete", "ENTITLEMENT_DELETE"],
    ],
  ],
  ["Lobbies", [["Lobby Message Create", "LOBBY_MESSAGE_CREATE"]]],
];
export function WebhookPage({ bot }: { bot: Bot }) {
  const [d, put, bar] = useDraft({
    url: bot.event_webhooks_url ?? "",
    types: bot.event_webhooks_types,
  });
  return (
    <>
      <Box
        title="Endpoint"
        about="Set an endpoint URL to receive webhooks. It must answer a signed ping with status 204."
      >
        <Field label="Endpoint URL">
          <Input
            aria-label="Endpoint URL"
            className="h-10"
            placeholder="http://localhost:3000/events"
            value={d.url}
            onChange={(e) => put({ url: e.target.value })}
          />
        </Field>
      </Box>
      <Box title="Events" about="Send specific events to your application.">
        {HOOKS.map(([group, list]) => (
          <Field key={group} label={group}>
            <div className="grid gap-2.5 text-sm">
              {list.map(([name, type]) => (
                <Tick
                  key={type}
                  on={d.types.includes(type)}
                  onChange={(on) =>
                    put({ types: on ? [...d.types, type] : d.types.filter((x) => x !== type) })
                  }
                >
                  {name}
                </Tick>
              ))}
            </div>
          </Field>
        ))}
      </Box>
      {bar((v) => control("app/events", { app_id: bot.id, url: v.url || null, types: v.types }))}
    </>
  );
}

// ---- All apps ----
export function Apps({
  server,
  menu,
}: {
  server: Server;
  menu: (b: Bot, e: React.MouseEvent) => void;
}) {
  const keep = (k: string, v: string) => {
    try {
      localStorage.setItem(`sandcord.${k}`, v);
    } catch {
      /* The browser can block this. */
    }
  };
  const read = (k: string) => {
    try {
      return localStorage.getItem(`sandcord.${k}`);
    } catch {
      return null;
    }
  };
  const [by, setBy] = useState(read("apps.sort") ?? "date");
  const [big, setBig] = useState(read("apps.big") === "1");
  const name = (b: Bot) => botUser(server, b).username.toLowerCase();
  const list = [...server.bots].sort((a, b) =>
    by === "name" ? name(a).localeCompare(name(b)) : BigInt(a.id) < BigInt(b.id) ? 1 : -1,
  );
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <span>Sort By:</span>
        <Choice
          label="Sort by"
          className="w-40"
          value={by}
          onChange={(v) => {
            setBy(v);
            keep("apps.sort", v);
          }}
          list={[
            { value: "date", label: "Date Created" },
            { value: "name", label: "Name" },
          ]}
        />
        <span className="flex-1" />
        <div className="flex gap-1" role="group" aria-label="Size">
          {(
            [
              [false, "Small", LayoutGrid],
              [true, "Large", Grid2x2],
            ] as const
          ).map(([v, label, Icon]) => (
            <Button
              key={label}
              variant={big === v ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={big === v}
              onClick={() => {
                setBig(v);
                keep("apps.big", v ? "1" : "");
              }}
            >
              <Icon /> {label}
            </Button>
          ))}
        </div>
      </div>
      <h2 className="mb-3 text-base font-semibold text-white">My Applications</h2>
      <ul
        className={cn(
          "grid gap-3",
          big
            ? "grid-cols-[repeat(auto-fill,minmax(180px,1fr))]"
            : "grid-cols-[repeat(auto-fill,minmax(112px,1fr))]",
        )}
      >
        {list.map((b) => {
          const u = botUser(server, b);
          return (
            <li key={b.id}>
              <a
                href={`#bots/${b.id}`}
                onContextMenu={(e) => menu(b, e)}
                title={b.id}
                className="block rounded-lg border border-border bg-card p-2 text-center text-foreground no-underline transition-transform hover:-translate-y-0.5 hover:bg-accent hover:no-underline"
              >
                <span className="relative block">
                  <img
                    src={avatarUrl(u)}
                    alt=""
                    className="aspect-square w-full rounded-md object-cover"
                  />
                  <i
                    title={b.online ? "Online" : "Offline"}
                    className={cn(
                      "absolute right-1.5 bottom-1.5 size-3 rounded-full ring-3 ring-card",
                      b.online ? "bg-[#45a366]" : "bg-[#80848e]",
                    )}
                  />
                </span>
                <b className="mt-2 block truncate text-[13px] font-medium">{u.username}</b>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}
