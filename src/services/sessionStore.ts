import path from 'path';
import crypto from 'crypto';
import { config } from '../config.js';
import { ensureDir, readJsonFile, writeJsonFileAtomic } from './jsonFile.js';

export interface UploadSession {
  token: string;
  channelId: string;
  userId: string;
  guildId: string;
  createdAt: number;
  expiresAt: number;
}

const DURATION_24H_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const TOKEN_PATTERN = /^[a-f0-9]{32}$/;

export class SessionStore {
  private sessions: Map<string, UploadSession> = new Map();
  private readonly file: string;
  /** Falso quando a última leitura/gravação de sessions.json falhou. */
  public healthy = true;

  constructor(dataDir: string = config.dataDir) {
    ensureDir(dataDir);
    this.file = path.join(dataDir, 'sessions.json');
    this.loadSessions();
    // Limpeza periódica de sessões expiradas
    setInterval(() => this.cleanupExpired(), CLEANUP_INTERVAL_MS).unref();
  }

  private loadSessions(): void {
    const result = readJsonFile<UploadSession[]>(this.file);

    if (result.status === 'missing') return;

    if (result.status === 'failed') {
      this.healthy = false;
      console.error(
        `❌ sessions.json está corrompido e não há backup válido. ` +
        `O arquivo original foi preservado em ${result.corruptCopy ?? '(não foi possível renomear)'}.`,
        result.error
      );
      return;
    }

    if (result.status === 'recovered') {
      console.warn('⚠️ sessions.json estava corrompido; sessões restauradas do backup.');
    }

    const now = Date.now();
    for (const session of Array.isArray(result.data) ? result.data : []) {
      if (session && typeof session.token === 'string' && session.expiresAt > now) {
        this.sessions.set(session.token, session);
      }
    }
  }

  private saveSessions(): void {
    try {
      writeJsonFileAtomic(this.file, Array.from(this.sessions.values()));
      this.healthy = true;
    } catch (err) {
      this.healthy = false;
      console.error('❌ Erro ao salvar sessions.json:', err);
    }
  }

  public createSession(channelId: string, userId: string, guildId: string): UploadSession {
    const token = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    const session: UploadSession = {
      token,
      channelId,
      userId,
      guildId,
      createdAt: now,
      expiresAt: now + DURATION_24H_MS,
    };

    this.sessions.set(token, session);
    this.saveSessions();
    return session;
  }

  public getSession(token: string): UploadSession | null {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;

    const session = this.sessions.get(token);
    if (!session) return null;

    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token);
      this.saveSessions();
      return null;
    }

    return session;
  }

  public isSessionValid(token: string): boolean {
    return this.getSession(token) !== null;
  }

  public countActive(): number {
    const now = Date.now();
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.expiresAt > now) count += 1;
    }
    return count;
  }

  private cleanupExpired(): void {
    const now = Date.now();
    let changed = false;
    for (const [token, session] of this.sessions.entries()) {
      if (now > session.expiresAt) {
        this.sessions.delete(token);
        changed = true;
      }
    }
    if (changed) {
      this.saveSessions();
    }
  }
}

export const sessionStore = new SessionStore();
