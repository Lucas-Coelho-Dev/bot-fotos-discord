# Roadmap

Itens avaliados na auditoria de 09/12/2026. Nada aqui é obrigatório sem aprovação.

## Aguardando decisão

| Item | Benefício | Complexidade | Prioridade |
|---|---|---|---|
| Restringir `/foto` ao canal particular do dono (+ cargo admin) e ao servidor configurado | Fotos de clientes nunca caem em canal público | Baixa | Alta |
| Revogar link antes de 24 h (`/foto-encerrar` ou botão) | Encerrar atendimento; conter link vazado | Baixa | Alta |
| Reduzir fotos no celular antes do envio (ex.: 2560 px, JPEG 85%) | Envio mais rápido, nunca passa do limite, corrige orientação e HEIC | Média | Média |
| Restringir criação de canal a um cargo de colaboradores | Evita canais para qualquer membro | Baixa | Média |
| Migrar para Fastify 5 | Fecha os avisos de segurança restantes | Média | Média |

## Melhorias futuras

| Item | Benefício | Complexidade | Custo/infra | Prioridade |
|---|---|---|---|---|
| `/sessoes`: links ativos do colaborador | Visibilidade | Baixa | Nenhum | Média |
| Canal de log administrativo (falhas, reinícios) | Problemas visíveis no Discord | Baixa | Nenhum | Média |
| Estatísticas sem dados pessoais (contagem por dia/colaborador) | Acompanhar uso | Baixa–média | JSON pequeno | Média |
| Personalização (nome, cores, textos) via `.env` | Identidade visual | Baixa | Nenhum | Baixa |
| Remover dependência do Google Fonts e liberar zoom na página | Privacidade e acessibilidade | Baixa | Nenhum | Baixa |
| Categorias de atendimento | Organização | Média | Nenhum | Baixa |
| Histórico/relatório de atendimentos | Auditoria | Média | Guarda dados pessoais (LGPD) | Baixa |
| Painel administrativo web | Gestão fora do Discord | Alta | Nova superfície de ataque | Baixa |
| Vários servidores Discord | Reuso | Média–alta | Persistência por servidor | Baixa |
