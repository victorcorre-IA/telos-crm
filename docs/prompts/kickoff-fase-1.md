# Kickoff da fase 1

Três mensagens, cada uma numa sessão nova do Claude Code aberta na raiz do repo. As skills `/to-spec`, `/to-tickets` e `/implement` só rodam quando você digita o comando.

## 1. Spec (uma vez)

```
/to-spec Fase 1 do Telos CRM: o módulo de Atendimento por WhatsApp inteiro, num spec só.

Leia antes de escrever: CLAUDE.md, GLOSSARY.md, todos os ADRs de docs/adr/ e .claude/rules/. O monorepo já existe e está vazio (apps/api NestJS, apps/web Next.js); packages/contracts ainda não existe. Quadro da arquitetura: https://claude.ai/artifact/HrYQvnrKeJajAQbUrxefpo (leia com a ação read do Artifact).

Fluxo que o spec cobre:
1. Contato manda mensagem para uma Linha → WAHA → webhook na API.
2. O webhook valida HMAC e o token da Linha, grava a mensagem e a Conversa, e responde 503 se não gravou, para o WAHA reentregar.
3. A Rajada fecha (8 s após a última, teto de 45 s) → filtros determinísticos (Opt-out, Travas do bot, Contato bloqueado) → Turno da IA com Gemini Flash-Lite no Vertex AI.
4. A IA responde pela única ferramenta de envio, ou faz a Passagem para humano com Briefing da passagem.
5. Distribuição: Dono da carteira se Elegível, senão Rodízio; sem ninguém Elegível, a Conversa fica na Fila.
6. O Atendente responde na Central de Atendimento; o Gestor vê todas as Conversas da Empresa e pode Assumir qualquer uma.

Decisões já tomadas que ainda não estão escritas no repo (entram em Implementation Decisions):
- Envio: um caminho só, enfileirado por Linha, com ritmo anti-ban de 1,2 s + até 0,8 s aleatório entre mensagens, e só entre 7h e 22h no fuso da Empresa; fora da janela, agenda para a abertura.
- IA: uma única ferramenta de envio. Quando um guardrail veta a resposta, o motivo volta para a IA reescrever, com limite de tentativas; esgotado, vira Passagem para humano. Cada Turno da IA grava checkpoint JSON e trace (entrada, prompt, saída, decisão, tokens).
- Travas do bot: as três (força humano no Contato, Dono da conversa humano, silêncio na Conversa) são soltas juntas, na mesma transação, ao devolver ao bot.
- Sem Atendente Elegível: nova tentativa a cada 60 s, 5 vezes; depois alerta o Gestor e a Conversa segue na Fila.
- Elegível = online (presença no Realtime Database com onDisconnect) ∧ Plantão ∧ dentro da Jornada ∧ abaixo da Capacidade (padrão 5).
- Devolução ao rodízio: o Dono da conversa sem resposta em N minutos sai da Conversa por 24 h, no máximo 2 vezes por Conversa.
- Assumir é transação com checagem do dono atual; só o primeiro ganha.
- Todo trabalho agendado carrega a Revisão do atendimento e desiste se ela mudou.
- Eventos: outbox gravado na mesma transação + Cloud Tasks; consumidores idempotentes pelo eventId.
- Central: listener em tempo real só no resumo das Conversas; mensagens paginadas de 30 em 30.
- Contas (ADR 0010): sem cadastro aberto. A Equipe Telos cria a Empresa e o primeiro Gestor; o Gestor ou a Equipe Telos criam os Atendentes pela interface; toda conta nasce com Senha provisória e o primeiro login obriga a trocar. Um Atendente pertence a uma só Empresa.
- Contato novo entra na Carteira de leads (sem Dono da carteira) e suas Conversas vão para o Rodízio; um Gestor transfere o Contato para a Carteira de um Atendente.
- Modelo de dados no ADR 0009: tudo da Empresa embaixo de empresas/{empresaId}, mensagens em conversas/{id}/mensagens.

Fora do escopo: pipeline de vendas, campanhas e disparo em massa, outros canais além do WhatsApp, Neo4j, o job de arquivamento em Coldline e relatórios além do export para BigQuery.

Seams de teste que eu espero: funções puras em domain/ de cada módulo, e a API HTTP rodando contra o Firebase Emulator com o WAHA e o Gemini substituídos por fakes na borda.

A label ready-for-agent ainda não existe no repo: crie com `gh label create ready-for-agent` antes de publicar. O repo é público.
```

## 2. Tickets (uma vez, com o número do spec)

```
/to-tickets #<número do spec>

O primeiro ticket é a bala traçante: uma mensagem chega no webhook (payload real do WAHA salvo como fixture), vira Conversa e mensagem no Firestore do emulador e aparece em tempo real na lista da Central, sem IA e sem Distribuição. Ele inclui só a fundação que esse caminho pede: packages/contracts com os schemas Zod, config validada por Zod, Firebase Emulator, guard do Firebase Auth e login na Central com um Gestor criado por script de seed.

Ordem que imagino para o resto (ajuste os bloqueios se discordar): contas (Equipe Telos cria Empresa e Gestor, Gestor cria Atendentes, troca obrigatória da Senha provisória) → resposta do Atendente pela Central com o envio no ritmo anti-ban → Distribuição (carteira, Rodízio, Fila) → Assumir e visão do Gestor → Rajada + Turno da IA → Passagem para humano com Briefing → sem Elegível e Devolução ao rodízio → Opt-out → Dockerfile e deploy no Cloud Run.
```

## 3. Implementação (uma sessão nova por ticket)

```
/implement #<número do ticket>

Antes de dizer que terminou: pnpm typecheck, pnpm lint e pnpm test passando na raiz, e commit em Conventional Commits com o módulo como escopo. Não faça push. Recursos reais no Google Cloud (projeto, VM, Secret Manager, deploy) só depois de me perguntar; no desenvolvimento use os emuladores e o WAHA em Docker local.
```
