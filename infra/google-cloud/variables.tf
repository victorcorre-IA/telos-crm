variable "project_id" {
  type        = string
  description = "Projeto existente com Firebase e faturamento ativos."
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id)) && !startswith(var.project_id, "demo-")
    error_message = "Informe o ID de um projeto existente fora dos emuladores."
  }
}

variable "image" {
  type        = string
  description = "Imagem da API e do Job no Artifact Registry, identificada por digest."
  validation {
    condition     = can(regex("^southamerica-east1-docker\\.pkg\\.dev/[^/]+/telos/api@sha256:[a-f0-9]{64}$", var.image))
    error_message = "Use o digest da imagem api do repositório telos em southamerica-east1."
  }
}

variable "firebase_database_url" {
  type        = string
  description = "URL HTTPS do Realtime Database da presença."
  validation {
    condition     = can(regex("^https://[^/]+\\.(firebaseio\\.com|firebasedatabase\\.app)/?$", var.firebase_database_url))
    error_message = "Use a URL HTTPS da instância do Realtime Database."
  }
}

variable "web_origin" {
  type        = string
  description = "Origem HTTPS da Central no Firebase App Hosting."
  validation {
    condition     = can(regex("^https://[a-zA-Z0-9.-]+$", var.web_origin))
    error_message = "Informe somente a origem HTTPS, sem caminho nem barra final."
  }
}

variable "secret_versions" {
  description = "Versões numéricas já criadas no Secret Manager para cada chave."
  type = object({
    waha_api_key          = string
    waha_webhook_hmac_key = string
    firebase_web_api_key  = string
  })
  validation {
    condition     = alltrue([for version in values(var.secret_versions) : can(regex("^[1-9][0-9]*$", version))])
    error_message = "Fixe uma versão numérica existente para cada segredo."
  }
}

variable "enable_ia" {
  type        = bool
  description = "Habilita Turnos da IA e concede à API acesso ao Vertex AI."
  default     = false
}
