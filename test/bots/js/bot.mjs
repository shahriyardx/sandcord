import { connect } from "fakecord";
import { Client, Events, GatewayIntentBits as I } from "discord.js";
connect();

const client = new Client({ intents: [I.Guilds, I.GuildMembers, I.GuildMessages, I.MessageContent] });

client.on(Events.ClientReady, () => console.log("READY"));
client.on(Events.GuildMemberAdd, async (member) => {
  const message = await member.guild.systemChannel.send(`Welcome ${member.user.username}!`);
  await message.react("👋");
  await member.roles.add(member.guild.roles.cache.find((r) => r.name === "Newbie"));
});
client.on(Events.MessageCreate, async (message) => {
  if (message.content === "!ping") await message.reply("pong");
  if (message.content !== "!kick alice") return;
  const alice = (await message.guild.members.fetch()).find((m) => m.user.username === "alice");
  await alice.kick().catch((e) => message.reply(`error ${e.code}`));
});
client.login(process.env.TOKEN);
