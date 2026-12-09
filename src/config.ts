import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export interface Config {
  discordToken: string;
  clientId: string;
  guildId: string;
  categoryId?: string;
  adminRoleId?: string;
  port: number;
  publicUrl?: string;
  uptimeKumaPushUrl?: string;
  /** Pasta onde channels.json e sessions.json são gravados. */
  dataDir: string;
  /** Tamanho máximo de cada foto, em bytes. */
  maxFileSizeBytes: number;
}

function parsePositiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Servidores do Discord sem boost aceitam 10 MB por arquivo enviado por bots.
const DEFAULT_MAX_FILE_SIZE_MB = 10;

export const config: Config = {
  discordToken: process.env.DISCORD_TOKEN || '',
  clientId: process.env.DISCORD_CLIENT_ID || '',
  guildId: process.env.DISCORD_GUILD_ID || '',
  categoryId: process.env.DISCORD_CATEGORY_ID || undefined,
  adminRoleId: process.env.ADMIN_ROLE_ID || undefined,
  port: parseInt(process.env.PORT || '3000', 10),
  publicUrl: process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') : undefined,
  uptimeKumaPushUrl: process.env.UPTIME_KUMA_PUSH_URL || undefined,
  dataDir: path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data')),
  maxFileSizeBytes: Math.floor(
    parsePositiveNumber(process.env.MAX_FILE_SIZE_MB, DEFAULT_MAX_FILE_SIZE_MB) * 1024 * 1024
  ),
};

export function validateConfig(): void {
  const missing: string[] = [];
  if (!config.discordToken) missing.push('DISCORD_TOKEN');
  if (!config.clientId) missing.push('DISCORD_CLIENT_ID');
  if (!config.guildId) missing.push('DISCORD_GUILD_ID');

  if (missing.length > 0) {
    console.warn(`\n⚠️  ATENÇÃO: As seguintes variáveis precisam ser preenchidas no seu arquivo .env:`);
    missing.forEach(v => console.warn(`   - ${v}`));
    console.warn(`O servidor web iniciará normalmente, mas o bot do Discord aguarda suas credenciais.\n`);
  }

  if (config.publicUrl && !/^https:\/\//i.test(config.publicUrl)) {
    console.warn(`⚠️  PUBLIC_URL deveria começar com https:// (valor atual: ${config.publicUrl}).`);
  }
}
