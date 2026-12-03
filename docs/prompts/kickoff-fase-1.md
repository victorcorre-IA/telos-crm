# Kickoff da fase 1

Três mensagens, cada uma numa sessão nova do Claude Code aberta na raiz do repo. As skills `/to-spec`, `/to-tickets` e `/implement` só rodam quando você digita o comando.

## 1. Spec (uma vez)

```
/to-spec Fase 1 do Telos CRM: o módulo de Atendimento por WhatsApp inteiro, num spec só.

Leia antes de escrever: CLAUDE.md, GLOSSARY.md, todos os ADRs de docs/adr/ e .claude/rules/. O monorepo já existe e está vazio (apps/api NestJS, apps/web Next.js); packages/contracts ainda não existe. Quadro da arquitetura: https://claude.ai/artifact/HrYQvnrKeJajAQbUrxefpo (leia com a ação read do Artifact).

Fluxo que o spec cobre:
1. Contato manda mensagem para uma Linha → WAHA → webhook na API.
2. O webhook valida o HMAC sobre o corpo bruto e resolve a Empresa e a Linha pelo token. Grava a mensagem, a Conversa e o evento `message.received` no outbox na mesma transação. Responde `200` quando o commit é confirmado ou a mensagem já foi recebida. Uma falha transitória sem confirmação de gravação retorna `503`, e o WAHA tem novas tentativas configuradas.
3. A Rajada fecha (8 s após a última, teto de 45 s) → filtros determinísticos (Opt-out, Travas do bot, Contato bloqueado) → Turno da IA com Gemini Flash-Lite no Vertex AI.
4. A IA responde pela única ferramenta de envio, ou faz a Passagem para humano com Briefing da passagem.
5. Distribuição: Dono da carteira se Elegível, senão Rodízio; sem ninguém Elegível, a Conversa fica na Fila.
6. O Atendente responde na Central de Atendimento; o Gestor vê todas as Conversas da Empresa e pode Assumir qualquer uma.

Decisões já tomadas que ainda não estão escritas no repo (entram em Implementation Decisions):
- Envio: um caminho só para Atendentes e IA, enfileirado por Linha, com ritmo anti-ban de 1,2 s + até 0,8 s aleatório entre mensagens. O espaçamento vale com tarefas concorrentes ou entregues fora de ordem. Envia só entre 7h e 22h no fuso da Empresa. Fora da janela, agenda para a abertura. Se o WAHA der timeout com resultado desconhecido, define como confirmar o envio ou tratar a incerteza antes de repetir a chamada.
- Opt-out: o pedido inequívoco bloqueia o envio desde a primeira fatia de resposta humana. Revalida o bloqueio antes de chamar o WAHA, inclusive para mensagens já enfileiradas. O pedido ambíguo entra na fatia de Passagem para humano.
- IA: uma única ferramenta de envio. Quando um guardrail veta a resposta, o motivo volta para a IA reescrever, com limite de tentativas; esgotado, vira Passagem para humano. Cada Turno da IA grava checkpoint JSON e trace (entrada, prompt, saída, decisão, tokens).
- Ativação do Pré-atendimento: habilita o envio pela IA depois de testar a Passagem para humano com Briefing, incluindo falha do modelo e esgotamento das tentativas dos guardrails.
- Travas do bot: as três (força humano no Contato, Dono da conversa humano, silêncio na Conversa) são soltas juntas, na mesma transação, ao devolver ao bot.
- Sem Atendente Elegível: nova tentativa a cada 60 s, 5 vezes; depois alerta o Gestor e a Conversa segue na Fila.
- Elegível = online (presença no Realtime Database com onDisconnect) ∧ Plantão ∧ dentro da Jornada ∧ abaixo da Capacidade (padrão 5).
- Devolução ao rodízio: o Dono da conversa sem resposta em N minutos sai da Conversa por 24 h, no máximo 2 vezes por Conversa.
- Assumir é transação com checagem do dono atual; só o primeiro ganha.
- Todo trabalho agendado carrega a Revisão do atendimento e desiste se ela mudou.
- Eventos: grava o outbox na mesma transação desde a bala traçante. A primeira fatia que consumir eventos precisa recuperar os registros que ficaram pendentes entre o commit e o agendamento no Cloud Tasks. Consumidores são idempotentes pelo `eventId`.
- Central: listener em tempo real só no resumo das Conversas; mensagens paginadas de 30 em 30.
- Contas (ADR 0010): sem cadastro aberto. A Equipe Telos cria a Empresa e o primeiro Gestor. O Gestor ou a Equipe Telos criam os Atendentes pela interface. Toda conta nasce com Senha provisória e só tem acesso ao fluxo de troca até concluir o primeiro acesso. Um Atendente pertence a uma só Empresa. Aplica a trava na API e nas regras do Firestore. Testa a desativação e a redução de permissões com uma sessão já aberta, tanto na API quanto na leitura direta do Firestore.
- Contato novo entra na Carteira de leads (sem Dono da carteira) e suas Conversas vão para o Rodízio; um Gestor transfere o Contato para a Carteira de um Atendente.
- Modelo de dados no ADR 0009: tudo da Empresa embaixo de empresas/{empresaId}, mensagens em conversas/{id}/mensagens.
- Deploy: o export para BigQuery deve funcionar no primeiro deploy com dados reais, conforme o ADR 0003.

Fora do escopo: pipeline de vendas, campanhas e disparo em massa, outros canais além do WhatsApp, Neo4j, o job de arquivamento em Coldline e relatórios além do export para BigQuery.

Seams de teste que eu espero: funções puras em `domain/` de cada módulo, API HTTP contra o Firebase Emulator com fakes nas bordas externas quando necessário, regras do Firestore exercitadas pelo SDK cliente e um teste no navegador para o fluxo da bala traçante. A fixture cobre o contrato do webhook de forma repetível. O WAHA em Docker local permite conferir a integração com a sessão NOWEB e a configuração de reentrega.

A label ready-for-agent ainda não existe no repo: crie com `gh label create ready-for-agent` antes de publicar. O repo é público.
```

