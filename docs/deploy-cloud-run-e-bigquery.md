# Cloud Run e BigQuery

O [kickoff](prompts/kickoff-fase-1.md) encerra a Fase 1 com a publicação da API e a exportação do Firestore. As sete fatias anteriores já fornecem o fluxo de Atendimento que gera os dados. A fatia de publicação foi preparada para validação local. A ativação depende de um projeto existente, das credenciais e das configurações abaixo.

## Ver em execução local

Inicie `pnpm emulators` em um terminal. Em outro, execute `pnpm seed` e prepare a imagem para Linux x86-64, a arquitetura do Cloud Run.

```sh
docker build --platform linux/amd64 -t telos-api:local .

# Docker Desktop usa host.docker.internal. Em Lima, use host.lima.internal.
export TELOS_DOCKER_HOST=host.docker.internal
docker run --rm --name telos-api-local --platform linux/amd64 \
  -p 127.0.0.1:3001:8080 \
  -e FIREBASE_PROJECT_ID=demo-telos \
  -e FIRESTORE_EMULATOR_HOST="$TELOS_DOCKER_HOST:8080" \
  -e FIREBASE_AUTH_EMULATOR_HOST="$TELOS_DOCKER_HOST:9099" \
  -e FIREBASE_DATABASE_EMULATOR_HOST="$TELOS_DOCKER_HOST:9000" \
  -e TELOS_API_HOST=0.0.0.0 \
  -e WEB_ORIGIN=http://127.0.0.1:3000 \
  -e WAHA_WEBHOOK_HMAC_KEY=telos-local-chave-publica-de-demonstracao \
  telos-api:local
```

Com a imagem rodando, verifique a API, gere uma mensagem e execute o entrypoint de exportação da mesma imagem em modo local.

```sh
curl --fail http://127.0.0.1:3001/healthz
pnpm demo:mensagem 'Validação local do Cloud Run e BigQuery.'
docker run --rm --platform linux/amd64 \
  -e FIREBASE_PROJECT_ID=demo-telos \
  -e FIRESTORE_EMULATOR_HOST="$TELOS_DOCKER_HOST:8080" \
  telos-api:local node dist/infra/bigquery/main.js --local > /tmp/telos-snapshot.ndjson
jq -c 'select(.grupo == "mensagens") | {grupo, empresa_id, caminho}' /tmp/telos-snapshot.ndjson
jq -c 'select(.tipo == "snapshot")' /tmp/telos-snapshot.ndjson
```

O modo `--local` exige um ID de demonstração, usa somente o Firestore Emulator e escreve o NDJSON no terminal. O marcador final identifica a captura completa. Para verificar a repetição segura da carga sem credenciais, rode `pnpm --filter @telos/api test test/carga-bigquery.spec.ts`. `terraform -chdir=infra/google-cloud init -backend=false`, `terraform -chdir=infra/google-cloud validate` e `terraform -chdir=infra/google-cloud test` validam a configuração e exercitam o planejamento com o provedor simulado.

## Publicar em um projeto autorizado

Use um projeto com faturamento ativo e Firebase configurado, incluindo o banco padrão do Firestore Standard em modo nativo, login por e-mail e senha, Realtime Database e as regras e índices da raiz do repositório. A Central usa Firebase App Hosting. Configure no build dela `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` e `NEXT_PUBLIC_FIREBASE_DATABASE_URL`. O WAHA na VM usa o webhook `https://<origem-da-api>/webhooks/waha/<token-da-linha>` e o HMAC correspondente. A API usa o `wahaServidor` gravado na Linha.

A operação inicial requer uma identidade da Equipe Telos no Firebase Auth com `papel: "equipeTelos"`, `trocarSenha: false` e o perfil correspondente em `equipeTelos/{uid}`, conforme o [ADR 0010](adr/0010-contas-criadas-pelo-telos.md). Para ativar os Turnos da IA, use `enable_ia = true` e as configurações de cada Empresa do [ADR 0013](adr/0013-passagem-para-humano-e-ativacao-do-envio-da-ia.md).

No Secret Manager, crie previamente `telos-waha-api-key`, `telos-waha-webhook-hmac-key` e `telos-firebase-web-api-key`, com valores de produção. A chave HMAC deve ter ao menos 32 caracteres. Informe apenas as versões numéricas ao Terraform. Mantenha o estado Terraform em um backend compartilhado com acesso restrito antes do primeiro `apply`.

1. Autentique a CLI e o Application Default Credentials na conta autorizada. Confira projeto, conta e faturamento. Habilite Secret Manager para criar os segredos, se necessário.
2. Inicie o Terraform em `infra/google-cloud` e informe `project_id`, `firebase_database_url`, `web_origin`, `secret_versions` e `image`. No primeiro apply direcione ao Artifact Registry com `-target=google_artifact_registry_repository.images`. Para esse passo, `image` pode usar um digest temporário de 64 zeros, já que o serviço e o Job ainda não serão criados.
3. Construa a imagem `linux/amd64`, publique no repositório `southamerica-east1-docker.pkg.dev/<PROJETO>/telos/api` com tag imutável do commit e use o digest publicado em `image`. Use `gcloud auth configure-docker southamerica-east1-docker.pkg.dev` para autenticar o Docker. Faça `terraform plan` e revise o plano antes do `terraform apply` completo.
4. Verifique `curl --fail "$(terraform output -raw api_origin)/healthz"`. Antes de liberar o Atendimento, execute `gcloud run jobs execute telos-exportar-firestore --region=southamerica-east1 --project="$TELOS_PROJECT" --wait`, com `TELOS_PROJECT` igual ao `project_id` do Terraform. Confirme o marcador na tabela e consulte a view.

   ```sql
   SELECT exportacao_id, capturado_em
   FROM `PROJETO.telos_atendimento.documentos_snapshot`
   WHERE tipo = 'snapshot'
   ORDER BY capturado_em DESC LIMIT 1;

   SELECT grupo, COUNT(*) AS documentos
   FROM `PROJETO.telos_atendimento.documentos_atual`
   GROUP BY grupo ORDER BY grupo;
   ```

5. Faça um teste com a Linha de homologação. Confira a Conversa na Central e execute o Job novamente. O BigQuery deve listar aquela mensagem na próxima captura concluída.

Para recuperar uma exportação que falhou, confira os logs da execução, ajuste a causa e rode o Job novamente. A carga publica a captura inteira de uma vez. Para reverter uma revisão da API e do Job, restaure o digest anterior em `image` e reaplique o Terraform. As regras de retenção e a frequência da exportação estão no [ADR 0014](adr/0014-exportacao-diaria-do-firestore.md).
