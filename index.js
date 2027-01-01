import {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder,
  PermissionFlagsBits,
  ActivityType,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  InteractionType,
} from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "fs";

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = "1587775566306869311"; // Identifiant de ton application[span_0](start_span)[span_0](end_span)[span_1](start_span)[span_1](end_span)
const OWNER_ID = "TON_IDENTIFIANT_DISCORD_ICI"; // Remplace par ton ID Discord
const STATUS_CHANNEL_ID = "ID_SALON_STATUT_BOT"; // Salon #statut-bot sur Comité Numérique ADS
const CONFIG_PATH = "./guild-config.json";

const STATUS_PRESETS = {
  on: {
    label: "En ligne",
    emoji: "🟢",
    color: 0x22c55e,
    description: "Tous les systèmes du Comité des Affaires Numériques sont opérationnels.",
    presenceStatus: "online",
    activityType: ActivityType.Watching,
    activityText: "Comité Numérique ADS",
  },
  maintenance: {
    label: "Maintenance",
    emoji: "🟠",
    color: 0xf59e0b,
    description: "Mise à jour ou intervention technique en cours. Certaines fonctions peuvent être ralenties.",
    presenceStatus: "idle",
    activityType: ActivityType.Playing,
    activityText: "Maintenance CAN",
  },
  offline: {
    label: "Hors ligne",
    emoji: "🔴",
    color: 0xef4444,
    description: "Le bot est actuellement indisponible ou arrêté.",
    presenceStatus: "dnd",
    activityType: ActivityType.Listening,
    activityText: "Hors ligne",
  },
};

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return {};
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}
function saveConfig(data) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2));
}

function formatVars(template, member) {
  return template
    .replaceAll("{user}", member.user.username)
    .replaceAll("{user_id}", member.id)
    .replaceAll("{mention}", `<@${member.id}>`)
    .replaceAll("{server}", member.guild.name)
    .replaceAll("{member_count}", String(member.guild.memberCount));
}

