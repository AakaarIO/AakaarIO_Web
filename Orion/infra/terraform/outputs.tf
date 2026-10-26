output "eks_cluster_name" {
  value = module.eks.cluster_name
}

output "eks_cluster_endpoint" {
  value = module.eks.cluster_endpoint
}

output "ecr_repository_urls" {
  value = module.eks.ecr_repository_urls
}

output "database_endpoint" {
  value = module.rds.endpoint
}

output "database_url" {
  value     = module.rds.database_url
  sensitive = true
}

output "redis_url" {
  value = module.redis.redis_url
}

output "lakehouse_bucket" {
  value = module.s3.bucket_name
}

output "deploy_env" {
  description = "Environment for AakaarIO's Deploy Agent (DEPLOY_*)."
  value       = try(module.app_hosting[0].deploy_env, {})
}

output "deployer_policy_arn" {
  value = try(module.app_hosting[0].deployer_policy_arn, null)
}
