// Reads a server from the real Discord, for "sandcord clone" and for the window. It only reads, with GET.
import { version } from "../package.json";
import { botIdFromToken, parseJson } from "./ids.ts";
import { P } from "./permissions.ts";
import { Stop } from "./stop.ts";

type Any = Record<string, any>;

/** The token that a person typed, or else the one from DISCORD_TOKEN. Empty if there is none. */
export const tokenFrom = (typed?: unknown, set = process.env.DISCORD_TOKEN ?? ""): string =>
  [typed, set]
    .map((t) => (typeof t === "string" ? t.trim().replace(/^Bot /, "") : ""))
    .find(Boolean) ?? "";

async function get(token: string, path: string): Promise<any> {
  const base = process.env.SANDCORD_DISCORD_URL ?? "https://discord.com"; // The tests put a sandcord here.
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${base}/api/v10${path}`, {
      headers: {
        authorization: `Bot ${token}`,
        "user-agent": `DiscordBot (https://sandcord.com, ${version})`,
      },
      signal: AbortSignal.timeout(30_000),
    }).catch(() => {
      throw new Stop("Discord does not answer. Are you online?");
    });
    const text = await r.text();
    let body: any = null;
    try {
      body = parseJson(text);
    } catch {
      /* A page in place of JSON. The status says enough. */
    }
    if (r.ok) {
      return body;
    }
    if (r.status === 429 && tries < 5) {
      await Bun.sleep(
        (Number(body?.retry_after ?? r.headers.get("retry-after")) || 1) * 1000 + 100,
      );
      continue;
    }
    if (r.status === 401) {
      throw new Stop(
        "Discord does not know this token. Give the token of a bot, from the Discord developer page.",
      );
    }
    if (path.includes("/members") && r.status === 403) {
      throw new Stop(
        'Discord does not give the list of members to this bot. Turn on "Server Members Intent" on the page "Bot" of your app: https://discord.com/developers/applications',
      );
    }
    if (r.status === 403 || r.status === 404) {
      throw new Stop("Your bot is not in this server. To see its servers: sandcord clone");
    }
    throw new Stop(`Discord said: ${body?.message ?? "Error"} (${r.status})`);
  }
}

/** All pages of a list. */
async function all(
  token: string,
  path: string,
  size: number,
  idOf: (x: Any) => string,
): Promise<Any[]> {
  const list: Any[] = [];
  for (;;) {
    const page: Any[] = await get(
      token,
      `${path}?limit=${size}${list.length ? `&after=${idOf(list.at(-1)!)}` : ""}`,
    );
    list.push(...page);
    if (page.length < size) {
      return list;
    }
  }
}

export const servers = (token: string) => all(token, "/users/@me/guilds", 200, (g) => g.id);
export async function readServer(
  token: string,
  id: string,
): Promise<{
  guild: Any;
  channels: Any[];
  members: Any[] /** Without this, Discord leaves out the channels that the bot cannot see. */;
  sees_all: boolean;
}> {
  const guild = await get(token, `/guilds/${id}`);
  const channels = await get(token, `/guilds/${id}/channels`);
  const members = await all(token, `/guilds/${id}/members`, 1000, (m) => m.user.id);
  const bot = botIdFromToken(token);
  const own: string[] = members.find((m) => m.user.id === bot)?.roles ?? [];
  return {
    guild,
    channels,
    members,
    sees_all:
      bot === guild.owner_id ||
      guild.roles.some(
        (r: Any) => (r.id === id || own.includes(r.id)) && BigInt(r.permissions) & P.ADMINISTRATOR,
      ),
  };
}
