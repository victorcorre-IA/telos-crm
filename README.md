# Telos CRM

## Rodar a bala traçante

Use Node.js 24, a versão do pnpm declarada em `package.json` e Java 21 ou mais recente para o emulador do Firestore.

```sh
pnpm install
pnpm emulators
```

Com os emuladores rodando, execute `pnpm seed` e deixe `pnpm dev:api` e `pnpm dev:web` rodando em terminais separados. Abra a [Central](http://127.0.0.1:3000/central) e entre com `gestor@telos.example` e `Telos-demo-123!`. Execute `pnpm demo:mensagem` com a Central aberta. A Conversa aparece em tempo real como Aguardando humano.

### WAHA local

Para receber uma mensagem no WhatsApp de teste, deixe a API e os emuladores rodando, carregue a configuração do projeto de demonstração e suba o WAHA.

```sh
. ./scripts/ambiente-local.sh
docker compose -f compose.waha.yaml up -d
```

Em Apple Silicon, use `WAHA_IMAGE=devlikeapro/waha:arm-2026.11.1` no comando do Compose. Se o runtime Docker usar outro endereço para alcançar o Mac, informe `WAHA_WEBHOOK_ORIGIN` com o endereço da API visto de dentro do container. No Colima, use `http://host.lima.internal:3001` se esse for o endereço disponível no seu perfil. A API de demonstração escuta em `127.0.0.1` por padrão. Se o container alcançar o host por outra interface, inicie `pnpm dev:api` com `TELOS_API_HOST` definido para o endereço dessa interface.

Abra o [painel do WAHA](http://127.0.0.1:3002/dashboard), use as credenciais geradas pelo container e pareie a sessão `telos-local` com um WhatsApp de teste. Envie uma mensagem de texto para esse WhatsApp a partir de outro número. O Compose configura o HMAC e cinco novas tentativas com backoff exponencial. A API confirma com HTTP `200` depois do commit ou ao reconhecer uma reentrega. Uma falha sem confirmação retorna `503`.

### Verificações

```sh
pnpm exec playwright install chromium
pnpm typecheck
pnpm lint
pnpm test
```

O comando de teste inicia e encerra seus próprios emuladores, API e Central. Libere as portas locais 3000, 3001, 8080 e 9099 antes de rodá-lo.

## Experimentar Contas

Com o mesmo ambiente local iniciado e `pnpm seed` executado, entre pela [tela de login](http://127.0.0.1:3000/login) como `equipe@telos.example` com a senha de demonstração `Telos-demo-123!`.

1. Em **Contas**, crie uma Empresa com o nome, o e-mail e a Senha provisória do primeiro Gestor.
2. Saia e entre como o Gestor criado. Escolha uma nova senha na tela obrigatória. O painel abre a Central.
3. Abra **Gerenciar Contas** na Central para criar ou desativar um Atendente. A Equipe Telos escolhe a Empresa em **Contas** para administrar seus Atendentes e alterar papéis.

Em um ambiente fora do emulador, a API recebe `FIREBASE_WEB_API_KEY` para confirmar a senha atual pelo Firebase Auth.