## 2. Tickets (uma vez, com o número do spec)

```
/to-tickets #<número do spec>

O primeiro ticket é a bala traçante. Uma mensagem chega no webhook com um payload real do WAHA NOWEB, capturado no Docker local e sanitizado para uso como fixture no repositório público. A mensagem vira Conversa e mensagem no Firestore do emulador e aparece em tempo real na lista da Central. A fundação inclui `packages/contracts` com os schemas Zod, configuração validada por Zod, Firebase Emulator, guard do Firebase Auth, regras do Firestore e login com um Gestor criado por script de seed. IA e Distribuição entram nas fatias seguintes.

Critérios de aceite da bala traçante:
- O webhook aceita a fixture assinada e rejeita HMAC, token ou sessão incompatíveis. O WAHA local está configurado para tentar novamente quando recebe `503`.
- A primeira mensagem cria o Contato na Carteira de leads, a Conversa em Aguardando humano e o evento `message.received`. A Central exibe o resumo da Conversa sem recarregar a página.
- Duas entregas concorrentes da mesma mensagem deixam uma única mensagem, uma única atualização da Conversa e um único evento no outbox. Em falha de commit, o webhook responde `503` e o retry converge para o mesmo resultado.
- As regras do Firestore permitem a consulta do Gestor na própria Empresa, negam leitura de outra Empresa e negam escrita direta pelo navegador.

Ordem dos tickets:
1. Bala traçante com o login e a visão básica do Gestor.
2. Contas com criação de Empresa, Gestor e Atendentes, troca de Senha provisória e autorização na API e no Firestore.
3. Assumir e responder pela Central, incluindo as permissões do Gestor e do Atendente, envio no ritmo anti-ban, recuperação do outbox e Opt-out inequívoco.
4. Distribuição por Dono da carteira, Carteira de leads, Rodízio e Fila.
5. Sem Elegível e Devolução ao rodízio.
6. Rajada e Turno da IA, com o envio da IA desabilitado até validar a Passagem para humano.
7. Passagem para humano com Briefing da passagem e Opt-out ambíguo.
8. Dockerfile, deploy no Cloud Run e export para BigQuery no primeiro deploy com dados reais.
```

## 3. Implementação (uma sessão nova por ticket)

```
/implement #<número do ticket>

Antes de começar a bala traçante, mostre o plano com arquivos, schemas Zod e interfaces públicas que os testes vão exercitar. Espere meu ok antes de implementar.

Antes de dizer que terminou, confirme `pnpm typecheck`, `pnpm lint` e `pnpm test` passando na raiz, teste para cada nova regra de domínio e commit em Conventional Commits com o módulo como escopo. Diga o que ficou pronto, como ver funcionando e qual é a próxima fatia, e pare.

Publique na main somente quando eu autorizar nesta sessão. Recursos reais no Google Cloud (projeto, VM, Secret Manager, deploy e BigQuery) só depois de me perguntar. No desenvolvimento, use os emuladores e o WAHA em Docker local.
```
