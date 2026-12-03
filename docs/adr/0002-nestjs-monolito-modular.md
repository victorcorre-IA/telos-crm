# Backend NestJS como monolito modular, painel em Next.js

O backend é uma única aplicação NestJS dividida em módulos (canais, conversas, distribuição, ia, atendentes, notificações, eventos, contas e acesso, relatórios), e o painel é um app Next.js. Cada módulo é dono das suas coleções no Firestore e só fala com os outros por eventos ou pela interface pública do módulo: nunca lê nem grava a coleção de outro módulo. Um deploy só e tipos compartilhados, sem o custo operacional de microserviços, mas com fronteiras que permitem extrair um módulo depois.

## Considered Options

- **Cloud Functions por função**: descartado; lógica espalhada em dezenas de funções, cold start por função e tipos difíceis de compartilhar. A diferença de custo para o Cloud Run é de ~US$ 5 a 10/mês para a plataforma inteira.
- **Microserviços**: descartado para a fase 1; peso operacional sem retorno com um time pequeno.