async function buildWelcomeLeaveCard({ mode, member, bgColor }) {
  const width = 900;
  const height = 300;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // Fond (bleu marine par défaut pour bienvenue, vert pour au revoir)
  ctx.fillStyle = bgColor || (mode === "welcome" ? "#0f294a" : "#14532d");
  ctx.fillRect(0, 0, width, height);

  // Bande décorative
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(0, 0, 14, height);

  // Avatar rond
  const avatarUrl = member.user.displayAvatarURL({ extension: "png", size: 256 });
  const avatar = await loadImage(avatarUrl);
  const cx = 165;
  const cy = 150;
  const r = 88;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(avatar, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  ctx.lineWidth = 6;
  ctx.strokeStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Textes
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 40px Sans";
  ctx.fillText(mode === "welcome" ? "BIENVENUE" : "AU REVOIR", 295, 110);

  ctx.font = "bold 32px Sans";
  ctx.fillText(member.user.username.slice(0, 24), 295, 162);

  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = "22px Sans";
  ctx.fillText(`ID : ${member.id} • Membre #${member.guild.memberCount}`, 295, 212);

  return canvas.toBuffer("image/png");
}

function buildStatusEmbed(mode, customDesc, autoMode) {
  const p = STATUS_PRESETS[mode];
  return new EmbedBuilder()
    .setTitle(`${p.emoji} Statut du bot : ${p.label}`)
    .setDescription(customDesc || p.description)
    .setColor(p.color)
    .addFields(
      { name: "Mode", value: mode.toUpperCase(), inline: true },
      { name: "Surveillance auto", value: autoMode ? "Activée" : "Désactivée", inline: true }
    )
    .setTimestamp()
    .setFooter({ text: "Comité des Affaires Numériques • ADS" });
}

const commands = [
  new SlashCommandBuilder()
    .setName("statutbot")
    .setDescription("Owner uniquement : change le statut du bot et le salon #statut-bot")
    .addStringOption((o) =>
      o
        .setName("etat")
        .setDescription("État du bot")
        .setRequired(true)
        .addChoices(
          { name: "En ligne (on)", value: "on" },
          { name: "Maintenance", value: "maintenance" },
          { name: "Hors ligne", value: "offline" }
        )
    )
    .addStringOption((o) =>
      o.setName("description").setDescription("Message court affiché dans #statut-bot").setRequired(false)
    )
    .addBooleanOption((o) =>
      o.setName("auto").setDescription("Surveillance automatique (bascule en maintenance si souci)").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("config-setup")
    .setDescription("Configure bienvenue / au revoir (style Dyno)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) => o.setName("salon_bienvenue").setDescription("Salon de bienvenue").setRequired(true))
    .addChannelOption((o) => o.setName("salon_aurevoir").setDescription("Salon d'au revoir").setRequired(true))
    .addStringOption((o) =>
      o
        .setName("message_bienvenue")
        .setDescription("Vars: {user} {user_id} {mention} {server} {member_count}")
        .setRequired(false)
    )
    .addStringOption((o) =>
      o
        .setName("message_aurevoir")
        .setDescription("Vars: {user} {user_id} {mention} {server} {member_count}")
        .setRequired(false)
    )
    .addStringOption((o) =>
      o.setName("couleur_bienvenue").setDescription("Hex (défaut: #0f294a bleu marine)").setRequired(false)
    )
    .addStringOption((o) =>
      o.setName("couleur_aurevoir").setDescription("Hex (défaut: #14532d vert)").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("reglement")
    .setDescription("Publie ou édite un règlement stylé avec le bot")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) => o.setName("salon").setDescription("Salon cible").setRequired(true))
    .addStringOption((o) => o.setName("titre").setDescription("Titre du règlement").setRequired(false))
    .addStringOption((o) =>
      o
        .setName("articles")
        .setDescription("Sépare chaque règle par un | (ex: Respect | Pas de spam | Tickets)")
        .setRequired(false)
    ),
].map((c) => c.toJSON());

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

let autoMonitorTimer = null;
let currentStatusState = { mode: "on", description: null, auto: true, messageId: null };

async function applyBotStatus(mode, customDesc, autoMode) {
  currentStatusState = { ...currentStatusState, mode, description: customDesc, auto: autoMode };
  const p = STATUS_PRESETS[mode];

  client.user.setPresence({
    status: p.presenceStatus,
    activities: [{ name: p.activityText, type: p.activityType }],
  });

  const channel = await client.channels.fetch(STATUS_CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) return;

  const embed = buildStatusEmbed(mode, customDesc, autoMode);
  if (currentStatusState.messageId) {
    const msg = await channel.messages.fetch(currentStatusState.messageId).catch(() => null);
    if (msg) {
      await msg.edit({ embeds: [embed] });
      return;
    }
  }
  const sent = await channel.send({ embeds: [embed] });
  currentStatusState.messageId = sent.id;
}

function startAutoMonitor() {
  if (autoMonitorTimer) clearInterval(autoMonitorTimer);
  autoMonitorTimer = setInterval(async () => {
    if (!currentStatusState.auto || currentStatusState.mode === "offline") return;
    const ping = client.ws.ping;
    if (ping < 0 || ping > 1500) {
      await applyBotStatus("maintenance", `Latence anormale détectée (${ping} ms).`, true);
    }
  }, 60_000);
}

client.once("ready", async () => {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  await applyBotStatus("on", null, true);
  startAutoMonitor();
  console.log(`Connecté en tant que ${client.user.tag}`);
});

client.on("guildMemberAdd", async (member) => {
  const cfg = loadConfig()[member.guild.id];
  if (!cfg?.welcomeChannelId) return;
  const ch = await member.guild.channels.fetch(cfg.welcomeChannelId).catch(() => null);
  if (!ch?.isTextBased()) return;

  const text = formatVars(
    cfg.welcomeMessage || "Bienvenue {mention} (`{user_id}`) sur **{server}** !",
    member
  );
  const buffer = await buildWelcomeLeaveCard({
    mode: "welcome",
    member,
    bgColor: cfg.welcomeColor || "#0f294a",
  });
  const file = new AttachmentBuilder(buffer, { name: "bienvenue.png" });
  await ch.send({ content: text, files: [file] });
});

client.on("guildMemberRemove", async (member) => {
  const cfg = loadConfig()[member.guild.id];
  if (!cfg?.leaveChannelId) return;
  const ch = await member.guild.channels.fetch(cfg.leaveChannelId).catch(() => null);
  if (!ch?.isTextBased()) return;

  const text = formatVars(
    cfg.leaveMessage || "Au revoir **{user}** (`{user_id}`).",
    member
  );
  const buffer = await buildWelcomeLeaveCard({
    mode: "leave",
    member,
    bgColor: cfg.leaveColor || "#14532d",
  });
  const file = new AttachmentBuilder(buffer, { name: "aurevoir.png" });
  await ch.send({ content: text, files: [file] });
});

client.on("interactionCreate", async (interaction) => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === "statutbot") {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: "Accès refusé : commande réservée au propriétaire.", ephemeral: true });
      }
      const etat = interaction.options.getString("etat", true);
      const description = interaction.options.getString("description") || null;
      const auto = interaction.options.getBoolean("auto") ?? currentStatusState.auto;

      await applyBotStatus(etat, description, auto);
      return interaction.reply({ content: `Statut mis à jour : **${etat}**.`, ephemeral: true });
    }

    if (interaction.commandName === "config-setup") {
      const cfgAll = loadConfig();
      const welcomeCh = interaction.options.getChannel("salon_bienvenue", true);
      const leaveCh = interaction.options.getChannel("salon_aurevoir", true);

      cfgAll[interaction.guildId] = {
        welcomeChannelId: welcomeCh.id,
        leaveChannelId: leaveCh.id,
        welcomeMessage: interaction.options.getString("message_bienvenue"),
        leaveMessage: interaction.options.getString("message_aurevoir"),
        welcomeColor: interaction.options.getString("couleur_bienvenue") || "#0f294a",
        leaveColor: interaction.options.getString("couleur_aurevoir") || "#14532d",
      };
      saveConfig(cfgAll);

      return interaction.reply({
        content: `Configuration enregistrée : bienvenue -> <#${welcomeCh.id}> (bleu marine), au revoir -> <#${leaveCh.id}> (vert).`,
        ephemeral: true,
      });
    }

    if (interaction.commandName === "reglement") {
      const salon = interaction.options.getChannel("salon", true);
      const titre = interaction.options.getString("titre") || "Règlement • Comité Numérique ADS";
      const rawArticles =
        interaction.options.getString("articles") ||
        "Respect mutuel et politesse|Pas de spam, pub sauvage ou liens malveillants|Respect des CGU Discord et de la loi|Ouverture d'un ticket pour toute demande ou litige";

      const lines = rawArticles
        .split("|")
        .map((s, i) => `**${i + 1}.** ${s.trim()}`)
        .join("\n\n");

      const embed = new EmbedBuilder()
        .setTitle(titre)
        .setDescription(lines)
        .setColor(0x1d4ed8)
        .setFooter({ text: "Comité des Affaires Numériques • En restant ici, tu acceptes ces règles" })
        .setTimestamp();

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("reglement_edit").setLabel("Modifier").setStyle(ButtonStyle.Secondary)
      );

      await salon.send({ embeds: [embed], components: [row] });
      return interaction.reply({ content: `Règlement publié dans <#${salon.id}>.`, ephemeral: true });
    }
  }

  if (interaction.isButton() && interaction.customId === "reglement_edit") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: "Permission manquante.", ephemeral: true });
    }
    const modal = new ModalBuilder().setCustomId("reglement_modal").setTitle("Modifier le règlement");
    const input = new TextInputBuilder()
      .setCustomId("articles_input")
      .setLabel("Articles (séparés par |)")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (interaction.type === InteractionType.ModalSubmit && interaction.customId === "reglement_modal") {
    const raw = interaction.fields.getTextInputValue("articles_input");
    const lines = raw
      .split("|")
      .map((s, i) => `**${i + 1}.** ${s.trim()}`)
      .join("\n\n");

    const updated = EmbedBuilder.from(interaction.message.embeds[0]).setDescription(lines).setTimestamp();
    await interaction.message.edit({ embeds: [updated] });
    return interaction.reply({ content: "Règlement mis à jour.", ephemeral: true });
  }
});

client.login(TOKEN);
