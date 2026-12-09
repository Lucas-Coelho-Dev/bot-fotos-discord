import fs from 'fs';
import path from 'path';

/**
 * Leitura e gravação segura dos arquivos JSON de dados.
 *
 * - Gravação atômica: escreve num arquivo temporário e só depois renomeia,
 *   então uma queda de energia nunca deixa o arquivo principal pela metade.
 * - Mantém uma cópia `.bak` da última versão boa.
 * - Se o arquivo principal estiver corrompido, ele é preservado como
 *   `.corrupt-<data>` e a leitura tenta o `.bak`.
 */

export type JsonLoadResult<T> =
  | { status: 'missing' }
  | { status: 'ok'; data: T }
  | { status: 'recovered'; data: T; corruptCopy: string }
  | { status: 'failed'; corruptCopy?: string; error: unknown };

function backupPath(file: string): string {
  return `${file}.bak`;
}

function parseFile<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJsonFile<T>(file: string): JsonLoadResult<T> {
  if (!fs.existsSync(file)) {
    if (fs.existsSync(backupPath(file))) {
      try {
        return { status: 'recovered', data: parseFile<T>(backupPath(file)), corruptCopy: '' };
      } catch (error) {
        return { status: 'failed', error };
      }
    }
    return { status: 'missing' };
  }

  try {
    return { status: 'ok', data: parseFile<T>(file) };
  } catch (error) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const corruptCopy = `${file}.corrupt-${stamp}`;
    try {
      fs.renameSync(file, corruptCopy);
    } catch {
      // Se nem renomear for possível, seguimos sem apagar nada.
    }

    if (fs.existsSync(backupPath(file))) {
      try {
        return { status: 'recovered', data: parseFile<T>(backupPath(file)), corruptCopy };
      } catch {
        // O backup também está ruim; cai no retorno de falha abaixo.
      }
    }

    return { status: 'failed', corruptCopy, error };
  }
}

export function writeJsonFileAtomic(file: string, data: unknown): void {
  ensureDir(path.dirname(file));
  const tmpFile = `${file}.tmp-${process.pid}`;
  const content = JSON.stringify(data, null, 2);

  const fd = fs.openSync(tmpFile, 'w', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf-8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  if (fs.existsSync(file)) {
    fs.copyFileSync(file, backupPath(file));
  }
  fs.renameSync(tmpFile, file);
}
