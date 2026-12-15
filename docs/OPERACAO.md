# Operação

## Comandos do dia a dia

| Para | Comando |
|---|---|
| Ver estado | `docker compose ps` |
| Ver logs | `docker compose logs -f --tail=200 bot-fotos` |
| Reiniciar o bot | `docker compose restart bot-fotos` |
| Parar tudo (mantém dados) | `docker compose --profile funnel stop` |
| Saúde detalhada | `curl -s http://127.0.0.1:3000/health` |

## `/health`

```json
{ "status": "ok", "discordReady": true, "tunnelReady": true, "persistenceOk": true, "activeSessions": 4 }
```

- `discordReady: false` → bot desconectado do Discord (token errado, Discord fora, sem internet).
- `tunnelReady: false` → a URL pública não responde (Funnel parado, Tailscale deslogado, sem internet). Com URL fixa, isso é detectado após 3 verificações seguidas (cerca de 3 minutos).
- `persistenceOk: false` → erro ao ler/gravar `channels.json` ou `sessions.json` (veja os logs).

HTTP 200 só quando Discord e URL pública estão OK; caso contrário 503. O Docker marca o contêiner como `unhealthy`, mas **não** o reinicia (de propósito).

## Uptime Kuma

1. Crie um monitor do tipo **Push** com intervalo de 60 s e tolerância de 2–3 batidas perdidas (evita alarme falso em quedas curtas).
2. Coloque a URL de Push em `UPTIME_KUMA_PUSH_URL` e reinicie o bot.

O bot só envia o heartbeat quando Discord e URL pública estão OK. Falta de batidas significa: processo parado, Discord desconectado ou URL pública fora do ar.

## Backup

Os dados importantes estão no volume `bot_fotos_data` (vínculos colaborador → canal; as sessões vencem em 24 h).

```bash
mkdir -p ~/backups
docker run --rm -v bot_fotos_data:/data -v ~/backups:/backup alpine \
  tar czf /backup/bot_fotos_data-$(date +%F).tgz -C /data .
```

Restaurar (com o bot parado):

```bash
docker compose stop bot-fotos
docker run --rm -v bot_fotos_data:/data -v ~/backups:/backup alpine \
  sh -c 'tar xzf /backup/bot_fotos_data-AAAA-MM-DD.tgz -C /data && chown -R 1000:1000 /data'
docker compose start bot-fotos
```

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Cliente vê "Link expirado" | Passaram 24 h | Colaborador roda `/foto` de novo. |
| Cliente vê erro da Cloudflare/Tailscale | URL pública fora | `/health`, logs do `tailscale`, internet do servidor. |
| "Cada foto pode ter no máximo 10 MB" | Foto grande | Enviar outra foto ou tirar com resolução menor. |
| Colaborador ganhou canal duplicado | `channels.json` perdido | Veja se há `channels.json.corrupt-*` ou `.bak` no volume e o log de inicialização. |
| `/foto` responde "só funciona dentro do seu canal particular" | Comando usado fora do canal particular | Usar o botão do painel e rodar `/foto` no canal `privado-...`. |
| `/foto` responde "link público indisponível" | URL pública ainda subindo | Aguarde 1–2 min e repita. |
| Log "O endereço do túnel ainda não aparece no DNS" | Endereço trycloudflare novo ainda propagando (comum nos primeiros minutos, principalmente no Windows) | Nada: o bot espera até ~10 min antes de recriar o túnel. A verificação usa DNS públicos (1.1.1.1/8.8.8.8) antes do DNS do computador. |
| Arquivo `*.corrupt-*` no volume | Arquivo de dados danificado | Os dados foram restaurados do `.bak` (veja o log). Guarde o arquivo para análise e apague depois. |
