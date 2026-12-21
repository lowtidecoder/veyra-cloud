// A Discord bot that answers with Veyra.
//
//   npm i discord.js veyra-api
//   DISCORD_TOKEN=... VEYRA_API_KEY=... node discord-bot.mjs
//
// Slash commands: /ask (plain chat), /code (a Veyra code mode), /model (which model).
// Set VEYRA_URL if your Veyra API is not on http://localhost:3000.

import { Client, Events, GatewayIntentBits, SlashCommandBuilder, EmbedBuilder, REST, Routes } from 'discord.js';
import { createClient, TASKS } from 'veyra-api';

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const VEYRA_URL = process.env.VEYRA_URL || 'http://localhost:3000';
const VEYRA_API_KEY = process.env.VEYRA_API_KEY || '';
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;

if (!DISCORD_TOKEN) {
  console.error('Set DISCORD_TOKEN.');
  process.exit(1);
}

const veyra = createClient({ baseUrl: VEYRA_URL, apiKey: VEYRA_API_KEY });

// Each user gets their own conversation, capped so the bot does not grow forever.
const history = new Map();
const MAX_TURNS = 12;

function remember(channelId, role, content) {
  const turns = history.get(channelId) || [];
  turns.push({ role, content });
  while (turns.length > MAX_TURNS) turns.shift();
  history.set(channelId, turns);
  return turns;
}

function reset(channelId) {
  history.delete(channelId);
}

// Discord caps a message at 2000 characters and a reply takes a moment, so the
// first thing the bot does is defer, then edit the placeholder with the answer.
const commands = [
  new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Ask Veyra anything')
    .addStringOption((o) => o.setName('message').setDescription('Your question').setRequired(true)),
  new SlashCommandBuilder()
    .setName('code')
    .setDescription('Use a Veyra code mode')
    .addStringOption((o) =>
      o
        .setName('mode')
        .setDescription('What to do with the code')
        .setRequired(true)
        .addChoices(...TASKS.map((task) => ({ name: task, value: task }))),
    )
    .addStringOption((o) => o.setName('prompt').setDescription('Code or question').setRequired(true))
    .addStringOption((o) => o.setName('language').setDescription('Language (default: Auto)')),
  new SlashCommandBuilder().setName('reset').setDescription('Forget this channel\'s conversation'),
  new SlashCommandBuilder().setName('model').setDescription('Which model the Veyra API is using'),
];

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  if (CLIENT_ID) {
    const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands.map((c) => c.toJSON()) });
    console.log('Slash commands registered.');
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const channelId = interaction.channelId;

  if (interaction.commandName === 'model') {
    try {
      const h = await veyra.health();
      await interaction.reply({ content: `Model: \`${h.model}\` · OpenAI key: ${h.openai ? 'configured' : 'missing'}`, ephemeral: true });
    } catch (e) {
      await interaction.reply({ content: `Veyra API unreachable: ${e.message}`, ephemeral: true });
    }
    return;
  }

  if (interaction.commandName === 'reset') {
    reset(channelId);
    await interaction.reply({ content: 'Conversation cleared.', ephemeral: true });
    return;
  }

  await interaction.deferReply();

  const isCode = interaction.commandName === 'code';
  const prompt = isCode ? interaction.options.getString('prompt') : interaction.options.getString('message');
  const focus = isCode
    ? { task: interaction.options.getString('mode'), language: interaction.options.getString('language') || 'Auto' }
    : undefined;

  const turns = remember(channelId, 'user', prompt);

  try {
    // The first chunk can take a few seconds; show progress, then the answer.
    let shown = 0;
    const reply = await veyra.stream(
      { messages: turns, ...(focus ? { focus } : {}) },
      (soFar) => {
        // Edit at most every 1.2s so we do not hit Discord's rate limit.
        if (soFar.length - shown < 400 && Date.now() - shown < 1200) return;
        shown = Date.now();
        interaction.editReply(soFar.slice(0, 1900)).catch(() => {});
      },
    );

    remember(channelId, 'assistant', reply);

    if (reply.length <= 2000) {
      await interaction.editReply(reply || '(empty reply)');
    } else {
      await interaction.editReply({
        embeds: [new EmbedBuilder().setTitle(isCode ? `Veyra · ${focus.task}` : 'Veyra').setDescription(reply.slice(0, 4000))],
      });
    }
  } catch (e) {
    // A failed turn should not stay in the history.
    const turns = history.get(channelId) || [];
    if (turns[turns.length - 1]?.content === prompt) turns.pop();
    await interaction.editReply(`Veyra could not answer: ${e.message}`);
  }
});

client.login(DISCORD_TOKEN);
