# Gemini Flash-Lite pelo Vertex AI no pré-atendimento

O **Pré-atendimento** usa o Gemini Flash-Lite chamado pelo Vertex AI, no mesmo projeto do Google Cloud: é o modelo mais barato avaliado (~US$ 13 por **Empresa**/mês no volume da fase 1), entra no crédito do trial (a API do AI Studio não entra) e mantém os dados das conversas na infraestrutura do Google. O provedor fica atrás de uma interface (Genkit), para trocar de modelo mudando configuração.

## Considered Options

- **DeepSeek, Qwen, GLM, MiniMax pela API própria**: preço parecido, mas mandam dados pessoais dos **Contatos** para servidores na China (problema de LGPD). Se forem testados, que seja pelo Vertex AI Model Garden.
- **Grok**: o modelo rápido tem futuro incerto e o principal custa ~10x mais.
