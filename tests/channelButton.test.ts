import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleChannelButton } from '../src/interactions/channelButton.js';
import { channelStore } from '../src/services/channelStore.js';

function fakeGuild(options: { fetchError?: unknown; existing?: Set<string> } = {}) {
  let created = 0;
  const existing = options.existing ?? new Set<string>();
  const guild = {
    id: 'guild-1',
    roles: { everyone: { id: 'everyone' } },
    channels: {
      fetch: async (id: string) => {
        if (options.fetchError) throw options.fetchError;
        if (existing.has(id)) return { id };
        throw Object.assign(new Error('Unknown Channel'), { code: 10003 });
      },
      create: async () => {
        created += 1;
        await new Promise((r) => setTimeout(r, 30)); // simula a latência da API
        const id = `novo-canal-${created}`;
        existing.add(id);
        return { id, send: async () => undefined };
      },
    },
  };
  return { guild, createdCount: () => created };
}

function fakeInteraction(guild: unknown, userId: string) {
  const replies: string[] = [];
  return {
    replies,
    interaction: {
      customId: 'btn_create_private_channel',
      guild,
      user: { id: userId, username: 'colaborador', displayName: 'Colaborador' },
      client: { user: { id: 'bot' } },
      deferReply: async () => undefined,
      reply: async (msg: { content: string }) => { replies.push(msg.content); },
      editReply: async (msg: { content: string }) => { replies.push(msg.content); },
    } as any,
  };
}

test('cliques simultâneos criam apenas um canal', async () => {
  const { guild, createdCount } = fakeGuild();
  const a = fakeInteraction(guild, 'user-concorrente');
  const b = fakeInteraction(guild, 'user-concorrente');

  await Promise.all([handleChannelButton(a.interaction), handleChannelButton(b.interaction)]);

  assert.equal(createdCount(), 1);
  assert.equal(channelStore.getChannelForUser('user-concorrente'), 'novo-canal-1');
  assert.match(b.replies[0], /sendo preparado/);
});

test('falha temporária do Discord não recria o canal', async () => {
  channelStore.setChannelForUser('user-com-canal', 'canal-antigo');
  const { guild, createdCount } = fakeGuild({ fetchError: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) });
  const { interaction, replies } = fakeInteraction(guild, 'user-com-canal');

  await handleChannelButton(interaction);

  assert.equal(createdCount(), 0);
  assert.equal(channelStore.getChannelForUser('user-com-canal'), 'canal-antigo');
  assert.match(replies[0], /Não foi possível verificar/);
});

test('canal apagado no Discord é recriado', async () => {
  channelStore.setChannelForUser('user-canal-apagado', 'canal-apagado');
  const { guild, createdCount } = fakeGuild();
  const { interaction } = fakeInteraction(guild, 'user-canal-apagado');

  await handleChannelButton(interaction);

  assert.equal(createdCount(), 1);
  assert.equal(channelStore.getChannelForUser('user-canal-apagado'), 'novo-canal-1');
});

test('canal existente é apenas indicado', async () => {
  channelStore.setChannelForUser('user-existente', 'canal-ok');
  const { guild, createdCount } = fakeGuild({ existing: new Set(['canal-ok']) });
  const { interaction, replies } = fakeInteraction(guild, 'user-existente');

  await handleChannelButton(interaction);

  assert.equal(createdCount(), 0);
  assert.match(replies[0], /já possui um canal/);
});
