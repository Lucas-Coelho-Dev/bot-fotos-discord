# Segurança e privacidade

## O que é protegido e como

| Risco | Proteção | Onde |
|---|---|---|
| Arquivo malicioso disfarçado de foto | Tipo real verificado pelos primeiros bytes (JPEG, PNG, WebP, HEIC). A extensão do anexo vem do tipo detectado, nunca do nome enviado. | `imageValidation.ts`, `server.ts` |
| Fotos grandes demais / consumo de memória | Limite por foto (`MAX_FILE_SIZE_MB`, padrão 10), no máximo 3 por envio, `mem_limit` no Compose. | `config.ts`, `server.ts`, `docker-compose.yml` |
| Menções indesejadas (`@everyone`, cargos, usuários) | `allowedMentions` só permite o colaborador dono da sessão; texto do cliente tem markdown escapado e menções neutralizadas. | `server.ts`, `textSanitizer.ts` |
| Campos enormes ou com quebras de linha | Máximo de 80 caracteres; caracteres de controle e invisíveis removidos. | `textSanitizer.ts` |
| Abuso de um link | 10 envios por link a cada 10 minutos. | `rateLimiter.ts` |
| Adivinhar links | Token aleatório de 128 bits; formato validado antes de consultar. | `sessionStore.ts` |
| Sessão acessar outro canal | O canal de destino vem da sessão gravada no servidor; o navegador não escolhe. | `server.ts` |
| Fotos caindo em canal público | `/foto` só gera link dentro de um canal particular registrado, pelo dono do canal (ou cargo `ADMIN_ROLE_ID`/administrador), e só no servidor `DISCORD_GUILD_ID`. | `commands/foto.ts` |
| Localização e metadados das fotos | A página reduz e recodifica as fotos no celular; o JPEG enviado não leva EXIF (GPS, modelo do aparelho). Exceção: HEIC que o navegador não consegue abrir vai como original. | `public/app.js` |
| Reuso de link vencido | Sessão expirada é recusada e apagada no acesso, na carga do arquivo e na limpeza horária. | `sessionStore.ts` |
| Dados pessoais nos logs | Logs registram só quantidade de fotos e ID do canal; nome e unidade do cliente não são logados; tokens não são logados. | `server.ts` |
| Corrupção dos arquivos de dados | Gravação atômica, `.bak`, arquivo danificado preservado como `.corrupt-<data>`; `/health` mostra `persistenceOk`. | `jsonFile.ts` |
| Acesso direto sem HTTPS | Porta publicada só em `127.0.0.1`. Acesso externo apenas pelo túnel HTTPS. | `docker-compose.yml` |
| Detalhes internos em erros | Erros da API em português e genéricos; detalhes só no log. | `server.ts` |
| Arquivos de dados legíveis por outros usuários | Gravados com permissão `600`, contêiner roda como usuário `node`. | `jsonFile.ts`, `Dockerfile` |

## Pendências conhecidas (aguardando decisão)

- Não há comando para revogar um link antes de 24 h.
- Fastify 4 e `@fastify/static` 7 têm avisos de segurança cuja correção exige migração de versão maior (Fastify 5). Os avisos restantes não se aplicam diretamente a este uso (não há `trustProxy` nem rotas protegidas por caminho), mas a migração está no roadmap.
- `cloudflared` 2023.10.0 embutido está fora da janela de suporte da Cloudflare (relevante só no modo Quick Tunnel).

## Regras de operação

- Nunca envie o `.env` ao GitHub (já está no `.gitignore`).
- Se o token do bot vazar, gere outro no Discord Developer Portal e atualize o `.env`.
- O `TS_AUTHKEY` só é necessário no primeiro login do Tailscale; depois pode ser removido do `.env`.
