---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.spec.ts"
---

# Testes

- Vitest. Teste o comportamento pela interface pública do módulo ou da função; o nome do teste descreve o comportamento em português ("entrega ao dono da carteira quando ele está elegível").
- Funções de `domain/` têm teste de unidade sem mock. Integração com Firestore roda no Firebase Emulator, não com mock do Firestore.
- Mock só nas bordas externas (WAHA, Gemini, Cloud Tasks, FCM), nunca de outro módulo do próprio projeto.
- Datas e ids entram como argumento fixo no teste, para o resultado ser determinístico.
- Todo bug corrigido ganha um teste que falhava antes da correção.
