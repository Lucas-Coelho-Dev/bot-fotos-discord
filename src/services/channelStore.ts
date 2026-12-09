import path from 'path';
import { config } from '../config.js';
import { ensureDir, readJsonFile, writeJsonFileAtomic } from './jsonFile.js';

/** Associação persistente colaborador (userId) → canal particular (channelId). */
export class ChannelStore {
  private userChannels: Map<string, string> = new Map();
  private readonly file: string;
  /** Falso quando a última leitura/gravação de channels.json falhou. */
  public healthy = true;

  constructor(dataDir: string = config.dataDir) {
    ensureDir(dataDir);
    this.file = path.join(dataDir, 'channels.json');
    this.load();
  }

  private load(): void {
    const result = readJsonFile<Record<string, string>>(this.file);

    if (result.status === 'missing') return;

    if (result.status === 'failed') {
      this.healthy = false;
      console.error(
        `❌ channels.json está corrompido e não há backup válido. ` +
        `O arquivo original foi preservado em ${result.corruptCopy ?? '(não foi possível renomear)'}.`,
        result.error
      );
      return;
    }

    if (result.status === 'recovered') {
      console.warn(
        `⚠️ channels.json estava corrompido; dados restaurados do backup. ` +
        `Cópia do arquivo danificado: ${result.corruptCopy || '(arquivo ausente)'}.`
      );
    }

    for (const [userId, channelId] of Object.entries(result.data ?? {})) {
      if (typeof channelId === 'string') this.userChannels.set(userId, channelId);
    }
  }

  private save(): void {
    try {
      writeJsonFileAtomic(this.file, Object.fromEntries(this.userChannels.entries()));
      this.healthy = true;
    } catch (err) {
      this.healthy = false;
      console.error('❌ Erro ao salvar channels.json:', err);
    }
  }

  public getChannelForUser(userId: string): string | undefined {
    return this.userChannels.get(userId);
  }

  /** Retorna o colaborador dono de um canal particular, se o canal estiver registrado. */
  public getOwnerOfChannel(channelId: string): string | undefined {
    for (const [userId, registeredChannelId] of this.userChannels.entries()) {
      if (registeredChannelId === channelId) return userId;
    }
    return undefined;
  }

  public setChannelForUser(userId: string, channelId: string): void {
    this.userChannels.set(userId, channelId);
    this.save();
  }

  public removeChannelForUser(userId: string): void {
    this.userChannels.delete(userId);
    this.save();
  }
}

export const channelStore = new ChannelStore();
