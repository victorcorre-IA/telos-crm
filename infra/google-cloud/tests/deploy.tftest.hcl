mock_provider "google" {
  override_during = plan

  mock_data "google_project" {
    defaults = { number = "123456789" }
  }
}

variables {
  project_id            = "telos-teste-local"
  firebase_database_url = "https://telos-teste-local-default-rtdb.firebaseio.com"
  web_origin            = "https://central.example.test"
  image                 = "southamerica-east1-docker.pkg.dev/telos-teste-local/telos/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  secret_versions = {
    waha_api_key          = "1"
    waha_webhook_hmac_key = "1"
    firebase_web_api_key  = "1"
  }
}

run "planeja_publicacao_com_provider_simulado" {
  command = plan

  assert {
    condition = (
      output.api_origin == "https://telos-api-123456789.southamerica-east1.run.app" &&
      google_cloud_run_v2_service.api.scaling[0].min_instance_count == 1 &&
      google_cloud_run_v2_service.api.template[0].containers[0].startup_probe[0].http_get[0].path == "/healthz"
    )
    error_message = "A API deve usar a origem do Cloud Run, uma instância mínima e uma sondagem HTTP."
  }

  assert {
    condition = (
      output.bigquery_current == "telos-teste-local.telos_atendimento.documentos_atual" &&
      google_cloud_run_v2_job.export.template[0].template[0].containers[0].image == google_cloud_run_v2_service.api.template[0].containers[0].image &&
      google_cloud_scheduler_job.export.schedule == "0 3 * * *"
    )
    error_message = "A exportação diária deve usar a mesma imagem da API e publicar a view do BigQuery."
  }
}
