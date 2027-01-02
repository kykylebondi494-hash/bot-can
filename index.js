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
      timezone: 'Europe/Paris',
      level: 3,
      raidLevel: 3,
      scamEnabled: true,
      antiEveryone: true,
      honeypotChannelId: null,
      logChannelId: null,
      suggestionChannelId: null,
      reportChannelId: null,
      birthdayChannelId: null,
      socialChannelId: null,
      statsCategoryId: null,
      tempVoiceLobbyId: null,
      // Bienvenue / Au revoir
      welcomeEnabled: true,
      welcomeChannelId: null,
      welcomeMention: true,
      welcomeMessage: 'Bienvenue {mention} sur **{server}** ! Lis le règlement et ouvre un ticket si besoin.',
      welcomeColor: '#0f294a',
      leaveEnabled: false,
      leaveChannelId: null,
      leaveMessage: 'À bientôt **{user}** !',
      leaveColor: '#14532d',
      // Captcha (3 à 5)
      captchaEnabled: false,
      captchaChannelId: null,
      unverifiedRoleId: null,
      verifiedRoleId: null,
      captchaLevel: 3,
      // Rôles auto & sécurisés
      autoRoleId: null,
      voiceRoleId: null,
      protectedRoleIds: [],
      reactionRoles: {},
      // Modules
      levelsEnabled: true,
      economyEnabled: true,
      moderationEnabled: true,
      birthdays: {},
      socialFeeds: [],
      tempVoices: [],
      customCommands: {},
      users: {},
      forms: {}
    };
    saveConfig();
  }
  const g = config.guilds[guildId];
  g.users = g.users || {};
  g.forms = g.forms || {};
  g.reactionRoles = g.reactionRoles || {};
  g.protectedRoleIds = g.protectedRoleIds || [];
  g.birthdays = g.birthdays || {};
  g.socialFeeds = g.socialFeeds || [];
  g.tempVoices = g.tempVoices || [];
  g.customCommands = g.customCommands || {};
  return g;
}

function getUserData(guildId, userId) {
  const g = getGuildConfig(guildId);
  if (!g.users[userId]) {
    g.users[userId] = { xp: 0, level: 1, balance: 0, lastDaily: 0, warns: 0 };
  }
  return g.users[userId];
}

loadConfig();

const activeCaptchas = new Map();
const everyoneStrikes = new Map();
const recentJoins = new Map();

const STATUS_PRESETS = {
  on: {
    label: 'En ligne',
    emoji: '🟢',
    color: 0x22c55e,
    description: 'Le bot **assistant-can** est actuellement **en ligne** et tous les systèmes du CNA sont opérationnels.',
    presenceStatus: 'online',
    activityType: ActivityType.Watching,
    activityText: 'Le CNA • En ligne'
  },
  maintenance: {
    label: 'Maintenance',
    emoji: '🟠',
    color: 0xf59e0b,
    description: 'Le bot **assistant-can** est en **maintenance**. Certaines commandes sont temporairement désactivées.',
    presenceStatus: 'idle',
    activityType: ActivityType.Playing,
    activityText: 'Maintenance • CNA'
  },
  offline: {
    label: 'Hors ligne',
    emoji: '🔴',
    color: 0xef4444,
    description: 'Le bot **assistant-can** est actuellement **hors ligne**. Merci de patienter.',
    presenceStatus: 'dnd',
    activityType: ActivityType.Listening,
    activityText: 'Hors ligne • CNA'
  }
};

function formatVars(template, member) {
  return template
    .replaceAll('{user}', member.user.username)
    .replaceAll('{user.username}', member.user.username)
    .replaceAll('{user_id}', member.id)
    .replaceAll('{mention}', `<@${member.id}>`)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{member_count}', String(member.guild.memberCount));
}

async function sendActivityLog(guild, title, description, color = 0x334155) {
  const g = getGuildConfig(guild.id);
  if (!g.logChannelId) return;
  const ch = guild.channels.cache.get(g.logChannelId) || (await guild.channels.fetch(g.logChannelId).catch(() => null));
  if (!ch || !ch.isTextBased()) return;
  const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setTimestamp();
  await ch.send({ embeds: [embed] }).catch(() => {});
}

async function buildWelcomeLeaveCard({ mode, member, bgColor }) {
  const width = 900;
  const height = 260;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor || (mode === 'welcome' ? '#0f294a' : '#14532d');
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 32);
  ctx.fill();

  const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 256 });
  const avatar = await loadImage(avatarUrl);
  const cx = 145;
  const cy = 130;
  const r = 82;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(avatar, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  ctx.lineWidth = 7;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 58px Sans';
  ctx.fillText(mode === 'welcome' ? 'Bienvenue' : 'Au revoir', 270, 118);

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 28px Sans';
  ctx.fillText(mode === 'welcome' ? 'sur le serveur Discord' : `de ${member.guild.name}`, 270, 162);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '24px Sans';
  ctx.fillText(`${member.user.username} • ${member.guild.name}`, 270, 204);

  return canvas.toBuffer('image/png');
}

