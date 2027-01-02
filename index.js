require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Events,
  ActivityType,
  PermissionsBitField,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  InteractionType,
  AttachmentBuilder,
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const OWNER_ID = '1175747408097968188';
const STATUS_CHANNEL_ID = process.env.STATUS_CHANNEL_ID || 'ID_SALON_STATUT_BOT';
const DB_PATH = path.join(__dirname, 'config.json');

let config = {
  maintenance: false,
  statusMonitor: {
    mode: 'on',
    description: null,
    auto: true,
    messageId: null
  },
  guilds: {}
};

function loadConfig() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        config = {
          maintenance: Boolean(parsed.maintenance),
          statusMonitor: {
            mode: parsed.statusMonitor?.mode || 'on',
            description: parsed.statusMonitor?.description || null,
            auto: parsed.statusMonitor?.auto !== undefined ? Boolean(parsed.statusMonitor.auto) : true,
            messageId: parsed.statusMonitor?.messageId || null
          },
          guilds: parsed.guilds && typeof parsed.guilds === 'object' ? parsed.guilds : {}
        };
      }
    }
  } catch (err) {
    console.error('Erreur chargement config.json:', err);
  }
}

function saveConfig() {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(config, null, 2));
  } catch (err) {
    console.error('Erreur sauvegarde config.json:', err);
  }
}

function getGuildConfig(guildId) {
  if (!config.guilds[guildId]) {
    config.guilds[guildId] = {
      lang: 'fr',
      level: 3,
      raidLevel: 3,
      scamEnabled: true,
      antiEveryone: true,
      honeypotChannelId: null,
      logChannelId: null,
      welcomeChannelId: null,
      leaveChannelId: null,
      welcomeMessage: null,
      leaveMessage: null,
      welcomeColor: '#0f294a',
      leaveColor: '#14532d'
    };
    saveConfig();
  }
  return config.guilds[guildId];
}

loadConfig();

const MESSAGES = {
  fr: {
    maintenanceReply: '🛠️ **assistant-can** est actuellement en maintenance. Réessaie plus tard.',
    ownerOnly: '❌ Seul le propriétaire du bot peut utiliser cette commande.',
    maintOn: '🛠️ Mode maintenance **ACTIVÉ** globalement. Toutes les autres commandes sont bloquées (sauf `/maintenance off`).',
    maintOff: '✅ Mode maintenance **DÉSACTIVÉ**. Le bot est de nouveau opérationnel.',
    langUpdated: (lang) => `🌐 Langue du serveur définie sur **Français** (${lang}).`,
    setupTitle: '🛡️ Configuration de sécurité — assistant-can',
    setupDesc:
      'Merci d’avoir ajouté **assistant-can** (Comité des Affaires Numériques).\n\n' +
      '**1.** Choisis ton **niveau de sécurité (1 à 6)**.\n' +
      '**2.** Clique sur **Créer le salon piège** pour bannir automatiquement ceux qui écrivent dedans.',
    selectPlaceholder: 'Choisir le niveau de sécurité (1 à 6)',
    honeypotBtn: 'Créer le salon piège (Anti-Bot)',
    honeypotTopic: 'Salon piège anti-bot géré par assistant-can. Écrire ici entraîne un bannissement automatique.',
    honeypotTitle: '⚠️ NE PAS ÉCRIRE ICI (PIÈGE ANTI-BOT)',
    honeypotDesc:
      'Ce salon sert à identifier et bannir automatiquement les **bots de raid / spam**.\n' +
      '**Si vous êtes humain, n’écrivez rien ici**, sinon vous serez **banni automatiquement**.',
    scamWarn: (user) => `🛡️ ${user}, ton message a été supprimé (lien d’arnaque / phishing détecté).`,
    everyone1: (user) => `⚠️ ${user}, merci d’arrêter d’utiliser \`@everyone\` ou \`@here\`. Prochaine infraction = **mute**.`,
    everyone2: (user) => `🔇 ${user} a été **mute 10 minutes** pour récidive \`@everyone\` / \`@here\`. Prochaine infraction = **exclusion**.`,
    everyone3: (tag) => `👢 **${tag}** a été **exclu** après 3 tentatives de \`@everyone\` / \`@here\`.`
  },
  en: {
    maintenanceReply: '🛠️ **assistant-can** is currently under maintenance. Please try again later.',
    ownerOnly: '❌ Only the bot owner can use this command.',
    maintOn: '🛠️ Global maintenance mode **ENABLED**. All other commands are blocked (except `/maintenance off`).',
    maintOff: '✅ Global maintenance mode **DISABLED**. The bot is operational again.',
    langUpdated: (lang) => `🌐 Server language set to **English** (${lang}).`,
    setupTitle: '🛡️ Security Setup — assistant-can',
    setupDesc:
      'Thanks for adding **assistant-can** (Comité des Affaires Numériques).\n\n' +
      '**1.** Select your **security level (1 to 6)**.\n' +
      '**2.** Click **Create Honeypot Channel** to auto-ban anyone who posts in it.',
    selectPlaceholder: 'Choose security level (1 to 6)',
    honeypotBtn: 'Create Honeypot Channel (Anti-Bot)',
    honeypotTopic: 'Anti-bot honeypot channel managed by assistant-can. Posting here triggers an automatic ban.',
    honeypotTitle: '⚠️ DO NOT POST HERE (ANTI-BOT TRAP)',
    honeypotDesc:
      'This channel detects and auto-bans **raid / spam bots**.\n' +
      '**If you are human, do not send any message here**, or you will be **banned automatically**.',
    scamWarn: (user) => `🛡️ ${user}, your message was deleted (scam / phishing link detected).`,
    everyone1: (user) => `⚠️ ${user}, please stop using \`@everyone\` or \`@here\`. Next strike = **mute**.`,
    everyone2: (user) => `🔇 ${user} has been **muted for 10 minutes** for repeating \`@everyone\` / \`@here\`. Next strike = **kick**.`,
    everyone3: (tag) => `👢 **${tag}** has been **kicked** after 3 \`@everyone\` / \`@here\` offenses.`
  }
};

