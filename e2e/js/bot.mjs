import { connect } from "fakecord";
import {
  ActionRowBuilder, ApplicationCommandType, ButtonBuilder, ButtonStyle, Client, ContainerBuilder, ContextMenuCommandBuilder, EmbedBuilder, Events, GatewayIntentBits as I,
  LabelBuilder, MessageFlags, ModalBuilder, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from "discord.js";
connect();

const client = new Client({ intents: [I.Guilds, I.GuildMembers, I.GuildMessages, I.MessageContent] });

client.on(Events.ClientReady, async () => {
  await client.application.commands.set([
    new SlashCommandBuilder().setName("panel").setDescription("Shows a panel")
      .addStringOption((o) => o.setName("topic").setDescription("x").setRequired(true).setAutocomplete(true)).addUserOption((o) => o.setName("who").setDescription("x").setRequired(true)),
    new SlashCommandBuilder().setName("fancy").setDescription("New style components"),
    new ContextMenuCommandBuilder().setName("Info").setType(ApplicationCommandType.User),
  ]);
  console.log("READY");
});
client.on(Events.InteractionCreate, async (i) => {
  if (i.isAutocomplete()) return i.respond([{ name: i.options.getFocused().toUpperCase(), value: i.options.getFocused() }]);
  if (i.isUserContextMenuCommand()) return i.reply(`info ${i.targetUser.username}`);
  if (i.isChatInputCommand() && i.commandName === "fancy")
    return i.reply({ flags: MessageFlags.IsComponentsV2, components: [new ContainerBuilder().setAccentColor(255).addTextDisplayComponents((t) => t.setContent("fancy text"))] });
  if (i.isChatInputCommand()) {
    await i.deferReply();
    await i.editReply({ content: `${i.options.getString("topic")} ${i.options.getMember("who").user.username}`, components: [
      new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("open").setLabel("Open").setStyle(ButtonStyle.Primary)),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("pick").addOptions({ label: "A", value: "a" }, { label: "B", value: "b" })),
    ] });
    return i.followUp("followed");
  }
  if (i.isButton()) return i.showModal(new ModalBuilder().setCustomId("form").setTitle("Form").addLabelComponents(
    new LabelBuilder().setLabel("Name").setTextInputComponent(new TextInputBuilder().setCustomId("name").setStyle(TextInputStyle.Short)),
    new LabelBuilder().setLabel("Color").setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId("color").addOptions({ label: "Red", value: "red" })),
  ));
  if (i.isStringSelectMenu()) return i.update(`picked ${i.values[0]}`);
  if (i.isModalSubmit()) return i.reply({ content: `hi ${i.fields.getTextInputValue("name")} ${i.fields.getStringSelectValues("color")[0]}`, flags: MessageFlags.Ephemeral });
});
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
