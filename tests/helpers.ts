import type { Client } from 'discord.js';

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
export const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(200, 1)]);
export const HEIC = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypheic'), Buffer.alloc(200, 1)]);

export interface FilePart {
  name: string;
  type: string;
  data: Buffer;
}

/** Monta um corpo multipart/form-data real (o mesmo que o navegador envia). */
export async function multipart(fields: Record<string, string>, files: FilePart[]) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (const file of files) form.append('photos', new Blob([file.data], { type: file.type }), file.name);

  const request = new Request('http://localhost/', { method: 'POST', body: form });
  return {
    payload: Buffer.from(await request.arrayBuffer()),
    headers: { 'content-type': request.headers.get('content-type') as string },
  };
}

export interface SentMessage {
  content?: string;
  files?: Array<{ name?: string | null }>;
  embeds?: any[];
  allowedMentions?: any;
}

/** Cliente do Discord falso que registra as mensagens enviadas. */
export function fakeDiscord(options: { channelExists?: boolean; sendError?: unknown; ready?: boolean } = {}) {
  const sent: SentMessage[] = [];
  const channel = {
    id: 'channel-1',
    name: 'privado-teste',
    isTextBased: () => true,
    send: async (message: SentMessage) => {
      if (options.sendError) throw options.sendError;
      sent.push(message);
      return message;
    },
  };
  const client = {
    isReady: () => options.ready ?? true,
    channels: {
      fetch: async () => (options.channelExists === false ? null : channel),
    },
  } as unknown as Client;
  return { client, sent };
}
