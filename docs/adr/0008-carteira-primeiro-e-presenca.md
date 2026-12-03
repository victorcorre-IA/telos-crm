# Distribuição: carteira primeiro, e estar online conta

A **Distribuição** entrega a **Conversa** ao **Dono da carteira** quando ele está **Elegível**; senão, ao **Rodízio**. Diferente do DeskcommCRM (cujo roteamento ignora a carteira e trata presença como só informativa), aqui estar online faz parte de **Elegível**, medido pela presença do Firebase Realtime Database (`onDisconnect`), porque a regra do negócio é "se o dono estiver offline, vai para a fila".

## Consequences

A presença precisa ser confiável: um sinal falso de offline tira **Conversas** do **Dono da carteira** sem motivo. O DeskcommCRM removeu um auto-offline justamente porque o sinal derrubava todo mundo; testar esse caminho antes de ligar.
