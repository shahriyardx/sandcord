// A bot with no helper: discord.js itself gets the address of sandcord.
import { Client, GatewayIntentBits as I } from "discord.js";

const url = process.env.SANDCORD_URL;
const client = new Client({
  intents: [I.Guilds, I.GuildMessages, I.MessageContent],
  rest: { api: `${url}/api`, cdn: `${url}/cdn` },
});
client.on("messageCreate", async (m) => {
  if (m.content !== "!ping") {
    return;
  }
  const picture = await fetch(m.author.displayAvatarURL({ extension: "png" }));
  await m.reply(`pong ${picture.status}`);
});
client.login(process.env.TOKEN);
