variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }

variable "apps_domain" {
  description = "Parent domain for generated apps, e.g. apps.aakaar.io (each app gets <slug>.apps.aakaar.io)."
  type        = string
}

variable "hosted_zone_id" {
  description = "Route 53 hosted zone that owns apps_domain."
  type        = string
}

variable "listener_shards" {
  description = "ALBs to spread apps across (each listener holds ~95 host rules)."
  type        = number
  default     = 1
}

variable "ecr_prefix" {
  type    = string
  default = "aakaario-apps"
}

variable "apps_db_min_acu" {
  type    = number
  default = 0.5
}

variable "apps_db_max_acu" {
  type    = number
  default = 16
}
