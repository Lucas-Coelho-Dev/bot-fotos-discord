# Configuração

Copie `.env.example` para `.env` e preencha. **Nunca** substitua um `.env` existente sem fazer cópia.

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `DISCORD_TOKEN` | sim | — | Token do bot (Developer Portal → Bot → Reset Token). |
| `DISCORD_CLIENT_ID` | sim | — | Application ID. |
| `DISCORD_GUILD_ID` | sim | — | ID do servidor onde os comandos são registrados. |
| `DISCORD_CATEGORY_ID` | não | — | Categoria onde os canais particulares são criados. Se inválida, cria na raiz. |
| `ADMIN_ROLE_ID` | não | — | Cargo que também enxerga todos os canais particulares. |
| `PUBLIC_URL` | recomendado | — | URL HTTPS fixa (ex.: `https://bot-fotos.seu-tailnet.ts.net`). Vazio = Quick Tunnel temporário. |
| `MAX_FILE_SIZE_MB` | não | `10` | Tamanho máximo por foto. Mantenha no limite do Discord para o nível de boost do servidor. |
| `UPTIME_KUMA_PUSH_URL` | não | — | URL de Push do Uptime Kuma. |
| `PORT` | não | `3000` | Porta interna do servidor web. |
| `DATA_DIR` | não | `./data` (`/app/data` no Docker) | Onde ficam `channels.json` e `sessions.json`. |
| `TS_AUTHKEY` | só com Funnel | — | Chave de autenticação do Tailscale (perfil `funnel`). |
| `TS_HOSTNAME` | não | `bot-fotos` | Nome da máquina no Tailscale; define a URL `https://<TS_HOSTNAME>.<tailnet>.ts.net`. |

## Discord Developer Portal

- **Intents privilegiados:** nenhum é necessário. O bot usa só `Guilds`.
- **Permissões do bot no servidor:** Ver Canais, Enviar Mensagens, Inserir Links, Anexar Arquivos, Ler Histórico, Gerenciar Canais. O link de convite gerado pelo bot também pede Gerenciar Cargos; mantenha-a se a criação do canal falhar por falta de permissão ao gravar as permissões do canal.
- **Escopos do convite:** `bot` e `applications.commands`.

## IDs

Ative o Modo Desenvolvedor (Configurações → Avançado) e use "Copiar ID" com o botão direito no servidor, na categoria ou no cargo.
