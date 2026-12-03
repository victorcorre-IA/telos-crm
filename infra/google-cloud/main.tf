locals {
  region       = "southamerica-east1"
  api_name     = "telos-api"
  api_origin   = "https://${local.api_name}-${data.google_project.current.number}.${local.region}.run.app"
  api_roles    = concat(["roles/datastore.user", "roles/firebaseauth.admin", "roles/firebasedatabase.viewer"], var.enable_ia ? ["roles/aiplatform.user"] : [])
  export_roles = ["roles/datastore.viewer", "roles/bigquery.jobUser"]
  secrets = {
    WAHA_API_KEY          = { id = "telos-waha-api-key", version = var.secret_versions.waha_api_key }
    WAHA_WEBHOOK_HMAC_KEY = { id = "telos-waha-webhook-hmac-key", version = var.secret_versions.waha_webhook_hmac_key }
    FIREBASE_WEB_API_KEY  = { id = "telos-firebase-web-api-key", version = var.secret_versions.firebase_web_api_key }
  }
}

data "google_project" "current" {
  project_id = var.project_id
}

resource "google_project_service" "runtime" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "bigquery.googleapis.com",
    "cloudscheduler.googleapis.com",
    "cloudtasks.googleapis.com",
    "firebasedatabase.googleapis.com",
    "firestore.googleapis.com",
    "iam.googleapis.com",
    "identitytoolkit.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "storage.googleapis.com",
  ])
  service            = each.key
  disable_on_destroy = false
}

resource "google_project_service" "vertex" {
  count              = var.enable_ia ? 1 : 0
  service            = "aiplatform.googleapis.com"
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "images" {
  repository_id = "telos"
  location      = local.region
  format        = "DOCKER"
  docker_config {
    immutable_tags = true
  }

  depends_on = [google_project_service.runtime["artifactregistry.googleapis.com"]]
}

resource "google_service_account" "api" {
  account_id   = "telos-api"
  display_name = "Telos API"
  depends_on   = [google_project_service.runtime["iam.googleapis.com"]]
}

resource "google_service_account" "internal" {
  account_id   = "telos-interno"
  display_name = "Telos Cloud Tasks e Cloud Scheduler"
  depends_on   = [google_project_service.runtime["iam.googleapis.com"]]
}

resource "google_service_account" "export" {
  account_id   = "telos-exportacao"
  display_name = "Telos exportação para BigQuery"
  depends_on   = [google_project_service.runtime["iam.googleapis.com"]]
}

resource "google_project_iam_member" "api" {
  for_each = toset(local.api_roles)
  project  = var.project_id
  role     = each.value
  member   = google_service_account.api.member
}

resource "google_project_iam_member" "export" {
  for_each = toset(local.export_roles)
  project  = var.project_id
  role     = each.value
  member   = google_service_account.export.member

  depends_on = [google_project_service.runtime["bigquery.googleapis.com"], google_project_service.runtime["firestore.googleapis.com"]]
}

resource "google_secret_manager_secret_iam_member" "api" {
  for_each  = local.secrets
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.api.member

  depends_on = [google_project_service.runtime["secretmanager.googleapis.com"]]
}

resource "google_cloud_tasks_queue" "internal" {
  name     = "telos-interno"
  location = local.region

  rate_limits {
    max_concurrent_dispatches = 20
    max_dispatches_per_second = 20
  }

  retry_config {
    max_attempts       = 8
    max_retry_duration = "1800s"
    min_backoff        = "10s"
    max_backoff        = "300s"
    max_doublings      = 4
  }

  depends_on = [google_project_service.runtime["cloudtasks.googleapis.com"]]
}

resource "google_cloud_tasks_queue_iam_member" "api" {
  name     = google_cloud_tasks_queue.internal.name
  location = local.region
  role     = "roles/cloudtasks.enqueuer"
  member   = google_service_account.api.member
}

resource "google_service_account_iam_member" "sign_tasks" {
  service_account_id = google_service_account.internal.name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.api.member
}

resource "google_cloud_run_v2_service" "api" {
  name                 = local.api_name
  location             = local.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = true
  deletion_protection  = true

  scaling {
    min_instance_count = 1
    max_instance_count = 5
  }

  template {
    service_account                  = google_service_account.api.email
    max_instance_request_concurrency = 20

    containers {
      image = var.image
      resources {
        limits = { cpu = "1", memory = "512Mi" }
      }

      startup_probe {
        http_get {
          path = "/healthz"
        }
        period_seconds    = 2
        timeout_seconds   = 1
        failure_threshold = 15
      }

      dynamic "env" {
        for_each = {
          FIREBASE_PROJECT_ID          = var.project_id
          FIREBASE_DATABASE_URL        = var.firebase_database_url
          WEB_ORIGIN                   = var.web_origin
          TELOS_CLOUD_TASKS_QUEUE      = google_cloud_tasks_queue.internal.id
          TELOS_ENVIOS_URL             = local.api_origin
          TELOS_ENVIOS_SERVICE_ACCOUNT = google_service_account.internal.email
          TELOS_TURNOS_IA              = var.enable_ia ? "1" : "0"
        }
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.secrets
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value.id
              version = env.value.version
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_project_service.runtime["run.googleapis.com"],
    google_project_service.vertex,
    google_project_iam_member.api,
    google_secret_manager_secret_iam_member.api,
    google_cloud_tasks_queue_iam_member.api,
    google_service_account_iam_member.sign_tasks,
  ]
}

resource "google_cloud_scheduler_job" "recover" {
  for_each         = toset(["envios", "distribuicao", "ia"])
  name             = "telos-recuperar-${each.key}"
  region           = local.region
  time_zone        = "America/Sao_Paulo"
  schedule         = "* * * * *"
  attempt_deadline = "30s"

  http_target {
    uri         = "${local.api_origin}/interno/${each.key}/recuperar"
    http_method = "POST"
    oidc_token {
      service_account_email = google_service_account.internal.email
      audience              = local.api_origin
    }
  }

  depends_on = [google_cloud_run_v2_service.api, google_project_service.runtime["cloudscheduler.googleapis.com"]]
}

output "api_origin" {
  value = local.api_origin
}
