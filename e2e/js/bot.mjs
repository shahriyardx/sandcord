import { connect } from "fakecord";
import { Client, EmbedBuilder, Events, GatewayIntentBits as I } from "discord.js";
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
  if (message.content === "!card") {
    const picture = Buffer.from(await (await fetch(message.author.displayAvatarURL({ extension: "png" }))).arrayBuffer());
    await message.channel.send({ files: [{ attachment: picture, name: "card.png" }], embeds: [new EmbedBuilder().setTitle("Card").setImage("attachment://card.png")] });
    await message.author.send("hello in private");
    await message.guild.channels.create({ name: "made by bot", topic: "x" });
    await message.pin();
  }
  if (message.content !== "!kick alice") return;
  const alice = (await message.guild.members.fetch()).find((m) => m.user.username === "alice");
  await alice.kick().catch((e) => message.reply(`error ${e.code}`));
});
client.login(process.env.TOKEN);
