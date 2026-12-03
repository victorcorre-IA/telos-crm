---
paths:
  - "apps/web/**"
---

# Painel (Next.js)

- App Router. Server Components por padrão; `"use client"` só onde há interação ou listener em tempo real.
- O painel escuta em tempo real só o resumo das conversas (última mensagem, não lidas, dono, estado). Mensagens carregam paginadas, 30 por vez, da mais recente para trás.
- Toda escrita passa pela API NestJS. O cliente lê o Firestore conforme as security rules e não grava nele direto.
- Cada tela trata vazio, carregando, erro com ação para tentar de novo e conteúdo extremo (nome muito longo, 0 e 1.000 conversas).
- Textos em PT-BR, específicos do atendimento; botões dizem o que acontece ("Assumir conversa", "Devolver ao bot").