function t(guildId) {
  const lang = guildId ? getGuildConfig(guildId).lang : 'fr';
  return MESSAGES[lang] || MESSAGES.fr;
}

const STATUS_PRESETS = {
  on: {
    label: 'En ligne',
    emoji: '🟢',
    color: 0x22c55e,
    description: 'Tous les systèmes du Comité des Affaires Numériques sont opérationnels.',
    presenceStatus: 'online',
    activityType: ActivityType.Watching,
    activityText: 'Protège les serveurs | CAN'
  },
  maintenance: {
    label: 'Maintenance',
    emoji: '🟠',
    color: 0xf59e0b,
    description: 'Mise à jour ou intervention technique en cours. Certaines fonctions peuvent être ralenties.',
    presenceStatus: 'idle',
    activityType: ActivityType.Playing,
    activityText: 'Maintenance | CAN'
  },
  offline: {
    label: 'Hors ligne',
    emoji: '🔴',
    color: 0xef4444,
    description: 'Le bot est actuellement indisponible ou arrêté.',
    presenceStatus: 'dnd',
    activityType: ActivityType.Listening,
    activityText: 'Hors ligne | CAN'
  }
};

function formatVars(template, member) {
  return template
    .replaceAll('{user}', member.user.username)
    .replaceAll('{user_id}', member.id)
    .replaceAll('{mention}', `<@${member.id}>`)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{member_count}', String(member.guild.memberCount));
}

async function buildWelcomeLeaveCard({ mode, member, bgColor }) {
  const width = 900;
  const height = 300;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor || (mode === 'welcome' ? '#0f294a' : '#14532d');
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 0, 14, height);

  const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 256 });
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
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px Sans';
  ctx.fillText(mode === 'welcome' ? 'BIENVENUE' : 'AU REVOIR', 295, 110);

  ctx.font = 'bold 32px Sans';
  ctx.fillText(member.user.username.slice(0, 24), 295, 162);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '22px Sans';
  ctx.fillText(`ID : ${member.id} • Membre #${member.guild.memberCount}`, 295, 212);

  return canvas.toBuffer('image/png');
}

