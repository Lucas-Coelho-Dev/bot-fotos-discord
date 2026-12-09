# Arquitetura

Um único processo Node.js 22 (TypeScript compilado para `dist/`) faz três coisas: conecta o bot ao Discord, serve a página de envio e a API (Fastify) e, quando não há URL fixa, mantém um Cloudflare Quick Tunnel.

```
Celular ──HTTPS──► URL pública ──► Fastify :3000 ──► Discord (canal particular)
                   (Tailscale Funnel,     │
                    túnel nomeado ou      ├── data/sessions.json
                    Quick Tunnel)         └── data/channels.json
```

## Módulos

| Arquivo | Responsabilidade |
|---|---|
| `src/index.ts` | Ordem de inicialização, encerramento limpo, captura de erros não tratados. |
| `src/config.ts` | Variáveis de ambiente (ver `CONFIGURACAO.md`). |
| `src/bot.ts` | Cliente Discord (intent `Guilds`), registro dos comandos, roteamento das interações, ouvintes de erro/reconexão. |
| `src/commands/setup.ts` | `/setup-painel`: publica o painel com o botão. |
| `src/interactions/channelButton.ts` | Cria ou indica o canal particular; trava contra clique duplo. |
| `src/commands/foto.ts` | Confere se o canal é o canal particular de quem executou (ou cargo admin) e cria a sessão de 24 h e o QR Code. |
| `src/server.ts` | Página, API de sessão, QR para desktop, upload, `/health`, tratamento de erros. |
| `src/services/sessionStore.ts` | Sessões (token de 128 bits) em memória + `sessions.json`. |
| `src/services/channelStore.ts` | Vínculo colaborador → canal em `channels.json`. |
| `src/services/jsonFile.ts` | Leitura/gravação atômica com `.bak` e preservação de arquivos corrompidos. |
| `src/services/imageValidation.ts` | Tipo real da imagem pela assinatura dos bytes. |
| `src/services/textSanitizer.ts` | Limpeza dos campos e neutralização de menções/markdown. |
| `src/services/rateLimiter.ts` | Limite de envios por link (em memória). |
| `src/services/tunnel.ts` | URL pública: fixa (`PUBLIC_URL`, monitorada) ou Quick Tunnel (com autorrecuperação). |
| `src/services/uptimeKuma.ts` | Heartbeat a cada 60 s quando Discord e URL pública estão OK. |
| `public/` | Página de envio (HTML/CSS/JS puro). |

## Fluxo

1. Admin roda `/setup-painel` → painel com botão.
2. Colaborador clica → bot cria `privado-<nome>` (visível para ele, o bot e o cargo admin opcional) e grava o vínculo.
3. Colaborador roda `/foto` no próprio canal particular (em qualquer outro canal o bot recusa) → sessão de 24 h ligada a `canal + usuário + servidor` → QR Code e link.
4. Cliente abre o link, preenche nome e unidade, escolhe até 3 fotos. A página reduz cada foto no próprio celular (lado maior até 2560 px, JPEG 85%, orientação corrigida, sem metadados).
5. Servidor valida sessão, limites, tipo real das imagens e campos; envia ao canal **gravado na sessão** com embed e menção apenas ao colaborador.

## Decisões

- **Sem banco de dados.** Volume baixo (dezenas de envios por dia); dois JSON pequenos com gravação atômica bastam.
- **As fotos não são gravadas em disco.** Ficam em memória só durante o envio ao Discord.
- **URL fixa é o modo de produção.** O Quick Tunnel muda de endereço a cada início e invalida QR Codes já entregues; fica como modo de teste.
