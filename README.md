# 📸 Discord Photo Bot

Bot do Discord para receber fotos de clientes, colaboradores e lojas pelo celular, sem que a pessoa precise ter conta no Discord.

O colaborador gera um QR Code no seu canal particular; quem recebe o QR abre uma página, informa nome e unidade, escolhe até 3 fotos e elas chegam direto no canal do colaborador.

**Tecnologias:** Node.js 22, TypeScript, discord.js 14, Fastify 4, Docker Compose, Tailscale Funnel (URL fixa) ou Cloudflare Quick Tunnel (testes).

## Como funciona

1. **Painel** — um administrador roda `/setup-painel`; o bot publica uma mensagem com o botão **Criar / Acessar meu Canal Particular**.
2. **Canal particular** — cada colaborador clica e recebe `#privado-<nome>`, visível só para ele, o bot e o cargo admin opcional. Clicar de novo apenas mostra o canal existente.
3. **QR Code** — no seu canal particular, o colaborador roda `/foto` (em outros canais o bot recusa, para proteger as fotos dos clientes; o cargo admin também pode usar nos canais particulares). O bot cria um link válido por **24 horas** e mostra o QR Code e o link direto. O mesmo link aceita vários envios nesse período.
4. **Página de envio** — tema escuro inspirado no Discord; câmera ou galeria; prévia e remoção; até 3 fotos por envio, reduzidas automaticamente no celular (2560 px, sem metadados de localização); barra de progresso; mensagens de erro claras.
5. **Entrega** — o servidor confere a sessão, os campos e o **tipo real** de cada imagem, e publica no canal um embed com nome, unidade, data/hora e quantidade, mencionando só o colaborador.

## Início rápido (Docker)

```bash
cp .env.example .env     # preencha as credenciais
docker compose --profile funnel up -d --build
docker compose ps        # aguarde "healthy"
```

Passo a passo completo, inclusive no **UmbrelOS** e com **Tailscale Funnel**, em [docs/DEPLOY.md](docs/DEPLOY.md).

## Desenvolvimento

```bash
npm ci
npm run dev        # recarrega ao salvar
npm test           # testes automatizados (node:test) + teste de fumaça
npm run typecheck  # checagem de tipos do código e dos testes
npm run build && npm start
```

Os testes usam uma pasta temporária e nunca tocam em `data/`.

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Módulos, fluxo e decisões de projeto |
| [docs/CONFIGURACAO.md](docs/CONFIGURACAO.md) | Todas as variáveis do `.env` e permissões do Discord |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Implantação (UmbrelOS, Linux, VPS) com URL fixa |
| [docs/OPERACAO.md](docs/OPERACAO.md) | Logs, `/health`, Uptime Kuma, backup, problemas comuns |
| [docs/SEGURANCA.md](docs/SEGURANCA.md) | Proteções implementadas e pendências |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Próximas melhorias e decisões em aberto |

## Dados

`channels.json` (vínculo colaborador → canal) e `sessions.json` (links ativos) ficam em `/app/data`, no volume Docker `bot_fotos_data`. As fotos **não** são gravadas em disco.

> Nunca envie o `.env` ao GitHub e nunca rode `docker compose down -v` (apaga os volumes).
