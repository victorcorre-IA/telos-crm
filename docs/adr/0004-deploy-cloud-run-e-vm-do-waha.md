# API no Cloud Run, WAHA isolado numa VM

A API NestJS roda no Cloud Run desde o primeiro dia, com 1 instância sempre ligada (1 vCPU, 512 MB, southamerica-east1) para o webhook do WAHA não esperar cold start. O WAHA roda sozinho numa VM do Compute Engine, porque precisa manter as sessões do WhatsApp vivas o tempo todo. O painel Next.js fica no Firebase App Hosting. Um deploy da API nunca reinicia o WAHA, e uma queda de um não derruba o outro.

## Considered Options

- **API e WAHA na mesma VM**: economizaria ~US$ 10/mês, mas um deploy errado ou disco cheio derrubaria as sessões das **Linhas**; nos primeiros 90 dias o Cloud Run sai do crédito de qualquer forma.
- **Kubernetes (GKE)**: descartado; exige administrar cluster, nós e manifests, e tem custo fixo de nós ligados 24h, para entregar escala e rollback que o Cloud Run já dá. Só faria sentido com dezenas de serviços e um time de plataforma; a mesma imagem Docker serviria.
