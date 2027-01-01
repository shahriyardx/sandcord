import { BOT, setup, TOKEN } from "../helpers.ts";
import { run } from "./run.ts";

/** Sends the steps to a new sandcord, where the bot is an admin as on the real server. */
export async function onSandcord() {
  const s = setup();
  s.world.ensureApp(BOT);
  try {
    const role = s.world.createRole(s.guildId, "Admin", { permissions: "8" });
    s.world.setMemberRole(null, s.guildId, BOT, role.id, true);
    return await run(
      async (method, path, body) => {
        const r = await fetch(`${s.url}/api/v10${path}`, {
          method,
          body,
          headers: {
            authorization: `Bot ${TOKEN}`,
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
        });
        const text = await r.text();
        let json: unknown = text || null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          /* Not JSON. */
        }
        return { status: r.status, headers: r.headers, body: json };
      },
      { guild: s.guildId, me: BOT },
    );
  } finally {
    await s.stop();
  }
}
if (import.meta.main) {
  const all = await onSandcord();
  console.log(JSON.stringify(all, null, 1));
}
