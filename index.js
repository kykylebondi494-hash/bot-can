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
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');

const OWNER_ID = '1175747408097968188';
const DB_PATH = path.join(__dirname, 'config.json');

let config = {
  maintenance: false,
  guilds: {}
};

function loadConfig() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        config = {
          maintenance: Boolean(parsed.maintenance),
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
      logChannelId: null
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
  readyClient.user.setActivity(config.maintenance ? 'Maintenance | CAN' : 'Protège les serveurs | CAN', {
    type: ActivityType.Watching
  });

  try {
    const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log('✅ Slash commands synchronisées.');
  } catch (err) {
    console.error('❌ Erreur sync commandes:', err);
  }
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

  // Commande /maintenance : toujours accessible pour couper la maintenance (owner uniquement)
  if (interaction.isChatInputCommand() && interaction.commandName === 'maintenance') {
    if (interaction.user.id !== OWNER_ID) {
      return interaction.reply({ content: tr.ownerOnly, ephemeral: true });
    }
    const state = interaction.options.getString('state');
    config.maintenance = state === 'on';
    saveConfig();
    client.user.setActivity(config.maintenance ? 'Maintenance | CAN' : 'Protège les serveurs | CAN', {
      type: ActivityType.Watching
    });
    return interaction.reply({
      content: config.maintenance ? tr.maintOn : tr.maintOff,
      ephemeral: true
    });
  }

  // Blocage global pendant la maintenance (même pour l'owner ou le créateur du serveur)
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
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot || config.maintenance) return;
  const gConf = getGuildConfig(message.guild.id);
  const tr = t(message.guild.id);
  const member = message.member;

  // Honeypot
  if (gConf.honeypotChannelId && message.channel.id === gConf.honeypotChannelId) {
    if (member?.permissions.has(PermissionsBitField.Flags.Administrator)) return;
    await message.delete().catch(() => {});
    await member?.ban({ reason: 'Honeypot anti-bot (assistant-can)' }).catch(() => {});
    await sendLog(message.guild, '🪤 Honeypot Ban', `${message.author.tag} (${message.author.id})`, 0xed4245);
    return;
  }

  if (member?.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  // Anti-scam élargi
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

  // Escalade @everyone / @here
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
});

client.login(process.env.TOKEN);
