# Implantação

Forma recomendada: **Docker Compose + Tailscale Funnel** (URL HTTPS fixa e gratuita). Funciona igual no UmbrelOS, em qualquer Linux com Docker e numa VPS.

> Por que não o Quick Tunnel? O endereço `*.trycloudflare.com` muda a cada reinício do contêiner. Os QR Codes já entregues passam a apontar para um endereço morto. Use-o só para testes.

## 1. Preparar o Tailscale (uma vez, no navegador)

1. Crie uma conta gratuita em https://login.tailscale.com.
2. **DNS** (https://login.tailscale.com/admin/dns): ative **MagicDNS** e **HTTPS Certificates**. Anote o nome do tailnet (ex.: `tail1234.ts.net`).
3. **Funnel**: no editor de política (https://login.tailscale.com/admin/acls), confirme que existe o atributo `funnel` em `nodeAttrs`. Contas novas já vêm com ele; se não houver, adicione:
   ```json
   "nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]
   ```
4. **Chave** (https://login.tailscale.com/admin/settings/keys): gere uma *auth key* (pode ser de uso único). Ela é usada só no primeiro login.

A URL final será `https://<TS_HOSTNAME>.<seu-tailnet>.ts.net`, por exemplo `https://bot-fotos.tail1234.ts.net`.

## 2. Configurar o `.env`

```env
DISCORD_TOKEN=...
DISCORD_CLIENT_ID=...
DISCORD_GUILD_ID=...
DISCORD_CATEGORY_ID=...
PUBLIC_URL=https://bot-fotos.tail1234.ts.net
TS_AUTHKEY=tskey-auth-...
TS_HOSTNAME=bot-fotos
MAX_FILE_SIZE_MB=10
```

Detalhes de cada variável em `CONFIGURACAO.md`.

## 3. Subir

```bash
docker compose --profile funnel up -d --build
docker compose ps
docker compose logs -f bot-fotos
```

Em até ~2 minutos `docker compose ps` deve mostrar `bot-fotos` como **healthy**. Teste no celular (fora do Wi-Fi): `https://bot-fotos.<tailnet>.ts.net/health`.

Volumes criados (não apague):
- `bot_fotos_data`: vínculos de canais e sessões;
- `bot_fotos_tailscale`: identidade da máquina no Tailscale (mantém a mesma URL).

## UmbrelOS (Acer)

O UmbrelOS já roda Docker. O bot não é um app da loja do Umbrel; ele roda ao lado, como pilha Compose.

1. Depois de instalar o UmbrelOS no SSD, acesse por SSH a partir de outro computador da rede:
   ```bash
   ssh umbrel@umbrel.local   # senha = senha do painel do Umbrel
   ```
2. Confirme as ferramentas: `docker --version`, `docker compose version`, `git --version`. Em algumas versões é preciso `sudo docker ...`.
3. Coloque o projeto numa pasta de dados do usuário:
   ```bash
   mkdir -p ~/bots && cd ~/bots
   git clone https://github.com/Lucas-Coelho-Dev/bot-fotos-discord.git
   cd bot-fotos-discord
   cp .env.example .env && nano .env
   docker compose --profile funnel up -d --build
   ```
4. Depois da **primeira atualização do UmbrelOS**, confirme com `docker compose ps` que os contêineres voltaram sozinhos (`restart: unless-stopped`).

Alternativa sem terminal: instalar o app **Portainer** pela loja do Umbrel e criar uma Stack com o `docker-compose.yml`. O arquivo `tailscale/serve.json` precisa existir no servidor, então o caminho por SSH é o mais simples.

> Se o app Tailscale da loja do Umbrel estiver instalado, não há conflito: o contêiner do bot entra no tailnet como uma máquina separada (`bot-fotos`).

## Linux genérico / VPS (Ubuntu ou Debian)

1. Instale Docker: https://docs.docker.com/engine/install/
2. Mesmos passos 2 e 3 acima, em `/home/<usuario>/bots/bot-fotos-discord`.
3. Firewall: não é preciso abrir nenhuma porta de entrada (o Funnel sai pela internet). Mantenha só o SSH.

Oracle Cloud Always Free é uma opção gratuita: escolha Ubuntu, instância pequena basta (o bot usa cerca de 100–200 MB de RAM).

## Sem Docker (PM2)

Funciona, mas não é o caminho recomendado: exige Node.js 22 e Tailscale instalados no sistema, e `tailscale funnel 3000` configurado à parte. Use `npm ci && npm run build && pm2 start dist/index.js --name bot-fotos`.

## Atualizar

```bash
cd ~/bots/bot-fotos-discord
git pull
docker compose --profile funnel up -d --build
```

Os volumes e o `.env` são preservados. **Nunca** use `docker compose down -v` (o `-v` apaga os volumes).

## Só para testes: Quick Tunnel

Deixe `PUBLIC_URL` vazio e rode `docker compose up -d --build` (sem o perfil `funnel`). Uma URL `trycloudflare.com` aparece nos logs; ela muda a cada reinício.
