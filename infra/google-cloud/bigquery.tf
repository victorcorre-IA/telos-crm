resource "google_storage_bucket" "staging" {
  name                        = "${var.project_id}-telos-exportacao"
  location                    = local.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  soft_delete_policy {
    retention_duration_seconds = 0
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      age = 2
    }
  }

  depends_on = [google_project_service.runtime["storage.googleapis.com"]]
}

resource "google_storage_bucket_iam_member" "export" {
  bucket   = google_storage_bucket.staging.name
  for_each = toset(["roles/storage.bucketViewer", "roles/storage.objectCreator", "roles/storage.objectViewer"])
  role     = each.value
  member   = google_service_account.export.member
}

resource "google_bigquery_dataset" "analytics" {
  dataset_id    = "telos_atendimento"
  friendly_name = "Telos Atendimento"
  location      = local.region

  depends_on = [google_project_service.runtime["bigquery.googleapis.com"]]
}

resource "google_bigquery_dataset_iam_member" "export" {
  dataset_id = google_bigquery_dataset.analytics.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.export.member
}

resource "google_bigquery_table" "snapshots" {
  dataset_id          = google_bigquery_dataset.analytics.dataset_id
  table_id            = "documentos_snapshot"
  deletion_protection = true
  clustering          = ["empresa_id", "grupo"]

  time_partitioning {
    type          = "DAY"
    field         = "capturado_em"
    expiration_ms = 604800000
  }

  schema = jsonencode([
    { name = "exportacao_id", type = "STRING", mode = "REQUIRED" },
    { name = "capturado_em", type = "TIMESTAMP", mode = "REQUIRED" },
    { name = "tipo", type = "STRING", mode = "REQUIRED" },
    { name = "grupo", type = "STRING", mode = "NULLABLE" },
    { name = "empresa_id", type = "STRING", mode = "NULLABLE" },
    { name = "caminho", type = "STRING", mode = "NULLABLE" },
    { name = "dados", type = "JSON", mode = "NULLABLE" },
  ])
}

resource "google_bigquery_table" "current" {
  dataset_id          = google_bigquery_dataset.analytics.dataset_id
  table_id            = "documentos_atual"
  deletion_protection = true

  view {
    use_legacy_sql = false
    query          = <<-SQL
      WITH snapshot_atual AS (
        SELECT exportacao_id, capturado_em
        FROM `${var.project_id}.${google_bigquery_table.snapshots.dataset_id}.${google_bigquery_table.snapshots.table_id}`
        WHERE tipo = 'snapshot'
        ORDER BY capturado_em DESC, exportacao_id DESC
        LIMIT 1
      )
      SELECT d.grupo, d.empresa_id, d.caminho, d.dados, d.capturado_em
      FROM `${var.project_id}.${google_bigquery_table.snapshots.dataset_id}.${google_bigquery_table.snapshots.table_id}` AS d
      JOIN snapshot_atual USING (exportacao_id, capturado_em)
      WHERE d.tipo = 'documento'
    SQL
  }
}

resource "google_cloud_run_v2_job" "export" {
  name                = "telos-exportar-firestore"
  location            = local.region
  deletion_protection = true

  template {
    task_count  = 1
    parallelism = 1

    template {
      service_account = google_service_account.export.email
      timeout         = "3300s"
      max_retries     = 0

      containers {
        image   = var.image
        command = ["node", "--enable-source-maps", "dist/infra/bigquery/main.js"]

        resources {
          limits = { cpu = "1", memory = "1Gi" }
        }

        dynamic "env" {
          for_each = {
            FIREBASE_PROJECT_ID     = var.project_id
            TELOS_BIGQUERY_DATASET  = google_bigquery_dataset.analytics.dataset_id
            TELOS_BIGQUERY_LOCATION = local.region
            TELOS_EXPORTACAO_BUCKET = google_storage_bucket.staging.name
          }
          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [
    google_project_service.runtime["run.googleapis.com"],
    google_project_iam_member.export,
    google_storage_bucket_iam_member.export,
    google_bigquery_dataset_iam_member.export,
    google_bigquery_table.current,
  ]
}

resource "google_cloud_run_v2_job_iam_member" "schedule" {
  location = local.region
  name     = google_cloud_run_v2_job.export.name
  role     = "roles/run.invoker"
  member   = google_service_account.internal.member
}

resource "google_cloud_scheduler_job" "export" {
  name      = "telos-exportar-firestore"
  region    = local.region
  time_zone = "America/Sao_Paulo"
  schedule  = "0 3 * * *"

  http_target {
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.export.id}:run"
    http_method = "POST"
    oauth_token {
      service_account_email = google_service_account.internal.email
      scope                 = "https://www.googleapis.com/auth/cloud-platform"
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.schedule, google_project_service.runtime["cloudscheduler.googleapis.com"]]
}

output "bigquery_current" {
  value = "${var.project_id}.${google_bigquery_dataset.analytics.dataset_id}.${google_bigquery_table.current.table_id}"
}
