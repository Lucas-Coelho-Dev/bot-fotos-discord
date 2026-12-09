// Deve ser o PRIMEIRO import de cada arquivo de teste: define o ambiente
// antes que config.ts e os stores sejam carregados.
import fs from 'fs';
import os from 'os';
import path from 'path';

export const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-fotos-test-'));

process.env.DATA_DIR = TEST_DATA_DIR;
process.env.MAX_FILE_SIZE_MB = '1';
process.env.PUBLIC_URL = 'https://teste.example.com';
process.env.DISCORD_TOKEN = '';
process.env.DISCORD_GUILD_ID = 'guild-1';
process.env.ADMIN_ROLE_ID = 'role-admin';

process.on('exit', () => {
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});
