# Telos CRM

Fase 1: só o módulo de atendimento por WhatsApp (`docs/adr/0001-fase-1-somente-atendimento.md`).

- Stack: NestJS (monolito modular, Cloud Run) + Next.js (Firebase App Hosting) + Firebase (Firestore, Auth, Storage, FCM, Realtime Database) no Google Cloud, região `southamerica-east1`. WhatsApp pelo WAHA numa VM separada. IA: Gemini Flash-Lite pelo Vertex AI.
- Monorepo: `apps/api` (NestJS), `apps/web` (Next.js), `packages/contracts` (schemas Zod compartilhados).
- Quadro de arquitetura: https://claude.ai/artifact/HrYQvnrKeJajAQbUrxefpo

## Domínio

- Nomeie tudo do domínio com os termos de `GLOSSARY.md`. Antes de mudar uma área, leia os ADRs de `docs/adr/` que a tocam; se a mudança contradiz um ADR, diga isso antes de seguir.
- No código, termos do domínio ficam em português sem acento, exatamente como no glossário (`carteira`, `rodizio`, `passagemParaHumano`, `Conversa`); termos técnicos ficam em inglês (`service`, `repository`, `controller`, `handler`). Textos de interface em PT-BR.
- "Empresa" é o tenant; "Contato" é quem é atendido. O `empresaId` vem sempre do token do Firebase Auth ou do token do webhook, nunca do corpo da requisição.

## Padrão de código

- TypeScript estrito. Dados que entram de fora (webhook do WAHA, resposta do Gemini, documento do Firestore, corpo HTTP) chegam como `unknown` e passam por um schema Zod antes de virar tipo.
- Schemas Zod em `packages/contracts` são a fonte única de eventos, DTOs e payloads; os tipos saem de `z.infer`, nunca escritos à mão em paralelo.
- Regra de negócio é função pura na pasta `domain/` do módulo: recebe dados, devolve decisão, sem importar Firestore, NestJS ou relógio (passe `agora` como argumento). Exemplos: decidir a distribuição, transição de estado da conversa, fechar a rajada.
- Cada módulo é dono das suas coleções. Outro módulo só o usa pelo `index.ts` público dele ou reagindo aos eventos que ele emite.
- Toda escrita que dispara efeito grava o evento no outbox na mesma transação. Todo consumidor é idempotente: chave pelo `eventId` ou pelo id externo, e `create()` com id determinístico para deduplicar.
- Toda chamada externa (WAHA, Gemini, Cloud Tasks, FCM) tem timeout explícito e retry limitado com backoff, só quando a operação é segura de repetir.
- Erros: lance erros tipados do domínio e trate na borda. Logs estruturados com `traceId` e `empresaId`; texto de mensagem, telefone, CPF e nome do contato ficam fora dos logs.
- Datas gravadas como Timestamp em UTC; conversão para o fuso da Empresa (padrão `America/Sao_Paulo`) só na exibição e no cálculo de jornada.
- Comentários explicam o porquê, quando ele não é óbvio pelo código.

Regras por área ficam em `.claude/rules/` e carregam sozinhas ao mexer nos arquivos delas (`api.md`, `web.md`, `testes.md`).

## Fluxo de trabalho

- Mudança de comportamento começa por teste que falha (skill `tdd`). Regra de domínio sem teste não está pronta.
- Commits no padrão Conventional Commits, com o módulo como escopo: `feat(distribuicao): entrega ao dono da carteira quando elegivel`.
- Antes de dizer que terminou: typecheck, lint e testes passando.

## Regras de engenharia sob demanda

- `docs/agent-rules/release-it.md`: ao adicionar chamada externa, fila, job agendado, health check ou deploy.
- `docs/agent-rules/designing-data-intensive-applications.md`: ao mexer em caminho de escrita, eventos, outbox, consumidores, retry ou esquema de dados.

## Agent skills

### Issue tracker

Issues e specs ficam no GitHub Issues de `victorcorre-IA/telos-crm`, pelo `gh`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: um `GLOSSARY.md` na raiz e ADRs em `docs/adr/`. See `docs/agents/domain.md`.
