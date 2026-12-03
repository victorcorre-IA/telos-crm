# Arquitetura orientada a eventos leve: estado no documento, outbox para reagir

O documento da **Conversa** no Firestore é a fonte da verdade. Toda mudança relevante grava, na mesma transação, um evento numa coleção de outbox (`message.received`, `handoff.requested`, `conversation.assigned`...); os módulos reagem a esses eventos, e o que precisa de atraso, retry ou prazo (fim da **Rajada**, nova tentativa de **Distribuição**, **Devolução ao rodízio**) vai pelo Cloud Tasks chamando a própria API. Todo consumidor é idempotente e todo evento leva um `traceId`, porque a entrega é "pelo menos uma vez" e sem ordem garantida.

## Considered Options

- **Event sourcing puro** (estado reconstruído a partir dos eventos) e **Kafka/Pub/Sub como barramento central**: descartados; peso e complexidade sem retorno na fase 1.

## Envios pela Central

A API grava a resposta pendente e o evento de envio na mesma transação. A publicação direta agenda no Cloud Tasks. O Cloud Scheduler chama `POST /interno/envios/recuperar` para reencontrar eventos que ficaram pendentes entre a transação e o agendamento. Os dois caminhos internos exigem OIDC da conta de serviço configurada. O ambiente local usa o mesmo processamento e recupera o outbox no emulador.

A transação de consumo valida a Revisão do atendimento, o Dono da conversa e o Opt-out, e reserva a Linha antes da chamada ao WAHA. A reserva serializa os envios e o primeiro evento pendente da Linha tem preferência. O próximo envio respeita o intervalo de 1,2 a 2 s e a janela de 7h a 22h no fuso da Empresa. Numa falha com resultado desconhecido ou se a reserva expirar, a Central mostra que o envio ficou sem confirmação. A recuperação do outbox preserva esse resultado e evita reenviar a mensagem automaticamente.

A confirmação gravada nesta fatia corresponde ao aceite do WAHA. O estado do envio aparece no histórico paginado, e a Central escuta em tempo real o resumo da Conversa.