function generateCaptchaCode(level) {
  const lvl = Math.min(5, Math.max(3, Number(level) || 3));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const len = lvl === 5 ? 7 : lvl === 4 ? 6 : 5;
  let code = '';
  for (let i = 0; i < len; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return code;
}

function buildCaptchaImage(code, level) {
  const width = 520;
  const height = 180;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < level * 6; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + (level - 2) * 0.05})`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(Math.random() * width, Math.random() * height);
    ctx.lineTo(Math.random() * width, Math.random() * height);
    ctx.stroke();
  }

  for (let i = 0; i < level * 45; i++) {
    ctx.fillStyle = 'rgba(148,163,184,0.35)';
    ctx.fillRect(Math.random() * width, Math.random() * height, 3, 3);
  }

  const startX = 65;
  const stepX = (width - 110) / code.length;
  for (let i = 0; i < code.length; i++) {
    ctx.save();
    ctx.translate(startX + i * stepX, 108 + (Math.random() * 24 - 12));
    ctx.rotate((Math.random() * 0.5 - 0.25) * (level / 3));
    ctx.font = 'bold 54px Sans';
    ctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#93c5fd';
    ctx.fillText(code[i], 0, 0);
    ctx.restore();
  }
  return canvas.toBuffer('image/png');
}

function buildStatusEmbed(mode, customDesc) {
  const p = STATUS_PRESETS[mode] || STATUS_PRESETS.on;
  return new EmbedBuilder()
    .setTitle(`${p.emoji} Statut du bot : ${p.label}`)
    .setDescription(customDesc || p.description)
    .setColor(p.color)
    .addFields(
      { name: 'État actuel', value: `**${p.label}**`, inline: true },
      { name: 'Serveur', value: 'Le CNA', inline: true }
    )
    .setTimestamp()
    .setFooter({ text: 'Assistant-CAN • Statut en direct' });
}

const CONFIG_SECTIONS = [
  { value: 'accueil', label: 'Accueil', desc: 'Langue, fuseau horaire et logs d’activité' },
  { value: 'welcome_captcha', label: 'Arrivées, départs et captcha', desc: 'Cartes PNG + captcha niveaux 3–5' },
  { value: 'autoroles', label: 'Rôles automatiques', desc: 'Arrivée, vocal et rôles-réaction' },
  { value: 'securoles', label: 'Rôles sécurisés', desc: 'Protection des rôles sensibles' },
  { value: 'niveaux', label: 'Niveaux', desc: 'XP et classement des membres' },
  { value: 'economie', label: 'Économie', desc: 'Monnaie, daily et transferts' },
  { value: 'moderation', label: 'Modération', desc: 'Warns, mutes, kicks, bans' },
  { value: 'anniversaire', label: 'Anniversaire', desc: 'Salon et rappels d’anniversaire' },
  { value: 'social', label: 'Notifications sociales', desc: 'Alertes créateurs / réseaux' },
  { value: 'vocaux_temp', label: 'Salon vocaux temporaires', desc: 'Création auto de salons vocaux' },
  { value: 'suggestions', label: 'Suggestions & signalements', desc: 'Salons dédiés au staff' },
  { value: 'stats', label: 'Salon de statistiques', desc: 'Compteurs membres & vocaux' },
  { value: 'custom_cmds', label: 'Commandes personnalisées sécurisées', desc: 'Commandes créées par le staff' },
  { value: 'logs', label: 'Salon logs d’activité', desc: 'Journal complet du serveur' }
];

function buildConfigPanel(guild, section = 'accueil') {
  const g = getGuildConfig(guild.id);
  const current = CONFIG_SECTIONS.find(s => s.value === section) || CONFIG_SECTIONS[0];

  const menu = new StringSelectMenuBuilder()
    .setCustomId('cna_config_menu')
    .setPlaceholder('Choisir un système à configurer')
    .addOptions(
      CONFIG_SECTIONS.map(s => ({
        label: s.label,
        value: s.value,
        description: s.desc,
        default: s.value === current.value
      }))
    );

  const rowMenu = new ActionRowBuilder().addComponents(menu);
  const embed = new EmbedBuilder().setColor(0x1d4ed8).setFooter({ text: 'Le CNA • Panneau /config' });
  const rows = [rowMenu];

  if (current.value === 'accueil') {
    embed
      .setTitle('🏠 Accueil — Langue & Fuseau horaire')
      .setDescription(
        `**Langue :** \`${g.lang}\`\n` +
        `**Fuseau horaire :** \`${g.timezone}\`\n` +
        `**Salon logs d’activité :** ${g.logChannelId ? `<#${g.logChannelId}>` : 'Non défini'}`
      );
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_lang_toggle').setLabel('Langue FR / EN').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cfg_modal_timezone').setLabel('Fuseau horaire').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cfg_modal_logChannelId').setLabel('Salon logs').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (current.value === 'welcome_captcha') {
    embed
      .setTitle('👋 Arrivées, départs et captcha (Niv 3–5)')
      .setDescription(
        `**Bienvenue :** ${g.welcomeEnabled ? 'ON' : 'OFF'} (${g.welcomeChannelId ? `<#${g.welcomeChannelId}>` : 'Aucun'}, \`${g.welcomeColor}\`)\n` +
        `**Au revoir :** ${g.leaveEnabled ? 'ON' : 'OFF'} (${g.leaveChannelId ? `<#${g.leaveChannelId}>` : 'Aucun'}, \`${g.leaveColor}\`)\n` +
        `**Captcha :** ${g.captchaEnabled ? 'ON' : 'OFF'} • Niveau **${g.captchaLevel}/5**\n` +
        `**Rôles :** ${g.unverifiedRoleId ? `<@&${g.unverifiedRoleId}>` : '—'} → ${g.verifiedRoleId ? `<@&${g.verifiedRoleId}>` : '—'}`
      );
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_welcomeEnabled_toggle').setLabel('Bienvenue ON/OFF').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cfg_leaveEnabled_toggle').setLabel('Au revoir ON/OFF').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cfg_captchaEnabled_toggle').setLabel('Captcha ON/OFF').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cfg_modal_welcomeChannelId').setLabel('Salon bienvenue').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (current.value === 'autoroles') {
    embed
      .setTitle('🎭 Rôles automatiques & Rôles-réaction')
      .setDescription(
        `**Rôle arrivée :** ${g.autoRoleId ? `<@&${g.autoRoleId}>` : 'Aucun'}\n` +
        `**Rôle en vocal :** ${g.voiceRoleId ? `<@&${g.voiceRoleId}>` : 'Aucun'}\n` +
        `**Rôles-réaction actifs :** ${Object.keys(g.reactionRoles).length}`
      );
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_autoRoleId').setLabel('ID Rôle arrivée').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cfg_modal_voiceRoleId').setLabel('ID Rôle vocal').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (current.value === 'securoles') {
    embed
      .setTitle('🛡️ Rôles sécurisés')
      .setDescription(
        `**Rôles protégés :** ${g.protectedRoleIds.length ? g.protectedRoleIds.map(id => `<@&${id}>`).join(', ') : 'Aucun'}\n` +
        `Utilise \`/role-securise\` pour ajouter ou retirer un rôle protégé.`
      );
  } else if (current.value === 'niveaux') {
    embed
      .setTitle('📈 Système de niveaux')
      .setDescription(`**Statut :** ${g.levelsEnabled ? 'Activé' : 'Désactivé'}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_levelsEnabled_toggle').setLabel('Activer / Désactiver').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'economie') {
    embed
      .setTitle('💰 Économie')
      .setDescription(`**Statut :** ${g.economyEnabled ? 'Activé' : 'Désactivé'}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_economyEnabled_toggle').setLabel('Activer / Désactiver').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'moderation') {
    embed
      .setTitle('🔨 Modération')
      .setDescription(`**Statut :** ${g.moderationEnabled ? 'Activé' : 'Désactivé'}\nCommandes : \`/warn\`, \`/timeout\`, \`/kick\`, \`/ban\`, \`/clear\``);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_moderationEnabled_toggle').setLabel('Activer / Désactiver').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'anniversaire') {
    embed
      .setTitle('🎂 Anniversaires')
      .setDescription(`**Salon :** ${g.birthdayChannelId ? `<#${g.birthdayChannelId}>` : 'Non défini'}\n**Enregistrés :** ${Object.keys(g.birthdays).length}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_birthdayChannelId').setLabel('Définir salon').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'social') {
    embed
      .setTitle('📣 Notifications sociales')
      .setDescription(`**Salon :** ${g.socialChannelId ? `<#${g.socialChannelId}>` : 'Non défini'}\n**Flux :** ${g.socialFeeds.length}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_socialChannelId').setLabel('Définir salon').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'vocaux_temp') {
    embed
      .setTitle('🔊 Salons vocaux temporaires')
      .setDescription(`**Salon lobby :** ${g.tempVoiceLobbyId ? `<#${g.tempVoiceLobbyId}>` : 'Non défini'}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_tempVoiceLobbyId').setLabel('Définir lobby vocal').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'suggestions') {
    embed
      .setTitle('💡 Suggestions & Signalements')
      .setDescription(
        `**Suggestions :** ${g.suggestionChannelId ? `<#${g.suggestionChannelId}>` : 'Non défini'}\n` +
        `**Signalements :** ${g.reportChannelId ? `<#${g.reportChannelId}>` : 'Non défini'}`
      );
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_suggestionChannelId').setLabel('Salon suggestions').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cfg_modal_reportChannelId').setLabel('Salon signalements').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (current.value === 'stats') {
    embed
      .setTitle('📊 Salon de statistiques')
      .setDescription(`**Catégorie/Salon stats :** ${g.statsCategoryId ? `<#${g.statsCategoryId}>` : 'Non défini'}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_statsCategoryId').setLabel('Définir ID').setStyle(ButtonStyle.Primary)
      )
    );
  } else if (current.value === 'custom_cmds') {
    const names = Object.keys(g.customCommands);
    embed
      .setTitle('⚡ Commandes personnalisées sécurisées')
      .setDescription(names.length ? names.map(n => `\`/${n}\``).join(', ') : 'Aucune commande personnalisée.');
  } else if (current.value === 'logs') {
    embed
      .setTitle('🧾 Salon logs d’activité')
      .setDescription(`**Salon actuel :** ${g.logChannelId ? `<#${g.logChannelId}>` : 'Non défini'}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cfg_modal_logChannelId').setLabel('Définir salon logs').setStyle(ButtonStyle.Primary)
      )
    );
  }

  return { embeds: [embed], components: rows };
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent
  ]
});

