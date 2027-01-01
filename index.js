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

// --- STOCKAGE JSON SIMPLE (sauvegarde automatique sur disque) ---
const DB_PATH = path.join(__dirname, 'config.json');
let config = {};

function loadConfig() {
  try {
    if (fs.existsSync(DB_PATH)) {
      config = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    }
  } catch (err) {
    console.error('Erreur chargement config.json:', err);
    config = {};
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
  if (!config[guildId]) {
    config[guildId] = {
      level: 3,               // Niveau de sécurité global (1 à 6)
      raidLevel: 3,           // Niveau anti-raid (1 à 6)
      scamEnabled: true,      // Anti-arnaques / liens suspects
      antiEveryone: true,     // Escalade @everyone / @here
      honeypotChannelId: null,// ID du salon piège (si quelqu'un écrit -> ban)
      logChannelId: null      // ID du salon de logs
    };
    saveConfig();
  }
  return config[guildId];
}

loadConfig();

// Suivi en mémoire : infractions @everyone et joins récents (anti-raid)
const everyoneStrikes = new Map(); // clé: `${guildId}-${userId}` => count
const recentJoins = new Map();     // clé: guildId => [timestamps]

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// --- DÉFINITION DES SLASH COMMANDS ---
const commands = [
  new SlashCommandBuilder()
    .setName('status')
    .setDescription('Vérifie si assistant-can est en ligne et affiche la sécurité du serveur.'),
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Lance l’assistant de configuration de sécurité CAN (niveaux 1 à 6 + salon piège).')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('niveau')
    .setDescription('Définit le niveau de sécurité global et anti-raid (1 à 6).')
    .addIntegerOption(opt =>
      opt.setName('securite')
        .setDescription('Niveau de sécurité global (1 à 6)')
        .setMinValue(1)
        .setMaxValue(6)
        .setRequired(true)
    )
    .addIntegerOption(opt =>
      opt.setName('raid')
        .setDescription('Niveau anti-raid (1 à 6)')
        .setMinValue(1)
        .setMaxValue(6)
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('honeypot')
    .setDescription('Crée automatiquement le salon piège anti-bot (écrire = ban instantané).')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('config')
    .setDescription('Affiche la configuration actuelle de protection CAN.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild),
  new SlashCommandBuilder()
    .setName('antiscam')
    .setDescription('Active ou désactive la protection contre les liens d’arnaque.')
    .addBooleanOption(opt =>
      opt.setName('actif')
        .setDescription('Activer l’anti-arnaque ?')
        .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
  new SlashCommandBuilder()
    .setName('antieveryone')
    .setDescription('Active ou désactive l’escalade anti-@everyone / @here (Warn -> Mute -> Kick).')
    .addBooleanOption(opt =>
      opt.setName('actif')
        .setDescription('Activer l’anti-@everyone ?')
        .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
].map(cmd => cmd.toJSON());

// --- UTILITAIRE LOGS ---
async function sendLog(guild, title, description, color = 0x2b2d31) {
  const gConf = getGuildConfig(guild.id);
  if (!gConf.logChannelId) return;
  const ch = guild.channels.cache.get(gConf.logChannelId);
  if (!ch) return;
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color)
    .setTimestamp();
  await ch.send({ embeds: [embed] }).catch(() => {});
}

// --- MESSAGE DE SETUP AUTOMATIQUE ---
function buildSetupMessage() {
  const embed = new EmbedBuilder()
    .setTitle('🛡️ Configuration de sécurité — assistant-can')
    .setDescription(
      'Merci d’avoir ajouté **assistant-can** (Comité des Affaires Numériques) !\n\n' +
      '**1.** Choisis ton **niveau de sécurité (1 à 6)** ci-dessous.\n' +
      '**2.** Clique sur **Créer le salon piège** si tu veux un salon anti-bot (*toute personne qui écrit dedans est bannie*).'
    )
    .setColor(0x5865F2);

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('can_select_level')
    .setPlaceholder('Choisir le niveau de sécurité (1 à 6)')
    .addOptions(
      { label: 'Niveau 1 — Léger', description: 'Logs et alertes basiques', value: '1' },
      { label: 'Niveau 2 — Modéré', description: 'Anti-scam léger + alerte @everyone', value: '2' },
      { label: 'Niveau 3 — Standard (Recommandé)', description: 'Anti-raid moyen + escalade @everyone', value: '3' },
      { label: 'Niveau 4 — Renforcé', description: 'Anti-raid strict + filtre liens agressif', value: '4' },
      { label: 'Niveau 5 — Haute Sécurité', description: 'Seuil anti-raid très bas + sanction rapide', value: '5' },
      { label: 'Niveau 6 — Lockdown / Max', description: 'Protection maximale contre les raids', value: '6' }
    );

  const row1 = new ActionRowBuilder().addComponents(selectMenu);
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('can_create_honeypot')
      .setLabel('Créer le salon piège (Anti-Bot)')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🪤')
  );

  return { embeds: [embed], components: [row1, row2] };
}

// --- CRÉATION DU SALON PIÈGE ---
async function createHoneypotChannel(guild) {
  const existingId = getGuildConfig(guild.id).honeypotChannelId;
  if (existingId && guild.channels.cache.get(existingId)) {
    return guild.channels.cache.get(existingId);
  }

  const channel = await guild.channels.create({
    name: '🚫-ne-pas-ecrire-bots',
    type: ChannelType.GuildText,
    topic: 'Salon piège anti-bot géré par assistant-can. Écrire ici entraîne un bannissement automatique.'
  });

  const warnEmbed = new EmbedBuilder()
    .setTitle('⚠️ NE PAS ÉCRIRE ICI (PIÈGE ANTI-BOT)')
    .setDescription(
      'Ce salon sert à identifier et bannir automatiquement les **bots de raid / spam**.\n' +
      '**Si vous êtes humain, n’écrivez aucun message ici**, sinon vous serez **banni automatiquement**.'
    )
    .setColor(0xED4245);

  await channel.send({ embeds: [warnEmbed] });

  const gConf = getGuildConfig(guild.id);
  gConf.honeypotChannelId = channel.id;
  saveConfig();

  return channel;
}

// --- DÉMARRAGE & ENREGISTREMENT DES COMMANDES ---
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Connecté en tant que ${readyClient.user.tag}`);
  client.user.setActivity('Protège les serveurs | CAN', { type: ActivityType.Watching });

  try {
    const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
    console.log('🔄 Enregistrement des slash commands...');
    await rest.put(
      Routes.applicationCommands(process.env.CLIENT_ID),
      { body: commands }
    );
    console.log('✅ Slash commands enregistrées avec succès !');
  } catch (err) {
    console.error('❌ Erreur lors de l’enregistrement des commandes:', err);
  }
});

// --- QUAND LE BOT REJOINT UN SERVEUR (AUTO-SETUP) ---
client.on(Events.GuildCreate, async (guild) => {
  try {
    const setupChannel = await guild.channels.create({
      name: '🛡️-config-can',
      type: ChannelType.GuildText,
      permissionOverwrites: [
        {
          id: guild.id,
          deny: [PermissionsBitField.Flags.ViewChannel]
        },
        {
          id: client.user.id,
          allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]
        }
      ]
    });

    const gConf = getGuildConfig(guild.id);
    gConf.logChannelId = setupChannel.id;
    saveConfig();

    await setupChannel.send(buildSetupMessage());
  } catch (err) {
    console.error(`Impossible de créer le salon auto sur ${guild.name}:`, err);
  }
});

// --- GESTION DES SLASH COMMANDS, MENUS ET BOUTONS ---
client.on(Events.InteractionCreate, async (interaction) => {
  // 1. Menu déroulant des niveaux (1 à 6)
  if (interaction.isStringSelectMenu() && interaction.customId === 'can_select_level') {
    if (!interaction.memberPermissions.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: '❌ Seul un administrateur peut modifier le niveau.', ephemeral: true });
    }
    const level = parseInt(interaction.values[0], 10);
    const gConf = getGuildConfig(interaction.guildId);
    gConf.level = level;
    gConf.raidLevel = level;
    saveConfig();

    await interaction.reply({
      content: `✅ Niveau de sécurité et anti-raid réglé sur **Niveau ${level}/6** !`,
      ephemeral: true
    });
    return;
  }

  // 2. Bouton de création du salon piège
  if (interaction.isButton() && interaction.customId === 'can_create_honeypot') {
    if (!interaction.memberPermissions.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: '❌ Seul un administrateur peut créer ce salon.', ephemeral: true });
    }
    try {
      const ch = await createHoneypotChannel(interaction.guild);
      await interaction.reply({
        content: `✅ Salon piège prêt : ${ch}. Toute personne qui y écrit sera bannie automatiquement.`,
        ephemeral: true
      });
    } catch (err) {
      console.error(err);
      await interaction.reply({ content: '❌ Je n’ai pas la permission de créer ce salon.', ephemeral: true });
    }
    return;
  }

  // 3. Slash Commands
  if (!interaction.isChatInputCommand()) return;
  const gConf = getGuildConfig(interaction.guildId);

  if (interaction.commandName === 'status') {
    return interaction.reply({
      content: `🛡️ **assistant-can** est en ligne.\n• Niveau global : **${gConf.level}/6**\n• Anti-Raid : **${gConf.raidLevel}/6**\n• Anti-Scam : **${gConf.scamEnabled ? 'ON' : 'OFF'}**\n• Anti-@everyone : **${gConf.antiEveryone ? 'ON' : 'OFF'}**`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'setup') {
    return interaction.reply(buildSetupMessage());
  }

  if (interaction.commandName === 'niveau') {
    const sec = interaction.options.getInteger('securite');
    const raid = interaction.options.getInteger('raid') ?? sec;
    gConf.level = sec;
    gConf.raidLevel = raid;
    saveConfig();
    return interaction.reply({
      content: `✅ Mise à jour effectuée :\n• Niveau de sécurité : **${sec}/6**\n• Niveau anti-raid : **${raid}/6**`,
      ephemeral: true
    });
  }

  if (interaction.commandName === 'honeypot') {
    try {
      const ch = await createHoneypotChannel(interaction.guild);
      return interaction.reply({ content: `✅ Salon piège créé/configuré : ${ch}`, ephemeral: true });
    } catch {
      return interaction.reply({ content: '❌ Permission insuffisante pour créer le salon piège.', ephemeral: true });
    }
  }

  if (interaction.commandName === 'config') {
    const hp = gConf.honeypotChannelId ? `<#${gConf.honeypotChannelId}>` : 'Non configuré';
    const logs = gConf.logChannelId ? `<#${gConf.logChannelId}>` : 'Non configuré';
    const embed = new EmbedBuilder()
      .setTitle('⚙️ Configuration — assistant-can')
      .addFields(
        { name: 'Niveau Sécurité', value: `${gConf.level}/6`, inline: true },
        { name: 'Niveau Anti-Raid', value: `${gConf.raidLevel}/6`, inline: true },
        { name: 'Anti-Scam', value: gConf.scamEnabled ? 'Activé' : 'Désactivé', inline: true },
        { name: 'Anti-@everyone', value: gConf.antiEveryone ? 'Activé' : 'Désactivé', inline: true },
        { name: 'Salon piège', value: hp, inline: true },
        { name: 'Salon Logs', value: logs, inline: true }
      )
      .setColor(0x5865F2);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (interaction.commandName === 'antiscam') {
    const actif = interaction.options.getBoolean('actif');
    gConf.scamEnabled = actif;
    saveConfig();
    return interaction.reply({ content: `✅ Anti-arnaque **${actif ? 'activé' : 'désactivé'}**.`, ephemeral: true });
  }

  if (interaction.commandName === 'antieveryone') {
    const actif = interaction.options.getBoolean('actif');
    gConf.antiEveryone = actif;
    saveConfig();
    return interaction.reply({ content: `✅ Anti-@everyone (Warn → Mute → Kick) **${actif ? 'activé' : 'désactivé'}**.`, ephemeral: true });
  }
});

// --- PROTECTION DES MESSAGES (HONEYPOT + ANTI-SCAM + ANTI-@EVERYONE) ---
client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot) return;
  const gConf = getGuildConfig(message.guild.id);
  const member = message.member;

  // 1. SALON PIÈGE (Honeypot) : si quelqu'un écrit -> BAN instantané
  if (gConf.honeypotChannelId && message.channel.id === gConf.honeypotChannelId) {
    if (member && member.permissions.has(PermissionsBitField.Flags.Administrator)) return;
    await message.delete().catch(() => {});
    await member?.ban({ reason: 'A écrit dans le salon piège anti-bot (assistant-can)' }).catch(() => {});
    await sendLog(
      message.guild,
      '🪤 Ban automatique (Salon Piège)',
      `**Utilisateur :** ${message.author.tag} (${message.author.id})\n**Action :** Banni automatiquement pour avoir écrit dans le salon piège.`,
      0xED4245
    );
    return;
  }

  // Ignorer les admins pour les autres filtres
  if (member && member.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  // 2. ANTI-ARNAQUE (liens phishing / scams connus)
  if (gConf.scamEnabled) {
    const scamPatterns = [
      /discord-?gift/i,
      /free-?nitro/i,
      /nitro-?free/i,
      /steam-?community\.ru/i,
      /discord-?airdrop/i,
      /claim-?nitro/i
    ];
    if (scamPatterns.some(regex => regex.test(message.content))) {
      await message.delete().catch(() => {});
      await member?.timeout(60 * 60 * 1000, 'Lien suspect / arnaque détecté (assistant-can)').catch(() => {});
      await message.channel.send(`🛡️ ${message.author}, ton message a été supprimé (lien suspect détecté).`).catch(() => {});
      await sendLog(
        message.guild,
        '🚨 Anti-Arnaque déclenché',
        `**Utilisateur :** ${message.author.tag}\n**Contenu supprimé :** \`${message.content.slice(0, 200)}\``,
        0xFEE75C
      );
      return;
    }
  }

  // 3. ESCALADE ANTI-@EVERYONE / @HERE (1: Warn -> 2: Mute -> 3: Kick)
  if (gConf.antiEveryone && (message.mentions.everyone || message.content.includes('@everyone') || message.content.includes('@here'))) {
    await message.delete().catch(() => {});
    const key = `${message.guild.id}-${message.author.id}`;
    const strikes = (everyoneStrikes.get(key) || 0) + 1;
    everyoneStrikes.set(key, strikes);

    if (strikes === 1) {
      await message.channel.send(`⚠️ ${message.author}, merci d’arrêter d’utiliser \`@everyone\` ou \`@here\`. Prochaine infraction = **mute**.`).catch(() => {});
      await sendLog(message.guild, '⚠️ Warn @everyone (1/3)', `**Utilisateur :** ${message.author.tag}`, 0xFEE75C);
    } else if (strikes === 2) {
      await member?.timeout(10 * 60 * 1000, 'Récidive @everyone / @here (assistant-can)').catch(() => {});
      await message.channel.send(`🔇 ${message.author} a été **mute 10 minutes** pour récidive \`@everyone\` / \`@here\`. Prochaine infraction = **exclusion**.`).catch(() => {});
      await sendLog(message.guild, '🔇 Mute @everyone (2/3)', `**Utilisateur :** ${message.author.tag}`, 0xE67E22);
    } else {
      everyoneStrikes.delete(key);
      await member?.kick('Troisième infraction @everyone / @here (assistant-can)').catch(() => {});
      await message.channel.send(`👢 ${message.author.tag} a été **exclu** après 3 tentatives de \`@everyone\` / \`@here\`.`).catch(() => {});
      await sendLog(message.guild, '👢 Kick @everyone (3/3)', `**Utilisateur :** ${message.author.tag}`, 0xED4245);
    }
  }
});