function buildStatusEmbed(mode, customDesc, autoMode) {
  const p = STATUS_PRESETS[mode] || STATUS_PRESETS.on;
  return new EmbedBuilder()
    .setTitle(`${p.emoji} Statut du bot : ${p.label}`)
    .setDescription(customDesc || p.description)
    .setColor(p.color)
    .addFields(
      { name: 'Mode', value: mode.toUpperCase(), inline: true },
      { name: 'Surveillance auto', value: autoMode ? 'Activée' : 'Désactivée', inline: true }
    )
    .setTimestamp()
    .setFooter({ text: 'Comité des Affaires Numériques • ADS' });
}

const everyoneStrikes = new Map();
const recentJoins = new Map();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

let autoMonitorTimer = null;

async function applyBotStatus(mode, customDesc, autoMode) {
  const preset = STATUS_PRESETS[mode] || STATUS_PRESETS.on;
  config.statusMonitor.mode = mode;
  config.statusMonitor.description = customDesc ?? null;
  config.statusMonitor.auto = autoMode;

  if (mode === 'maintenance') {
    config.maintenance = true;
  } else if (mode === 'on') {
    config.maintenance = false;
  }
  saveConfig();

  if (client.user) {
    client.user.setPresence({
      status: preset.presenceStatus,
      activities: [{ name: preset.activityText, type: preset.activityType }]
    });
  }

  if (STATUS_CHANNEL_ID && STATUS_CHANNEL_ID !== 'ID_SALON_STATUT_BOT') {
    const channel = await client.channels.fetch(STATUS_CHANNEL_ID).catch(() => null);
    if (channel && channel.isTextBased()) {
      const embed = buildStatusEmbed(mode, customDesc, autoMode);
      if (config.statusMonitor.messageId) {
        const msg = await channel.messages.fetch(config.statusMonitor.messageId).catch(() => null);
        if (msg) {
          await msg.edit({ embeds: [embed] }).catch(() => {});
          return;
        }
      }
      const sent = await channel.send({ embeds: [embed] }).catch(() => null);
      if (sent) {
        config.statusMonitor.messageId = sent.id;
        saveConfig();
      }
    }
  }
}

function startAutoMonitor() {
  if (autoMonitorTimer) clearInterval(autoMonitorTimer);
  autoMonitorTimer = setInterval(async () => {
    if (!config.statusMonitor.auto || config.statusMonitor.mode === 'offline') return;
    const ping = client.ws.ping;
    if (ping < 0 || ping > 1500) {
      await applyBotStatus('maintenance', `Latence anormale détectée (${ping} ms).`, true);
    }
  }, 60_000);
}