async function applyBotStatus(mode, customDesc) {
  const preset = STATUS_PRESETS[mode] || STATUS_PRESETS.on;
  config.statusMonitor.mode = mode;
  config.statusMonitor.description = customDesc ?? null;
  config.maintenance = mode === 'maintenance';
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
      const embed = buildStatusEmbed(mode, customDesc);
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

const commands = [
  new SlashCommandBuilder()
    .setName('statutbot')
    .setDescription('Owner uniquement : change vraiment le statut et le message #statut-bot.')
    .addStringOption(opt =>
      opt.setName('etat').setDescription('État').setRequired(true).addChoices(
        { name: '🟢 En ligne', value: 'on' },
        { name: '🟠 Maintenance', value: 'maintenance' },
        { name: '🔴 Hors ligne', value: 'offline' }
      )
    )
    .addStringOption(opt => opt.setName('description').setDescription('Message personnalisé').setRequired(false)),
  new SlashCommandBuilder()
    .setName('config')
    .setDescription('Panneau complet style DraftBot (accueil, rôles, captcha, logs, etc.).')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild),
  new SlashCommandBuilder()
    .setName('captcha-setup')
    .setDescription('Configure le captcha (niveaux 3 à 5 uniquement).')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
    .addRoleOption(opt => opt.setName('role_non_valide').setDescription('@Non validé').setRequired(true))
    .addRoleOption(opt => opt.setName('role_valide').setDescription('@Membre vérifié').setRequired(true))
    .addIntegerOption(opt => opt.setName('niveau').setDescription('3 à 5').setMinValue(3).setMaxValue(5).setRequired(true)),
  new SlashCommandBuilder()
    .setName('say')
    .setDescription('Fait parler le bot.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages)
    .addStringOption(opt => opt.setName('message').setDescription('Texte').setRequired(true))
    .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(false))
    .addBooleanOption(opt => opt.setName('embed').setDescription('Embed ?').setRequired(false)),
  new SlashCommandBuilder()
    .setName('formulaire')
    .setDescription('Crée un formulaire interactif.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addStringOption(opt => opt.setName('titre').setDescription('Titre').setRequired(true))
    .addStringOption(opt => opt.setName('description').setDescription('Description').setRequired(true))
    .addStringOption(opt => opt.setName('questions').setDescription('Questions séparées par |').setRequired(true))
    .addChannelOption(opt => opt.setName('salon_public').setDescription('Salon bouton').setRequired(true))
    .addChannelOption(opt => opt.setName('salon_reponses').setDescription('Salon staff').setRequired(true)),
  new SlashCommandBuilder()
    .setName('role-reaction')
    .setDescription('Publie un bouton rôle-réaction.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageRoles)
    .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
    .addRoleOption(opt => opt.setName('role').setDescription('Rôle').setRequired(true))
    .addStringOption(opt => opt.setName('label').setDescription('Texte du bouton').setRequired(true)),
  new SlashCommandBuilder()
    .setName('role-securise')
    .setDescription('Ajoute ou retire un rôle de la protection anti-modif.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
    .addRoleOption(opt => opt.setName('role').setDescription('Rôle').setRequired(true)),
  new SlashCommandBuilder()
    .setName('rang')
    .setDescription('Affiche ton niveau et ton solde.')
    .addUserOption(opt => opt.setName('membre').setDescription('Membre').setRequired(false)),
  new SlashCommandBuilder()
    .setName('daily')
    .setDescription('Récupère ta récompense journalière.'),
  new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Avertit un membre.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ModerateMembers)
    .addUserOption(opt => opt.setName('membre').setDescription('Membre').setRequired(true))
    .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(true)),
  new SlashCommandBuilder()
    .setName('anniversaire')
    .setDescription('Enregistre ta date d’anniversaire (JJ/MM).')
    .addStringOption(opt => opt.setName('date').setDescription('Ex: 14/07').setRequired(true)),
  new SlashCommandBuilder()
    .setName('suggestion')
    .setDescription('Envoie une suggestion.')
    .addStringOption(opt => opt.setName('texte').setDescription('Ta suggestion').setRequired(true)),
  new SlashCommandBuilder()
    .setName('signalement')
    .setDescription('Signale un problème au staff.')
    .addStringOption(opt => opt.setName('raison').setDescription('Détails').setRequired(true)),
  new SlashCommandBuilder()
    .setName('cmd-ajouter')
    .setDescription('Ajoute une commande personnalisée sécurisée.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addStringOption(opt => opt.setName('nom').setDescription('Nom').setRequired(true))
    .addStringOption(opt => opt.setName('reponse').setDescription('Réponse').setRequired(true)),
  new SlashCommandBuilder()
    .setName('cmd-supprimer')
    .setDescription('Supprime une commande personnalisée.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addStringOption(opt => opt.setName('nom').setDescription('Nom').setRequired(true)),
  new SlashCommandBuilder()
    .setName('reglement')
    .setDescription('Publie un règlement avec bouton Modifier.')
    .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild)
    .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
    .addStringOption(opt => opt.setName('titre').setDescription('Titre').setRequired(false))
    .addStringOption(opt => opt.setName('articles').setDescription('Articles séparés par |').setRequired(false))
].map(c => c.toJSON());

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Connecté en tant que ${readyClient.user.tag}`);
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log('✅ Slash commands synchronisées.');
  } catch (err) {
    console.error('❌ Erreur sync commandes:', err);
  }
  await applyBotStatus(config.statusMonitor.mode, config.statusMonitor.description);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'statutbot') {
    if (interaction.user.id !== OWNER_ID) {
      return interaction.reply({ content: '❌ Owner uniquement.', ephemeral: true });
    }
    const etat = interaction.options.getString('etat', true);
    const desc = interaction.options.getString('description') || null;
    await applyBotStatus(etat, desc);
    return interaction.reply({ content: `✅ Statut mis à jour : **${STATUS_PRESETS[etat].label}**.`, ephemeral: true });
  }

  if (config.maintenance && interaction.user.id !== OWNER_ID) {
    if (interaction.isRepliable()) {
      return interaction.reply({ content: '🟠 **assistant-can** est en maintenance.', ephemeral: true }).catch(() => {});
    }
    return;
  }

  if (interaction.isChatInputCommand() && interaction.commandName === 'config') {
    return interaction.reply({ ...buildConfigPanel(interaction.guild, 'accueil'), ephemeral: true });
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'cna_config_menu') {
    return interaction.update(buildConfigPanel(interaction.guild, interaction.values[0]));
  }

  if (interaction.isButton()) {
    const g = getGuildConfig(interaction.guildId);

    if (interaction.customId === 'cfg_lang_toggle') {
      g.lang = g.lang === 'fr' ? 'en' : 'fr';
      saveConfig();
      return interaction.update(buildConfigPanel(interaction.guild, 'accueil'));
    }

    if (interaction.customId.startsWith('cfg_') && interaction.customId.endsWith('_toggle')) {
      const key = interaction.customId.replace('cfg_', '').replace('_toggle', '');
      if (key in g) {
        g[key] = !g[key];
        saveConfig();
      }
      const section = key.includes('welcome') || key.includes('leave') || key.includes('captcha') ? 'welcome_captcha' : 'accueil';
      return interaction.update(buildConfigPanel(interaction.guild, section));
    }

    if (interaction.customId.startsWith('cfg_modal_')) {
      const field = interaction.customId.replace('cfg_modal_', '');
      const modal = new ModalBuilder().setCustomId(`set_cfg_${field}`).setTitle('Configuration');
      const input = new TextInputBuilder().setCustomId('val').setLabel(`Valeur pour ${field}`).setStyle(TextInputStyle.Short).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      return interaction.showModal(modal);
    }

    if (interaction.customId.startsWith('rr_')) {
      const roleId = interaction.customId.replace('rr_', '');
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member) return;
      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(roleId).catch(() => {});
        return interaction.reply({ content: `➖ Rôle <@&${roleId}> retiré.`, ephemeral: true });
      }
      await member.roles.add(roleId).catch(() => {});
      return interaction.reply({ content: `➕ Rôle <@&${roleId}> ajouté.`, ephemeral: true });
    }

    if (interaction.customId === 'start_captcha') {
      const code = generateCaptchaCode(g.captchaLevel);
      activeCaptchas.set(`${interaction.guildId}-${interaction.user.id}`, code);
      const file = new AttachmentBuilder(buildCaptchaImage(code, g.captchaLevel), { name: 'captcha.png' });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('submit_captcha_btn').setLabel('Entrer le code').setStyle(ButtonStyle.Primary)
      );
      return interaction.reply({ content: `🔐 Niveau **${g.captchaLevel}/5** :`, files: [file], components: [row], ephemeral: true });
    }

    if (interaction.customId === 'submit_captcha_btn') {
      const modal = new ModalBuilder().setCustomId('captcha_verify_modal').setTitle('Validation Captcha');
      const input = new TextInputBuilder().setCustomId('code').setLabel('Code affiché').setStyle(TextInputStyle.Short).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      return interaction.showModal(modal);
    }

    if (interaction.customId.startsWith('open_form_')) {
      const form = g.forms[interaction.customId.replace('open_form_', '')];
      if (!form) return interaction.reply({ content: '❌ Formulaire introuvable.', ephemeral: true });
      const modal = new ModalBuilder().setCustomId(`submit_form_${interaction.customId.replace('open_form_', '')}`).setTitle(form.title.slice(0, 45));
      form.questions.slice(0, 5).forEach((q, i) => {
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId(`q_${i}`).setLabel(q.slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(true)
          )
        );
      });
      return interaction.showModal(modal);
    }

    if (interaction.customId === 'reglement_edit') {
      const modal = new ModalBuilder().setCustomId('reglement_modal').setTitle('Modifier le règlement');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('articles').setLabel('Articles séparés par |').setStyle(TextInputStyle.Paragraph).setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }
  }

  if (interaction.type === InteractionType.ModalSubmit) {
    const g = getGuildConfig(interaction.guildId);

    if (interaction.customId.startsWith('set_cfg_')) {
      const field = interaction.customId.replace('set_cfg_', '');
      const val = interaction.fields.getTextInputValue('val').trim();
      g[field] = field.endsWith('Id') ? val.replace(/\D/g, '') : val;
      saveConfig();
      return interaction.reply({ content: `✅ \`${field}\` mis à jour.`, ephemeral: true });
    }

    if (interaction.customId === 'captcha_verify_modal') {
      const key = `${interaction.guildId}-${interaction.user.id}`;
      const expected = activeCaptchas.get(key);
      if (!expected) return interaction.reply({ content: '⚠️ Captcha expiré.', ephemeral: true });
      if (interaction.fields.getTextInputValue('code').trim() !== expected) {
        return interaction.reply({ content: '❌ Code incorrect.', ephemeral: true });
      }
      activeCaptchas.delete(key);
      const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
      if (member) {
        if (g.unverifiedRoleId) await member.roles.remove(g.unverifiedRoleId).catch(() => {});
        if (g.verifiedRoleId) await member.roles.add(g.verifiedRoleId).catch(() => {});
      }
      return interaction.reply({ content: '✅ Captcha validé !', ephemeral: true });
    }

    if (interaction.customId.startsWith('submit_form_')) {
      const form = g.forms[interaction.customId.replace('submit_form_', '')];
      if (!form) return;
      const ch = interaction.guild.channels.cache.get(form.logChannelId);
      const embed = new EmbedBuilder()
        .setTitle(`📝 ${form.title}`)
        .setAuthor({ name: `${interaction.user.tag} (${interaction.user.id})` })
        .setColor(0x3b82f6)
        .setTimestamp();
      form.questions.slice(0, 5).forEach((q, i) => {
        embed.addFields({ name: q, value: interaction.fields.getTextInputValue(`q_${i}`) || '—' });
      });
      if (ch) await ch.send({ embeds: [embed] }).catch(() => {});
      return interaction.reply({ content: '✅ Réponse envoyée.', ephemeral: true });
    }

    if (interaction.customId === 'reglement_modal') {
      const lines = interaction.fields.getTextInputValue('articles').split('|').map((s, i) => `**${i + 1}.** ${s.trim()}`).join('\n\n');
      const updated = EmbedBuilder.from(interaction.message.embeds[0]).setDescription(lines).setTimestamp();
      await interaction.message.edit({ embeds: [updated] });
      return interaction.reply({ content: '✅ Règlement mis à jour.', ephemeral: true });
    }
  }

  if (!interaction.isChatInputCommand()) return;
  const g = getGuildConfig(interaction.guildId);

  if (interaction.commandName === 'captcha-setup') {
    g.captchaEnabled = true;
    g.captchaChannelId = interaction.options.getChannel('salon', true).id;
    g.unverifiedRoleId = interaction.options.getRole('role_non_valide', true).id;
    g.verifiedRoleId = interaction.options.getRole('role_valide', true).id;
    g.captchaLevel = interaction.options.getInteger('niveau', true);
    saveConfig();
    return interaction.reply({ content: `✅ Captcha niveau **${g.captchaLevel}/5** configuré.`, ephemeral: true });
  }

  if (interaction.commandName === 'say') {
    const msg = interaction.options.getString('message', true);
    const ch = interaction.options.getChannel('salon') || interaction.channel;
    if (interaction.options.getBoolean('embed')) {
      await ch.send({ embeds: [new EmbedBuilder().setDescription(msg).setColor(0x5865f2)] });
    } else {
      await ch.send(msg);
    }
    return interaction.reply({ content: '✅ Envoyé.', ephemeral: true });
  }

  if (interaction.commandName === 'formulaire') {
    const titre = interaction.options.getString('titre', true);
    const description = interaction.options.getString('description', true);
    const questions = interaction.options.getString('questions', true).split('|').map(s => s.trim()).filter(Boolean).slice(0, 5);
    const pub = interaction.options.getChannel('salon_public', true);
    const log = interaction.options.getChannel('salon_reponses', true);
    const id = Date.now().toString(36);
    g.forms[id] = { title: titre, description, questions, logChannelId: log.id };
    saveConfig();
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`open_form_${id}`).setLabel('Remplir le formulaire').setStyle(ButtonStyle.Primary)
    );
    await pub.send({ embeds: [new EmbedBuilder().setTitle(`📋 ${titre}`).setDescription(description).setColor(0x3b82f6)], components: [row] });
    return interaction.reply({ content: '✅ Formulaire publié.', ephemeral: true });
  }

  if (interaction.commandName === 'role-reaction') {
    const ch = interaction.options.getChannel('salon', true);
    const role = interaction.options.getRole('role', true);
    const label = interaction.options.getString('label', true);
    g.reactionRoles[role.id] = label;
    saveConfig();
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`rr_${role.id}`).setLabel(label).setStyle(ButtonStyle.Secondary)
    );
    await ch.send({ embeds: [new EmbedBuilder().setTitle('🎭 Rôle-réaction').setDescription(`Clique pour obtenir ${role}`).setColor(0x6366f1)], components: [row] });
    return interaction.reply({ content: '✅ Rôle-réaction publié.', ephemeral: true });
  }

  if (interaction.commandName === 'role-securise') {
    const role = interaction.options.getRole('role', true);
    if (g.protectedRoleIds.includes(role.id)) {
      g.protectedRoleIds = g.protectedRoleIds.filter(id => id !== role.id);
    } else {
      g.protectedRoleIds.push(role.id);
    }
    saveConfig();
    return interaction.reply({ content: `🛡️ Protection mise à jour pour ${role}.`, ephemeral: true });
  }

  if (interaction.commandName === 'rang') {
    const target = interaction.options.getUser('membre') || interaction.user;
    const u = getUserData(interaction.guildId, target.id);
    return interaction.reply({ content: `📊 **${target.username}** — Niveau **${u.level}** (${u.xp} XP) • Solde : **${u.balance}**`, ephemeral: true });
  }

  if (interaction.commandName === 'daily') {
    const u = getUserData(interaction.guildId, interaction.user.id);
    const now = Date.now();
    if (now - u.lastDaily < 86400000) return interaction.reply({ content: '⏳ Reviens dans 24h.', ephemeral: true });
    u.lastDaily = now;
    u.balance += 100;
    saveConfig();
    return interaction.reply({ content: '💰 +100 crédits ajoutés !', ephemeral: true });
  }

  if (interaction.commandName === 'warn') {
    const target = interaction.options.getUser('membre', true);
    const raison = interaction.options.getString('raison', true);
    const u = getUserData(interaction.guildId, target.id);
    u.warns += 1;
    saveConfig();
    await sendActivityLog(interaction.guild, '⚠️ Avertissement', `${target.tag} — ${raison} (Total: ${u.warns})`, 0xf59e0b);
    return interaction.reply({ content: `✅ ${target.tag} averti (${u.warns}).`, ephemeral: true });
  }

  if (interaction.commandName === 'anniversaire') {
    g.birthdays[interaction.user.id] = interaction.options.getString('date', true);
    saveConfig();
    return interaction.reply({ content: '🎂 Anniversaire enregistré.', ephemeral: true });
  }

  if (interaction.commandName === 'suggestion') {
    const ch = interaction.guild.channels.cache.get(g.suggestionChannelId);
    if (!ch) return interaction.reply({ content: '⚠️ Salon suggestions non configuré dans `/config`.', ephemeral: true });
    const msg = await ch.send({ embeds: [new EmbedBuilder().setTitle('💡 Suggestion').setDescription(interaction.options.getString('texte', true)).setFooter({ text: interaction.user.tag }).setColor(0x22c55e)] });
    await msg.react('👍').catch(() => {});
    await msg.react('👎').catch(() => {});
    return interaction.reply({ content: '✅ Suggestion publiée.', ephemeral: true });
  }

  if (interaction.commandName === 'signalement') {
    const ch = interaction.guild.channels.cache.get(g.reportChannelId);
    if (!ch) return interaction.reply({ content: '⚠️ Salon signalements non configuré dans `/config`.', ephemeral: true });
    await ch.send({ embeds: [new EmbedBuilder().setTitle('🚨 Signalement').setDescription(interaction.options.getString('raison', true)).setFooter({ text: interaction.user.tag }).setColor(0xef4444)] });
    return interaction.reply({ content: '✅ Signalement envoyé au staff.', ephemeral: true });
  }

  if (interaction.commandName === 'cmd-ajouter') {
    const nom = interaction.options.getString('nom', true).toLowerCase();
    g.customCommands[nom] = interaction.options.getString('reponse', true);
    saveConfig();
    return interaction.reply({ content: `✅ Commande personnalisée \`${nom}\` ajoutée.`, ephemeral: true });
  }

  if (interaction.commandName === 'cmd-supprimer') {
    const nom = interaction.options.getString('nom', true).toLowerCase();
    delete g.customCommands[nom];
    saveConfig();
    return interaction.reply({ content: `🗑️ Commande \`${nom}\` supprimée.`, ephemeral: true });
  }

  if (interaction.commandName === 'reglement') {
    const salon = interaction.options.getChannel('salon', true);
    const titre = interaction.options.getString('titre') || 'Règlement • Le CNA';
    const lines = (interaction.options.getString('articles') || 'Respect mutuel|Pas de spam|Respect CGU Discord').split('|').map((s, i) => `**${i + 1}.** ${s.trim()}`).join('\n\n');
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('reglement_edit').setLabel('Modifier').setStyle(ButtonStyle.Secondary));
    await salon.send({ embeds: [new EmbedBuilder().setTitle(titre).setDescription(lines).setColor(0x1d4ed8)], components: [row] });
    return interaction.reply({ content: '✅ Règlement publié.', ephemeral: true });
  }
});

