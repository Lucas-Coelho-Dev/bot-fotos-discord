/**
 * Limitador simples em memória (janela deslizante) por chave.
 * Suficiente para um único processo; não precisa de dependências.
 */
export class RateLimiter {
  private hits: Map<string, number[]> = new Map();

  constructor(private readonly maxHits: number, private readonly windowMs: number) {
    setInterval(() => this.prune(), windowMs).unref();
  }

  /** Registra uma tentativa. Retorna false se o limite já foi atingido. */
  public tryConsume(key: string): boolean {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.maxHits) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  private prune(): void {
    const now = Date.now();
    for (const [key, times] of this.hits.entries()) {
      const recent = times.filter((t) => now - t < this.windowMs);
      if (recent.length === 0) this.hits.delete(key);
      else this.hits.set(key, recent);
    }
  }
}
