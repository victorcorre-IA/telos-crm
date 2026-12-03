---
paths:
  - "apps/api/**"
---

# API (NestJS)

- Cada módulo vive em `apps/api/src/modules/<modulo>/` com `domain/` (funções puras e tipos), `application/` (casos de uso que orquestram domínio e infra), `infra/` (Firestore, WAHA, Gemini, Cloud Tasks), `<modulo>.module.ts` e `index.ts` com o que o módulo expõe.
- Controllers são finos: validam a entrada com o schema Zod do `packages/contracts` (via `ZodValidationPipe`), chamam um caso de uso e devolvem o resultado.
- Acesso ao Firestore só pelos repositories em `infra/` do próprio módulo.
- Assumir conversa, distribuir e qualquer outra disputa usam transação do Firestore que relê o estado e confere a versão antes de gravar; quem perde a disputa recebe um erro de domínio, sem sobrescrever.
- Webhook do WAHA: valida HMAC e o token da Linha no caminho, grava a mensagem bruta, e responde 503 quando não conseguiu gravar, para o WAHA reenviar. Responder 200 significa que a mensagem está salva.
- Rotas internas chamadas pelo Cloud Tasks e pelo Cloud Scheduler exigem o token OIDC da conta de serviço.
- Autenticação por guard que valida o ID token do Firebase Auth; o papel (`atendente`, `gestor`, `equipeTelos`), o `empresaId` e `trocarSenha` vêm das custom claims. Com `trocarSenha: true`, o guard só deixa passar a rota que conclui a troca de senha.
- Configuração pelo `@nestjs/config` validada por schema Zod na subida; segredos vêm do Secret Manager, nunca de arquivo commitado.
- A IA envia mensagem ao contato só pela ferramenta de envio, que passa pelos guardrails antes do WAHA.