// XP + Commandes perso + Anti-scam
client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot || config.maintenance) return;
  const g = getGuildConfig(message.guild.id);

  if (g.levelsEnabled) {
    const u = getUserData(message.guild.id, message.author.id);
    u.xp += 10;
    const needed = u.level * 100;
    if (u.xp >= needed) {
      u.level += 1;
      u.xp = 0;
    }
    saveConfig();
  }

  if (message.content.startsWith('!')) {
    const name = message.content.slice(1).trim().split(/\s+/)[0].toLowerCase();
    if (g.customCommands[name]) {
      await message.channel.send(g.customCommands[name]).catch(() => {});
    }
  }
});

client.on(Events.MessageDelete, async (message) => {
  if (!message.guild || message.author?.bot) return;
  await sendActivityLog(message.guild, '🗑️ Message supprimé', `Auteur : ${message.author?.tag || 'Inconnu'} dans <#${message.channel.id}>\n${message.content || ''}`, 0xef4444);
});

client.on(Events.GuildMemberAdd, async (member) => {
  if (config.maintenance) return;
  const g = getGuildConfig(member.guild.id);
  if (g.autoRoleId) await member.roles.add(g.autoRoleId).catch(() => {});
  if (g.captchaEnabled && g.unverifiedRoleId) await member.roles.add(g.unverifiedRoleId).catch(() => {});

  if (g.welcomeEnabled && g.welcomeChannelId) {
    const ch = await member.guild.channels.fetch(g.welcomeChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const buf = await buildWelcomeLeaveCard({ mode: 'welcome', member, bgColor: g.welcomeColor });
      const file = new AttachmentBuilder(buf, { name: 'bienvenue.png' });
      const embed = new EmbedBuilder().setColor(g.welcomeColor || '#0f294a').setDescription(formatVars(g.welcomeMessage, member)).setImage('attachment://bienvenue.png');
      await ch.send({ content: g.welcomeMention ? `${member}` : undefined, embeds: [embed], files: [file] }).catch(() => {});
    }
  }
  await sendActivityLog(member.guild, '➕ Arrivée', `${member.user.tag} (${member.id})`, 0x22c55e);
});