const commands = [
  new SlashCommandBuilder()
    .setName('maintenance')
    .setDescription('Owner only: enable or disable global bot maintenance.')
    .setDescriptionLocalizations({ fr: 'Owner uniquement : active ou coupe la maintenance globale.' })
    .addStringOption(opt =>
      opt
        .setName('state')
        .setNameLocalizations({ fr: 'etat' })
        .setDescription('Turn maintenance on or off')
        .setDescriptionLocalizations({ fr: 'Activer ou désactiver la maintenance' })
        .setRequired(true)
        .addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' }
        )
    ),
  new SlashCommandBuilder()
    .setName('language')
    .setNameLocalizations({ fr: 'langue' })
    .setDescription('Switch bot language between French and English.')
    .setDescriptionLocalizations({ fr: 'Change la langue du bot entre Français et Anglais.' })
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
    .addStringOption(opt =>
      opt
        .setName('locale')
        .setNameLocalizations({ fr: 'choix' })
        .setDescription('fr or en')
        .setDescriptionLocalizations({ fr: 'fr ou en' })
        .setRequired(true)
        .addChoices(
          { name: 'Français (fr)', value: 'fr' },
          { name: 'English (en)', value: 'en' }
        )
    ),
  new SlashCommandBuilder()
    .setName('status')
    .setDescription('Show bot status and security settings.')
    .setDescriptionLocalizations({ fr: 'Affiche le statut et les réglages de sécurité.' }),
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Open the security setup wizard (levels 1-6 + honeypot).')
    .setDescriptionLocalizations({ fr: 'Lance l’assistant de sécurité (niveaux 1-6 + salon piège).' })
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('level')
    .setNameLocalizations({ fr: 'niveau' })
    .setDescription('Set security and anti-raid levels (1 to 6).')
    .setDescriptionLocalizations({ fr: 'Définit les niveaux sécurité et anti-raid (1 à 6).' })
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
    .addIntegerOption(opt =>
      opt.setName('security').setNameLocalizations({ fr: 'securite' }).setDescription('1-6').setMinValue(1).setMaxValue(6).setRequired(true)
    )
    .addIntegerOption(opt =>
      opt.setName('raid').setDescription('1-6').setMinValue(1).setMaxValue(6).setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('honeypot')
    .setDescription('Create the anti-bot honeypot channel.')
    .setDescriptionLocalizations({ fr: 'Crée le salon piège anti-bot.' })
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('antiscam')
    .setDescription('Enable or disable anti-scam link protection.')
    .setDescriptionLocalizations({ fr: 'Active ou désactive l’anti-arnaque.' })
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
    .addBooleanOption(opt =>
      opt.setName('enabled').setNameLocalizations({ fr: 'actif' }).setDescription('true/false').setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('statutbot')
    .setDescription('Owner uniquement : change le statut du bot et le salon #statut-bot.')
    .addStringOption(opt =>
      opt
        .setName('etat')
        .setDescription('État du bot')
        .setRequired(true)
        .addChoices(
          { name: 'En ligne (on)', value: 'on' },
          { name: 'Maintenance', value: 'maintenance' },
          { name: 'Hors ligne', value: 'offline' }
        )
    )
    .addStringOption(opt =>
      opt.setName('description').setDescription('Message court affiché dans #statut-bot').setRequired(false)
    )
    .addBooleanOption(opt =>
      opt.setName('auto').setDescription('Surveillance automatique').setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('config-setup')
    .setDescription('Configure bienvenue / au revoir avec cartes image (bleu marine / vert).')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addChannelOption(opt => opt.setName('salon_bienvenue').setDescription('Salon de bienvenue').setRequired(true))
    .addChannelOption(opt => opt.setName('salon_aurevoir').setDescription('Salon d’au revoir').setRequired(true))
    .addStringOption(opt =>
      opt.setName('message_bienvenue').setDescription('Vars: {user} {user_id} {mention} {server} {member_count}').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('message_aurevoir').setDescription('Vars: {user} {user_id} {mention} {server} {member_count}').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('couleur_bienvenue').setDescription('Hex (défaut: #0f294a)').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('couleur_aurevoir').setDescription('Hex (défaut: #14532d)').setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('reglement')
    .setDescription('Publie un règlement stylé avec bouton Modifier.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addChannelOption(opt => opt.setName('salon').setDescription('Salon cible').setRequired(true))
    .addStringOption(opt => opt.setName('titre').setDescription('Titre du règlement').setRequired(false))
    .addStringOption(opt =>
      opt.setName('articles').setDescription('Sépare chaque règle par un |').setRequired(false)
    )
].map(cmd => cmd.toJSON());

async function sendLog(guild, title, description, color = 0x2b2d31) {
  const gConf = getGuildConfig(guild.id);
  if (!gConf.logChannelId) return;
  const ch = guild.channels.cache.get(gConf.logChannelId);
  if (!ch) return;
  const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setTimestamp();
  await ch.send({ embeds: [embed] }).catch(() => {});
}

function buildSetupMessage(guildId) {
  const tr = t(guildId);
  const embed = new EmbedBuilder()
    .setTitle(tr.setupTitle)
    .setDescription(tr.setupDesc)
    .setColor(0x5865f2);

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('can_select_level')
    .setPlaceholder(tr.selectPlaceholder)
    .addOptions(
      ['1', '2', '3', '4', '5', '6'].map(v => ({
        label: `Level ${v} / Niveau ${v}`,
        value: v
      }))
    );

  const row1 = new ActionRowBuilder().addComponents(selectMenu);
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('can_create_honeypot')
      .setLabel(tr.honeypotBtn)
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🪤')
  );

  return { embeds: [embed], components: [row1, row2] };
}

async function createHoneypotChannel(guild) {
  const gConf = getGuildConfig(guild.id);
  const tr = t(guild.id);
  if (gConf.honeypotChannelId && guild.channels.cache.get(gConf.honeypotChannelId)) {
    return guild.channels.cache.get(gConf.honeypotChannelId);
  }

  const channel = await guild.channels.create({
    name: gConf.lang === 'en' ? '🚫-do-not-post-bots' : '🚫-ne-pas-ecrire-bots',
    type: ChannelType.GuildText,
    topic: tr.honeypotTopic
  });

  const embed = new EmbedBuilder()
    .setTitle(tr.honeypotTitle)
    .setDescription(tr.honeypotDesc)
    .setColor(0xed4245);

  await channel.send({ embeds: [embed] });
  gConf.honeypotChannelId = channel.id;
  saveConfig();
  return channel;
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Connecté en tant que ${readyClient.user.tag}`);

  try {
    const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log('✅ Slash commands synchronisées.');
  } catch (err) {
    console.error('❌ Erreur sync commandes:', err);
  }

  await applyBotStatus(
    config.maintenance ? 'maintenance' : config.statusMonitor.mode,
    config.statusMonitor.description,
    config.statusMonitor.auto
  );
  startAutoMonitor();
});

client.on(Events.GuildCreate, async (guild) => {
  try {
    const ch = await guild.channels.create({
      name: '🛡️-config-can',
      type: ChannelType.GuildText,
      permissionOverwrites: [
        { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        { id: client.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages] }
      ]
    });
    const gConf = getGuildConfig(guild.id);
    gConf.logChannelId = ch.id;
    saveConfig();
    await ch.send(buildSetupMessage(guild.id));
  } catch (err) {
    console.error('Erreur auto-setup:', err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  const tr = t(interaction.guildId);

  if (interaction.isChatInputCommand() && interaction.commandName === 'statutbot') {
    if (interaction.user.id !== OWNER_ID) {
      return interaction.reply({ content: tr.ownerOnly, ephemeral: true });
    }
    const etat = interaction.options.getString('etat', true);
    const description = interaction.options.getString('description') || null;
    const auto = interaction.options.getBoolean('auto') ?? config.statusMonitor.auto;
    await applyBotStatus(etat, description, auto);
    return interaction.reply({ content: `✅ Statut mis à jour : **${etat}**.`, ephemeral: true });
  }

  if (interaction.isChatInputCommand() && interaction.commandName === 'maintenance') {
    if (interaction.user.id !== OWNER_ID) {
      return interaction.reply({ content: tr.ownerOnly, ephemeral: true });
    }
    const state = interaction.options.getString('state');
    config.maintenance = state === 'on';
    config.statusMonitor.mode = config.maintenance ? 'maintenance' : 'on';
    saveConfig();
    await applyBotStatus(config.statusMonitor.mode, config.statusMonitor.description, config.statusMonitor.auto);
    return interaction.reply({
      content: config.maintenance ? tr.maintOn : tr.maintOff,
      ephemeral: true
    });
  }

  if (config.maintenance) {
    if (interaction.isRepliable()) {
      return interaction.reply({ content: tr.maintenanceReply, ephemeral: true }).catch(() => {});
    }
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'can_select_level') {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: 'Admin only.', ephemeral: true });
    }
    const lvl = parseInt(interaction.values[0], 10);
    const gConf = getGuildConfig(interaction.guildId);
    gConf.level = lvl;
    gConf.raidLevel = lvl;
    saveConfig();
    return interaction.reply({
      content: gConf.lang === 'en' ? `✅ Security level set to **${lvl}/6**.` : `✅ Niveau réglé sur **${lvl}/6**.`,
      ephemeral: true
    });
  }

  if (interaction.isButton() && interaction.customId === 'can_create_honeypot') {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: 'Admin only.', ephemeral: true });
    }
    const ch = await createHoneypotChannel(interaction.guild);
    return interaction.reply({ content: `✅ ${ch}`, ephemeral: true });
  }

  if (interaction.isButton() && interaction.customId === 'reglement_edit') {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
      return interaction.reply({ content: 'Permission manquante.', ephemeral: true });
    }
    const modal = new ModalBuilder().setCustomId('reglement_modal').setTitle('Modifier le règlement');
    const input = new TextInputBuilder()
      .setCustomId('articles_input')
      .setLabel('Articles (séparés par |)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (interaction.type === InteractionType.ModalSubmit && interaction.customId === 'reglement_modal') {
    const raw = interaction.fields.getTextInputValue('articles_input');
    const lines = raw
      .split('|')
      .map((s, i) => `**${i + 1}.** ${s.trim()}`)
      .join('\n\n');
    const updated = EmbedBuilder.from(interaction.message.embeds[0]).setDescription(lines).setTimestamp();
    await interaction.message.edit({ embeds: [updated] });
    return interaction.reply({ content: '✅ Règlement mis à jour.', ephemeral: true });
  }

  if (!interaction.isChatInputCommand()) return;
  const gConf = getGuildConfig(interaction.guildId);

  if (interaction.commandName === 'language') {
    const locale = interaction.options.getString('locale');
    gConf.lang = locale;
    saveConfig();
    return interaction.reply({ content: MESSAGES[locale].langUpdated(locale), ephemeral: true });
  }

  if (interaction.commandName === 'status') {
    return interaction.reply({
      content:
        gConf.lang === 'en'
          ? `🛡️ **assistant-can** | Lang: **${gConf.lang}** | Level: **${gConf.level}/6** | Anti-Scam: **${gConf.scamEnabled ? 'ON' : 'OFF'}**`
          : `🛡️ **assistant-can** | Langue : **${gConf.lang}** | Niveau : **${gConf.level}/6** | Anti-Scam : **${gConf.scamEnabled ? 'ON' : 'OFF'}**`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'setup') {
    return interaction.reply(buildSetupMessage(interaction.guildId));
  }

  if (interaction.commandName === 'level') {
    const sec = interaction.options.getInteger('security');
    const raid = interaction.options.getInteger('raid') ?? sec;
    gConf.level = sec;
    gConf.raidLevel = raid;
    saveConfig();
    return interaction.reply({
      content: gConf.lang === 'en' ? `✅ Levels: **${sec}/6** (raid **${raid}/6**).` : `✅ Niveaux : **${sec}/6** (raid **${raid}/6**).`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'honeypot') {
    const ch = await createHoneypotChannel(interaction.guild);
    return interaction.reply({ content: `✅ ${ch}`, ephemeral: true });
  }

  if (interaction.commandName === 'antiscam') {
    const enabled = interaction.options.getBoolean('enabled');
    gConf.scamEnabled = enabled;
    saveConfig();
    return interaction.reply({
      content: gConf.lang === 'en' ? `✅ Anti-scam: **${enabled ? 'ON' : 'OFF'}**.` : `✅ Anti-arnaque : **${enabled ? 'ON' : 'OFF'}**.`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'config-setup') {
    const welcomeCh = interaction.options.getChannel('salon_bienvenue', true);
    const leaveCh = interaction.options.getChannel('salon_aurevoir', true);
    gConf.welcomeChannelId = welcomeCh.id;
    gConf.leaveChannelId = leaveCh.id;
    gConf.welcomeMessage = interaction.options.getString('message_bienvenue');
    gConf.leaveMessage = interaction.options.getString('message_aurevoir');
    gConf.welcomeColor = interaction.options.getString('couleur_bienvenue') || '#0f294a';
    gConf.leaveColor = interaction.options.getString('couleur_aurevoir') || '#14532d';
    saveConfig();

    return interaction.reply({
      content: `✅ Config enregistrée : bienvenue -> <#${welcomeCh.id}>, au revoir -> <#${leaveCh.id}>.`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'reglement') {
    const salon = interaction.options.getChannel('salon', true);
    const titre = interaction.options.getString('titre') || 'Règlement • Comité Numérique ADS';
    const rawArticles =
      interaction.options.getString('articles') ||
      'Respect mutuel et politesse|Pas de spam, pub sauvage ou liens malveillants|Respect des CGU Discord et de la loi|Ouverture d’un ticket pour toute demande ou litige';

    const lines = rawArticles
      .split('|')
      .map((s, i) => `**${i + 1}.** ${s.trim()}`)
      .join('\n\n');

    const embed = new EmbedBuilder()
      .setTitle(titre)
      .setDescription(lines)
      .setColor(0x1d4ed8)
      .setFooter({ text: 'Comité des Affaires Numériques • ADS' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('reglement_edit').setLabel('Modifier').setStyle(ButtonStyle.Secondary)
    );

    await salon.send({ embeds: [embed], components: [row] });
    return interaction.reply({ content: `✅ Règlement publié dans <#${salon.id}>.`, ephemeral: true });
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot || config.maintenance) return;
  const gConf = getGuildConfig(message.guild.id);
  const tr = t(message.guild.id);
  const member = message.member;

  if (gConf.honeypotChannelId && message.channel.id === gConf.honeypotChannelId) {
    if (member?.permissions.has(PermissionsBitField.Flags.Administrator)) return;
    await message.delete().catch(() => {});
    await member?.ban({ reason: 'Honeypot anti-bot (assistant-can)' }).catch(() => {});
    await sendLog(message.guild, '🪤 Honeypot Ban', `${message.author.tag} (${message.author.id})`, 0xed4245);
    return;
  }

  if (member?.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  if (gConf.scamEnabled) {
    const scamRegex = /(discord-?gift|free-?nitro|nitro-?free|steam-?community\.ru|discord-?airdrop|claim-?nitro|dliscord|discorcl|free-?robux)/i;
    if (scamRegex.test(message.content)) {
      await message.delete().catch(() => {});
      await member?.timeout(60 * 60 * 1000, 'Anti-scam (assistant-can)').catch(() => {});
      await message.channel.send(tr.scamWarn(message.author)).catch(() => {});
      await sendLog(message.guild, '🚨 Anti-Scam', `${message.author.tag}: \`${message.content.slice(0, 200)}\``, 0xfee75c);
      return;
    }
  }

  if (gConf.antiEveryone && (message.mentions.everyone || message.content.includes('@everyone') || message.content.includes('@here'))) {
    await message.delete().catch(() => {});
    const key = `${message.guild.id}-${message.author.id}`;
    const strikes = (everyoneStrikes.get(key) || 0) + 1;
    everyoneStrikes.set(key, strikes);

    if (strikes === 1) {
      await message.channel.send(tr.everyone1(message.author)).catch(() => {});
    } else if (strikes === 2) {
      await member?.timeout(10 * 60 * 1000, 'Anti-@everyone strike 2').catch(() => {});
      await message.channel.send(tr.everyone2(message.author)).catch(() => {});
    } else {
      everyoneStrikes.delete(key);
      await member?.kick('Anti-@everyone strike 3').catch(() => {});
      await message.channel.send(tr.everyone3(message.author.tag)).catch(() => {});
    }
  }
});

client.on(Events.GuildMemberAdd, async (member) => {
  if (config.maintenance) return;
  const gConf = getGuildConfig(member.guild.id);
  const now = Date.now();
  const thresholds = { 1: 15, 2: 12, 3: 8, 4: 6, 5: 4, 6: 2 };
  const maxJoins = thresholds[gConf.raidLevel] || 8;

  let list = (recentJoins.get(member.guild.id) || []).filter(ts => now - ts < 10000);
  list.push(now);
  recentJoins.set(member.guild.id, list);

  if (list.length >= maxJoins) {
    await sendLog(member.guild, '🚨 Anti-Raid', `${list.length} joins / 10s (level ${gConf.raidLevel}/6)`, 0xed4245);
    if (gConf.raidLevel >= 5) {
      await member.kick('Anti-Raid level 5/6').catch(() => {});
    }
  }

  if (gConf.welcomeChannelId) {
    const ch = await member.guild.channels.fetch(gConf.welcomeChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const text = formatVars(
        gConf.welcomeMessage || 'Bienvenue {mention} (`{user_id}`) sur **{server}** !',
        member
      );
      const buf = await buildWelcomeLeaveCard({ mode: 'welcome', member, bgColor: gConf.welcomeColor });
      await ch.send({ content: text, files: [new AttachmentBuilder(buf, { name: 'bienvenue.png' })] }).catch(() => {});
    }
  }
});

client.on(Events.GuildMemberRemove, async (member) => {
  if (config.maintenance) return;
  const gConf = getGuildConfig(member.guild.id);
  if (!gConf.leaveChannelId) return;
  const ch = await member.guild.channels.fetch(gConf.leaveChannelId).catch(() => null);
  if (!ch?.isTextBased()) return;

  const text = formatVars(
    gConf.leaveMessage || 'Au revoir **{user}** (`{user_id}`).',
    member
  );
  const buf = await buildWelcomeLeaveCard({ mode: 'leave', member, bgColor: gConf.leaveColor });
  await ch.send({ content: text, files: [new AttachmentBuilder(buf, { name: 'aurevoir.png' })] }).catch(() => {});
});

client.login(process.env.TOKEN);
