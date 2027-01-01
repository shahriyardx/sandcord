import { createReadStream } from "node:fs";
import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  StreamType,
  VoiceConnectionStatus,
} from "@discordjs/voice";
import {
  ActionRowBuilder,
  ApplicationCommandType,
  ApplicationRoleConnectionMetadataType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  ContainerBuilder,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  Events,
  GatewayIntentBits as I,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SKUType,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { connect } from "sandcord";

connect();

const client = new Client({ intents: Object.values(I).filter((x) => typeof x === "number") });
const heard = new Set();
for (const name of [
  "threadCreate",
  "threadMembersUpdate",
  "webhooksUpdate",
  "inviteCreate",
  "emojiCreate",
  "stickerCreate",
  "guildScheduledEventCreate",
  "autoModerationRuleCreate",
  "messagePollVoteAdd",
  "autoModerationActionExecution",
]) {
  client.on(name, () => heard.add(name));
}

async function extras(message) {
  const { guild, channel } = message;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const thread = await message.startThread({ name: "talk" });
  await thread.send("in thread");
  await thread.members.add(message.author.id);
  await thread.setArchived(true);
  const hook = await channel.createWebhook({ name: "hook" });
  const sent = await hook.send({ content: "by hook", username: "Robo" });
  await hook.editMessage(sent.id, "by hook 2");
  const invite = await channel.createInvite({ maxAge: 60, unique: true });
  if ((await guild.invites.fetch()).get(invite.code).uses !== 0) {
    throw new Error("invite");
  }
  const emoji = await guild.emojis.create({ attachment: png, name: "party" });
  await message.react(emoji);
  await guild.stickers.create({
    file: { attachment: png, name: "w.png" },
    name: "wave",
    tags: "x",
  });
  const forum = await guild.channels.create({
    name: "help",
    type: ChannelType.GuildForum,
    availableTags: [{ name: "bug" }],
  });
  const post = await forum.threads.create({
    name: "Broken",
    message: { content: "why" },
    appliedTags: [forum.availableTags[0].id],
  });
  if ((await post.fetchStarterMessage()).content !== "why") {
    throw new Error("post");
  }
  await guild.scheduledEvents.create({
    name: "Party",
    privacyLevel: 2,
    entityType: 3,
    scheduledStartTime: Date.now() + 3600_000,
    scheduledEndTime: Date.now() + 7200_000,
    entityMetadata: { location: "Park" },
  });
  await guild.autoModerationRules.create({
    name: "Words",
    eventType: 1,
    triggerType: 1,
    enabled: true,
    triggerMetadata: { keywordFilter: ["badword"] },
    actions: [{ type: 1 }],
  });
  await channel.send({
    poll: {
      question: { text: "Best?" },
      answers: [{ text: "A" }, { text: "B" }],
      duration: 1,
      allowMultiselect: false,
    },
  });
}

client.on(Events.ClientReady, async () => {
  await client.application.commands.set([
    new SlashCommandBuilder()
      .setName("panel")
      .setDescription("Shows a panel")
      .addStringOption((o) =>
        o.setName("topic").setDescription("x").setRequired(true).setAutocomplete(true),
      )
      .addUserOption((o) => o.setName("who").setDescription("x").setRequired(true)),
    new SlashCommandBuilder().setName("fancy").setDescription("New style components"),
    new ContextMenuCommandBuilder().setName("Info").setType(ApplicationCommandType.User),
  ]);
  console.log("READY");
});
client.on(Events.InteractionCreate, async (i) => {
  if (i.isAutocomplete()) {
    return i.respond([
      { name: i.options.getFocused().toUpperCase(), value: i.options.getFocused() },
    ]);
  }
  if (i.isUserContextMenuCommand()) {
    return i.reply(`info ${i.targetUser.username}`);
  }
  if (i.isChatInputCommand() && i.commandName === "fancy") {
    return i.reply({
      flags: MessageFlags.IsComponentsV2,
      components: [
        new ContainerBuilder()
          .setAccentColor(255)
          .addTextDisplayComponents((t) => t.setContent("fancy text")),
      ],
    });
  }
  if (i.isChatInputCommand()) {
    await i.deferReply();
    await i.editReply({
      content: `${i.options.getString("topic")} ${i.options.getMember("who").user.username}`,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("open").setLabel("Open").setStyle(ButtonStyle.Primary),
        ),
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("pick")
            .addOptions({ label: "A", value: "a" }, { label: "B", value: "b" }),
        ),
      ],
    });
    return i.followUp("followed");
  }
  if (i.isButton()) {
    return i.showModal(
      new ModalBuilder()
        .setCustomId("form")
        .setTitle("Form")
        .addLabelComponents(
          new LabelBuilder()
            .setLabel("Name")
            .setTextInputComponent(
              new TextInputBuilder().setCustomId("name").setStyle(TextInputStyle.Short),
            ),
          new LabelBuilder()
            .setLabel("Color")
            .setStringSelectMenuComponent(
              new StringSelectMenuBuilder()
                .setCustomId("color")
                .addOptions({ label: "Red", value: "red" }),
            ),
        ),
    );
  }
  if (i.isStringSelectMenu()) {
    return i.update(`picked ${i.values[0]}`);
  }
  if (i.isModalSubmit()) {
    return i.reply({
      content: `hi ${i.fields.getTextInputValue("name")} ${i.fields.getStringSelectValues("color")[0]}`,
      flags: MessageFlags.Ephemeral,
    });
  }
});
client.on(Events.GuildMemberAdd, async (member) => {
  const message = await member.guild.systemChannel.send(`Welcome ${member.user.username}!`);
  await message.react("👋");
  await member.roles.add(member.guild.roles.cache.find((r) => r.name === "Newbie"));
});
async function shop(message) {
  const { application } = client;
  const sku = (await application.fetchSKUs()).find(
    (x) => x.name === "VIP" && x.type === SKUType.Subscription,
  );
  const test = await application.entitlements.createTest({ sku, user: message.author });
  const mine = await application.entitlements.fetch({ user: message.author, cache: false });
  if (mine.size !== 1) {
    throw new Error(`${mine.size} entitlements`);
  }
  await application.entitlements.deleteTest(test);
  await application.editRoleConnectionMetadataRecords([
    {
      type: ApplicationRoleConnectionMetadataType.IntegerGreaterThanOrEqual,
      key: "wins",
      name: "Wins",
      description: "Games won",
    },
  ]);
  await message.channel.send({
    content: "shop ok",
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Premium).setSKUId(sku.id),
      ),
    ],
  });
}
client.on(Events.SubscriptionCreate, async (x) => {
  const sku = (await client.application.fetchSKUs()).get(x.skuIds[0]);
  const found = await client.application.subscriptions.fetch({ sku, user: x.userId });
  await client.guilds.cache
    .first()
    .systemChannel.send(
      `plan ${sku.name} ${found.size} ${["active", "ending", "inactive"][x.status]}`,
    );
});
client.on(Events.MessageCreate, async (message) => {
  if (message.content === "!shop") {
    await shop(message).catch((e) =>
      message.channel.send(`shop failed: ${e.stack}`.slice(0, 1900)),
    );
  }
  if (message.content === "!extras") {
    await message.channel.send(
      await extras(message).then(
        () => "extras ok",
        (e) => `extras failed: ${e.stack}`.slice(0, 1900),
      ),
    );
  }
  if (message.content === "!heard") {
    await message.channel.send(`heard ${heard.size} of 10: ${[...heard]}`);
  }
  if (message.content === "!sound") {
    const channel = message.member.voice.channel;
    const line = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
    });
    try {
      await entersState(line, VoiceConnectionStatus.Ready, 8000);
      const player = createAudioPlayer();
      line.subscribe(player);
      player.play(
        createAudioResource(createReadStream(new URL("../beep.ogg", import.meta.url)), {
          inputType: StreamType.OggOpus,
        }),
      );
      await entersState(player, AudioPlayerStatus.Playing, 5000);
      await entersState(player, AudioPlayerStatus.Idle, 5000);
      await message.channel.send("played");
      const packet = await new Promise((done) =>
        line.receiver.subscribe(message.author.id).once("data", done),
      );
      await message.channel.send(`you said ${packet}`);
    } catch (e) {
      await message.channel.send(`sound failed: ${e.stack}`);
    }
    line.destroy();
  }
  if (message.content === "!ping") {
    await message.reply("pong");
  }
  if (message.content === "!card") {
    const picture = Buffer.from(
      await (await fetch(message.author.displayAvatarURL({ extension: "png" }))).arrayBuffer(),
    );
    await message.channel.send({
      files: [{ attachment: picture, name: "card.png" }],
      embeds: [new EmbedBuilder().setTitle("Card").setImage("attachment://card.png")],
    });
    await message.author.send("hello in private");
    await message.guild.channels.create({ name: "made by bot", topic: "x" });
    await message.pin();
  }
  if (message.content !== "!kick alice") {
    return;
  }
  const alice = (await message.guild.members.fetch()).find((m) => m.user.username === "alice");
  await alice.kick().catch((e) => message.reply(`error ${e.code}`));
});
client.login(process.env.TOKEN);
