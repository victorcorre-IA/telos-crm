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

## Assumir e responder pela Central

Para ver o fluxo com o simulador HTTP, execute `pnpm waha:simular` em um terminal e `TELOS_WAHA_URL=http://127.0.0.1:3004 pnpm seed` com os emuladores iniciados. Deixe `pnpm dev:api` e `pnpm dev:web` rodando.

1. Entre na [Central](http://127.0.0.1:3000/central) como `atendente@telos.example` com a senha `Telos-demo-123!`.
2. Execute `pnpm demo:mensagem "Preciso de ajuda com a entrega."`. Abra a Conversa na **Fila**, clique em **Assumir conversa** e envie uma resposta.
3. Execute `pnpm demo:mensagem "Não quero mais receber mensagens."` com a mesma Conversa aberta. O Opt-out bloqueia o envio.

O simulador confirma a chamada HTTP local. Para usar o WAHA pareado, rode `TELOS_WAHA_URL=http://127.0.0.1:3002 pnpm seed` e forneça a chave do WAHA em `WAHA_API_KEY` ao iniciar a API.

A integração de produção recebe `TELOS_CLOUD_TASKS_QUEUE` com o caminho completo da fila, `TELOS_ENVIOS_URL` com a origem HTTPS da API e `TELOS_ENVIOS_SERVICE_ACCOUNT` com a identidade OIDC. O Cloud Scheduler faz `POST /interno/envios/recuperar` com essa identidade e a mesma audiência. [Configuração de HTTP com OIDC no Cloud Tasks](https://docs.cloud.google.com/tasks/docs/creating-http-target-tasks)

## Experimentar a Distribuição

Com os emuladores, a API e a Central rodando, execute `pnpm seed:distribuicao`. O Realtime Database local usa a porta 9000. Abra a [Central](http://127.0.0.1:3000/central) em sessões separadas para `ana.distribuicao@telos.example`, `bruno.distribuicao@telos.example` e `gestora.distribuicao@telos.example`. A senha de demonstração é `Telos-demo-123!`.

1. Na Central de Ana e Bruno, confirme **Online** e ligue o **Plantão**. No painel da Gestora, **Distribuição** mostra as Carteiras e permite editar Jornada e Capacidade.
2. Envie uma mensagem de um Contato novo pela Linha A. A Central da Gestora mostra o Dono da conversa e o critério **Rodízio**.

   ```sh
   TELOS_DEMO_LINHA=a TELOS_DEMO_CHAT_ID=123456789012345@lid TELOS_DEMO_NOME='Lívia Rocha' pnpm demo:mensagem 'Quero saber sobre a entrega.'
   ```

3. Em **Distribuição**, escolha um Atendente para a Carteira desse Contato. Receba outra mensagem do mesmo Contato pela Linha B e confira o critério **Carteira** quando o Dono da carteira estiver Elegível.

   ```sh
   TELOS_DEMO_LINHA=b TELOS_DEMO_CHAT_ID=123456789012345@lid TELOS_DEMO_NOME='Lívia Rocha' pnpm demo:mensagem 'Voltei por outra Linha.'
   ```

Use um novo ID de Contato para repetir o fluxo desde a Carteira de leads. Sem presença, Plantão, Jornada ativa ou Capacidade, a Conversa permanece na Fila.

## Experimentar Sem Elegível e Devolução ao rodízio

No ambiente local, inicie a API com os prazos reduzidos para acompanhar o fluxo na Central.

```sh
TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS=1000 TELOS_DEVOLUCAO_DEMO_PRAZO_MS=12000 pnpm dev:api
```

Com a Gestora e os dois Atendentes da demonstração conectados, deixe Ana e Bruno fora de Plantão e envie uma mensagem de um Contato novo. Ao fim das cinco novas tentativas, a Gestora vê **Sem Atendente Elegível** e os Atendentes continuam vendo a Conversa na Fila. Em seguida, ligue o Plantão da Ana, envie uma mensagem de outro Contato e confirme que ela recebeu a Conversa. Ligue o Plantão do Bruno e aguarde os 12 segundos com a Conversa sem resposta. A Central passa a mostrar **Bruno Lima** e **Devolução ao rodízio**.

No ambiente regular, a Distribuição tenta novamente a cada 60 segundos e a Devolução usa `TELOS_DEVOLUCAO_MINUTOS`, com padrão de cinco minutos.

## Experimentar Rajada e Turno da IA

Com os emuladores e a Central rodando, suba a API com `TELOS_TURNOS_IA=1 pnpm dev:api` e rode `pnpm seed:ia`. Entre na [Central](http://127.0.0.1:3000/central) com `gestora.ia@telos.example` e a senha de demonstração `Telos-demo-123!`.

Execute os dois comandos abaixo em sequência. Abra a Conversa de Laís. Depois de 8 segundos desde a última mensagem, a Central mostra duas mensagens na Rajada, a resposta preparada e o aviso de envio desabilitado.

```sh
TELOS_DEMO_LINHA=ia TELOS_DEMO_CHAT_ID=234567890123456@lid TELOS_DEMO_NOME='Laís Rocha' pnpm demo:mensagem 'Olá, preciso de ajuda.'
TELOS_DEMO_LINHA=ia TELOS_DEMO_CHAT_ID=234567890123456@lid TELOS_DEMO_NOME='Laís Rocha' pnpm demo:mensagem 'É sobre a entrega do meu pedido.'
```

Troque o ID do Contato para repetir em outra Conversa. O provedor do modelo em projetos de demonstração é local. As configurações de produção e de recuperação estão no [ADR 0012](docs/adr/0012-turno-da-ia-com-envio-desabilitado.md).

## Experimentar a Passagem para humano

Com os emuladores e a Central rodando, inicie a API com `TELOS_TURNOS_IA=1 pnpm dev:api` e rode `TELOS_DEMO_IA_ENVIOS=1 pnpm seed:ia`. Entre com `gestora.ia@telos.example` e a senha local `Telos-demo-123!`.

```sh
TELOS_DEMO_LINHA=ia TELOS_DEMO_CHAT_ID=345678901234567@lid TELOS_DEMO_NOME='Júlia Reis' pnpm demo:mensagem 'Quero falar com um Atendente sobre o meu pedido.'
TELOS_DEMO_LINHA=ia TELOS_DEMO_CHAT_ID=456789012345678@lid TELOS_DEMO_NOME='Luana Pinto' pnpm demo:mensagem 'Não quero mais receber mensagens de propaganda.'
```

Na Conversa de Júlia, acompanhe a Rajada, a Passagem, a fala literal e a leitura da IA. Na de Luana, o Briefing sinaliza o possível Opt-out. O aviso aparece no histórico e sai pelo simulador do WAHA quando a janela da Linha está aberta. Clique em **Assumir conversa** e depois em **Devolver ao bot** para observar a volta ao Pré-atendimento.

O [ADR 0013](docs/adr/0013-passagem-para-humano-e-ativacao-do-envio-da-ia.md) descreve a ativação do envio por Empresa e as regras da Passagem.

## Cloud Run e BigQuery

O [guia de operação](docs/deploy-cloud-run-e-bigquery.md) mostra como exercitar a imagem e exportar dados do Firestore Emulator e como preparar a primeira publicação em um projeto Google Cloud autorizado.