// --- ANTI-RAID SUR LES JOINS (seuil adapté au niveau 1 à 6) ---
client.on(Events.GuildMemberAdd, async (member) => {
  const guild = member.guild;
  const gConf = getGuildConfig(guild.id);
  const now = Date.now();

  // Plus le niveau est élevé (1->6), plus le seuil est strict
  const thresholds = { 1: 15, 2: 12, 3: 8, 4: 6, 5: 4, 6: 2 };
  const maxJoinsIn10s = thresholds[gConf.raidLevel] || 8;

  let list = recentJoins.get(guild.id) || [];
  list = list.filter(t => now - t < 10000);
  list.push(now);
  recentJoins.set(guild.id, list);

  if (list.length >= maxJoinsIn10s) {
    await sendLog(
      guild,
      '🚨 Alerte Raid détectée !',
      `**${list.length} membres** ont rejoint en moins de 10 secondes (Niveau anti-raid : **${gConf.raidLevel}/6**).\nMembre concerné : ${member.user.tag}`,
      0xED4245
    );
    // Si niveau 5 ou 6 : on kick automatiquement les nouveaux comptes qui arrivent pendant le raid
    if (gConf.raidLevel >= 5) {
      await member.kick('Anti-Raid Niveau 5/6 déclenché (assistant-can)').catch(() => {});
    }
  }
});

client.login(process.env.TOKEN);