client.on(Events.GuildMemberRemove, async (member) => {
  const g = getGuildConfig(member.guild.id);
  if (g.leaveEnabled && g.leaveChannelId) {
    const ch = await member.guild.channels.fetch(g.leaveChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const buf = await buildWelcomeLeaveCard({ mode: 'leave', member, bgColor: g.leaveColor });
      const file = new AttachmentBuilder(buf, { name: 'aurevoir.png' });
      const embed = new EmbedBuilder().setColor(g.leaveColor || '#14532d').setDescription(formatVars(g.leaveMessage, member)).setImage('attachment://aurevoir.png');
      await ch.send({ embeds: [embed], files: [file] }).catch(() => {});
    }
  }
  await sendActivityLog(member.guild, '➖ Départ', `${member.user.tag} (${member.id})`, 0x64748b);
});

// Rôle en vocal + salons vocaux temporaires
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const g = getGuildConfig(newState.guild.id);
  const member = newState.member;
  if (!member || member.user.bot) return;

  if (g.voiceRoleId) {
    if (!oldState.channelId && newState.channelId) await member.roles.add(g.voiceRoleId).catch(() => {});
    if (oldState.channelId && !newState.channelId) await member.roles.remove(g.voiceRoleId).catch(() => {});
  }

  if (g.tempVoiceLobbyId && newState.channelId === g.tempVoiceLobbyId) {
    const tempCh = await newState.guild.channels.create({
      name: `🔊-${member.user.username}`,
      type: ChannelType.GuildVoice,
      parent: newState.channel?.parentId || null
    }).catch(() => null);
    if (tempCh) {
      g.tempVoices.push(tempCh.id);
      saveConfig();
      await member.voice.setChannel(tempCh).catch(() => {});
    }
  }

  if (oldState.channel && g.tempVoices.includes(oldState.channel.id) && oldState.channel.members.size === 0) {
    g.tempVoices = g.tempVoices.filter(id => id !== oldState.channel.id);
    saveConfig();
    await oldState.channel.delete().catch(() => {});
  }
});

// Protection des rôles sécurisés
client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
  const g = getGuildConfig(newMember.guild.id);
  if (!g.protectedRoleIds.length) return;
  const added = g.protectedRoleIds.filter(id => !oldMember.roles.cache.has(id) && newMember.roles.cache.has(id));
  if (added.length) {
    await sendActivityLog(newMember.guild, '🛡️ Rôle sécurisé ajouté', `${newMember.user.tag} a reçu ${added.map(id => `<@&${id}>`).join(', ')}`, 0xf59e0b);
  }
});

client.login(process.env.TOKEN);
