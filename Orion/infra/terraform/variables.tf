variable "aws_region" {
  description = "AWS region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Deployment environment name, used to prefix every resource."
  type        = string
  default     = "staging"
}

variable "vpc_cidr" {
  description = "CIDR block for the ORION VPC."
  type        = string
  default     = "10.20.0.0/16"
}

variable "db_instance_class" {
  description = "RDS instance class for the managed Postgres."
  type        = string
  default     = "db.t4g.medium"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 50
}

# Never given a default — must come from a secure source (a `.tfvars`
# file excluded from version control, or a CI secret) so a real password
# never lands in state history via a committed default.
variable "db_master_password" {
  description = "Master password for the RDS Postgres instance."
  type        = string
  sensitive   = true
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}

variable "eks_cluster_version" {
  type    = string
  default = "1.30"
}

variable "eks_node_instance_types" {
  type    = list(string)
  default = ["t3.large"]
}

variable "eks_node_desired_size" {
  type    = number
  default = 3
}

variable "apps_domain" {
  description = "Domain for apps deployed by AakaarIO (e.g. apps.aakaar.io). Empty disables app hosting."
  type        = string
  default     = ""
}

variable "apps_hosted_zone_id" {
  type    = string
  default = ""
}

variable "apps_listener_shards" {
  type    = number
  default = 1
}
