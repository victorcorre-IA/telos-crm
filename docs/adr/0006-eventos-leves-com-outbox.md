# Arquitetura orientada a eventos leve: estado no documento, outbox para reagir

O documento da **Conversa** no Firestore é a fonte da verdade. Toda mudança relevante grava, na mesma transação, um evento numa coleção de outbox (`message.received`, `handoff.requested`, `conversation.assigned`...); os módulos reagem a esses eventos, e o que precisa de atraso, retry ou prazo (fim da **Rajada**, nova tentativa de **Distribuição**, **Devolução ao rodízio**) vai pelo Cloud Tasks chamando a própria API. Todo consumidor é idempotente e todo evento leva um `traceId`, porque a entrega é "pelo menos uma vez" e sem ordem garantida.

## Considered Options

- **Event sourcing puro** (estado reconstruído a partir dos eventos) e **Kafka/Pub/Sub como barramento central**: descartados; peso e complexidade sem retorno na fase 1.
