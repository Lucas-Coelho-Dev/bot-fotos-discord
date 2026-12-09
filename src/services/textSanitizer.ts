import { escapeMarkdown } from 'discord.js';

export const MAX_FIELD_LENGTH = 80;

// Caracteres de controle, de largura zero e de direção de texto.
const INVISIBLE_CHARS = new RegExp(
  '[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]',
  'g'
);
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/**
 * Normaliza um campo de texto digitado pelo cliente: remove caracteres de
 * controle e quebras de linha, junta espaços repetidos e apara as pontas.
 */
export function normalizeField(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(INVISIBLE_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Prepara um texto para aparecer numa mensagem do Discord sem formatar
 * markdown e sem gerar menções (@everyone, <@id>, <@&cargo>, <#canal>).
 * As menções também são bloqueadas por allowedMentions no envio; isto evita
 * que elas sequer apareçam formatadas.
 */
export function toDiscordSafeText(value: string): string {
  return escapeMarkdown(value)
    .replace(/@/g, `@${ZERO_WIDTH_SPACE}`)
    .replace(/<(?=[@#:&!a])/g, `<${ZERO_WIDTH_SPACE}`);
}
