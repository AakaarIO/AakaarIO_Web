# Everything AakaarIO's Deploy Agent needs, named after its env variables.
output "deploy_env" {
  value = {
    DEPLOY_AWS_REGION         = data.aws_region.current.name
    DEPLOY_SOURCE_BUCKET      = aws_s3_bucket.sources.bucket
    DEPLOY_CODEBUILD_PROJECT  = aws_codebuild_project.builder.name
    DEPLOY_ECR_PREFIX         = var.ecr_prefix
    DEPLOY_ECS_CLUSTER        = aws_ecs_cluster.apps.name
    DEPLOY_SUBNETS            = join(",", var.private_subnet_ids)
    DEPLOY_SECURITY_GROUPS    = aws_security_group.apps.id
    DEPLOY_VPC_ID             = var.vpc_id
    DEPLOY_ALB_LISTENER_ARNS  = join(",", aws_lb_listener.https[*].arn)
    DEPLOY_APPS_DOMAIN        = var.apps_domain
    DEPLOY_HOSTED_ZONE_ID     = var.hosted_zone_id
    DEPLOY_EXECUTION_ROLE_ARN = aws_iam_role.execution.arn
    DEPLOY_TASK_ROLE_ARN      = aws_iam_role.task.arn
    DEPLOY_LOG_GROUP          = aws_cloudwatch_log_group.apps.name
    DEPLOY_DB_HOST            = "${aws_rds_cluster.apps.endpoint}:5432"
  }
}

output "apps_db_admin_secret_arn" {
  description = "Secrets Manager secret holding the shared Aurora admin credentials (DEPLOY_DB_ADMIN_URL is built from it)."
  value       = aws_rds_cluster.apps.master_user_secret[0].secret_arn
}

output "deployer_policy_arn" {
  description = "Attach to the IAM role of AakaarIO's deploy workers (IRSA on EKS)."
  value       = aws_iam_policy.deployer.arn
}
