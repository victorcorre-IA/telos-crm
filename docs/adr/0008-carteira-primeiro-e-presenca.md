# Distribuição: carteira primeiro, e estar online conta

A **Distribuição** entrega a **Conversa** ao **Dono da carteira** quando ele está **Elegível**; senão, ao **Rodízio**. Diferente do DeskcommCRM (cujo roteamento ignora a carteira e trata presença como só informativa), aqui estar online faz parte de **Elegível**, medido pela presença do Firebase Realtime Database (`onDisconnect`), porque a regra do negócio é "se o dono estiver offline, vai para a fila".

## Consequences

A presença precisa ser confiável: um sinal falso de offline tira **Conversas** do **Dono da carteira** sem motivo. O DeskcommCRM removeu um auto-offline justamente porque o sinal derrubava todo mundo; testar esse caminho antes de ligar.

## Operação

A primeira mensagem de um Atendimento em Aguardando humano solicita a Distribuição no outbox. Para uma Conversa que já estava na Fila antes dessa implantação, a próxima mensagem solicita a primeira Distribuição. A mesma Revisão do atendimento mantém uma única solicitação. O resultado fica registrado por evento. Uma tentativa sem ninguém Elegível mantém a Conversa na Fila, ordenada pela mensagem mais antiga sem resposta.

A Central registra uma conexão por aba no Realtime Database. O servidor remove essa conexão no `onDisconnect`. A Distribuição usa a presença observada no início da tentativa e confere a revisão de acesso, o Plantão, a Jornada e a Capacidade do perfil no Firestore. A atribuição, a atualização dos contadores e o consumo do evento são gravados na mesma transação.

A Jornada semanal segue o fuso da Empresa, com início inclusivo e fim exclusivo. Um horário de fim anterior ao início pertence ao dia seguinte. Um perfil sem Jornada configurada ou com Plantão desligado fica fora da Distribuição automática. O Gestor configura Jornada e Capacidade e transfere Contatos entre Carteiras. Cada Atendente controla seu próprio Plantão. A mudança de Carteira orienta o próximo Atendimento em Fila e preserva a responsabilidade de uma Conversa já assumida.

A publicação direta usa Cloud Tasks com o usuário de serviço configurado para OIDC. O Cloud Scheduler chama `POST /interno/distribuicao/recuperar` para repor pedidos do outbox que ficaram sem tarefa. Fora do emulador, use a URL do Realtime Database em `FIREBASE_DATABASE_URL` na API e `NEXT_PUBLIC_FIREBASE_DATABASE_URL` no painel. A API usa a identidade do serviço para consultar a presença.
