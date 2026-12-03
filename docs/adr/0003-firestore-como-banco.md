# Firestore como banco, com BigQuery desde o dia 1

Mensagens, **Conversas**, **Carteiras** e filas ficam no Firestore (Firebase, mesmo projeto do Google Cloud). No volume da fase 1 ele custa ~US$ 1 a 2 por **Empresa**/mês, dá tempo real ao painel sem código extra e entra no crédito do trial. Como o Firestore é fraco em relatórios e consultas cruzadas, todos os dados são exportados para o BigQuery desde o início, e as regras de negócio ficam em funções puras, sem depender do Firestore, para que uma troca futura de banco não reescreva a lógica.

## Considered Options

- **MongoDB Atlas**: descartado; o primeiro cluster dedicado (M10) custa ~US$ 100/mês em São Paulo, fixo, fica fora do crédito do Google e exige WebSocket próprio para tempo real.
- **Postgres (Cloud SQL ou Supabase)**: melhor para o CRM da fase 2 (funil, relatórios, joins); fica como destino natural se a fase 2 pedir.

## Consequences

Mensagens vivem em `empresas/{empresaId}/conversas/{conversaId}/mensagens`, para poder arquivar por **Conversa** (estrutura completa no ADR 0009). Quando o histórico crescer, as **Conversas** com mais de 90 a 180 dias vão para o Cloud Storage Coldline por uma rotina noturna, com TTL apagando do Firestore.
