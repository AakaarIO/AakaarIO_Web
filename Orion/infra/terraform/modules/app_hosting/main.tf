# Hosting for apps built by AakaarIO's Deploy Agent (Agent 5).
#
# Shared, created once here; per-app resources (ECR repo, task definition,
# service, target group, host rule, secret, database) are created by the
# agent at deploy time (AakaarIO API-Server app/agents/deploy/aws.py).
#
#   browser -> Route 53 *.apps_domain -> ALB shard (HTTPS, wildcard cert)
#           -> host-header rule -> Fargate task (private subnets, no public IP)
#   build:  S3 source bundle -> CodeBuild (isolated, privileged docker) -> ECR

locals {
  name = "aakaario-apps-${var.environment}"
  tags = { "aakaario:component" = "app-hosting", environment = var.environment }
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

# ── network ──────────────────────────────────────────────────────────────────
resource "aws_security_group" "alb" {
  name        = "${local.name}-alb"
  description = "Public HTTPS into generated apps"
  vpc_id      = var.vpc_id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.tags
}

resource "aws_security_group" "apps" {
  name        = "${local.name}-tasks"
  description = "Generated app tasks: reachable only from the ALB"
  vpc_id      = var.vpc_id
  ingress {
    from_port       = 3000
    to_port         = 3000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.tags
}

resource "aws_security_group" "apps_db" {
  name        = "${local.name}-db"
  description = "Shared Aurora for generated apps: only app tasks and the deployer"
  vpc_id      = var.vpc_id
  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.apps.id]
  }
  tags = local.tags
}

# ── TLS + DNS ────────────────────────────────────────────────────────────────
resource "aws_acm_certificate" "wildcard" {
  domain_name       = "*.${var.apps_domain}"
  validation_method = "DNS"
  tags              = local.tags
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "cert_validation" {
  for_each = {
    for o in aws_acm_certificate.wildcard.domain_validation_options : o.domain_name => o
  }
  zone_id = var.hosted_zone_id
  name    = each.value.resource_record_name
  type    = each.value.resource_record_type
  records = [each.value.resource_record_value]
  ttl     = 300
}

resource "aws_acm_certificate_validation" "wildcard" {
  certificate_arn         = aws_acm_certificate.wildcard.arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# ── load balancers (sharded) ─────────────────────────────────────────────────
resource "aws_lb" "apps" {
  count                      = var.listener_shards
  name                       = substr("${local.name}-${count.index}", 0, 32)
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = var.public_subnet_ids
  drop_invalid_header_fields = true
  idle_timeout               = 60
  tags                       = local.tags
}

resource "aws_lb_listener" "https" {
  count             = var.listener_shards
  load_balancer_arn = aws_lb.apps[count.index].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.wildcard.certificate_arn
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "No app is deployed at this address."
      status_code  = "404"
    }
  }
}

resource "aws_lb_listener" "http_redirect" {
  count             = var.listener_shards
  load_balancer_arn = aws_lb.apps[count.index].arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

# Shard 0 answers the wildcard; apps on other shards get a per-host record
# from the Deploy Agent (DEPLOY_HOSTED_ZONE_ID).
resource "aws_route53_record" "wildcard" {
  zone_id = var.hosted_zone_id
  name    = "*.${var.apps_domain}"
  type    = "A"
  alias {
    name                   = aws_lb.apps[0].dns_name
    zone_id                = aws_lb.apps[0].zone_id
    evaluate_target_health = false
  }
}

# ── compute ──────────────────────────────────────────────────────────────────
resource "aws_ecs_cluster" "apps" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
  tags = local.tags
}

resource "aws_ecs_cluster_capacity_providers" "apps" {
  cluster_name       = aws_ecs_cluster.apps.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]
  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
  }
}

resource "aws_cloudwatch_log_group" "apps" {
  name              = "/aakaario/apps"
  retention_in_days = 30
  tags              = local.tags
}

# ── build pipeline ───────────────────────────────────────────────────────────
resource "aws_s3_bucket" "sources" {
  bucket_prefix = "${local.name}-src-"
  force_destroy = false
  tags          = local.tags
}

resource "aws_s3_bucket_public_access_block" "sources" {
  bucket                  = aws_s3_bucket.sources.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "sources" {
  bucket = aws_s3_bucket.sources.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "sources" {
  bucket = aws_s3_bucket.sources.id
  rule {
    id     = "expire-old-bundles"
    status = "Enabled"
    filter {}
    expiration { days = 30 }
  }
}

data "aws_iam_policy_document" "codebuild_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["codebuild.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "codebuild" {
  name               = "${local.name}-codebuild"
  assume_role_policy = data.aws_iam_policy_document.codebuild_assume.json
  tags               = local.tags
}

data "aws_iam_policy_document" "codebuild" {
  statement {
    sid       = "ReadSources"
    actions   = ["s3:GetObject", "s3:GetObjectVersion"]
    resources = ["${aws_s3_bucket.sources.arn}/*"]
  }
  statement {
    sid       = "EcrLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid = "PushAppImages"
    actions = [
      "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart",
      "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage",
    ]
    resources = ["arn:aws:ecr:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:repository/${var.ecr_prefix}/*"]
  }
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "codebuild" {
  role   = aws_iam_role.codebuild.id
  policy = data.aws_iam_policy_document.codebuild.json
}

resource "aws_codebuild_project" "builder" {
  name          = "${local.name}-builder"
  service_role  = aws_iam_role.codebuild.arn
  build_timeout = 20
  # Generated code is untrusted: each build runs in its own short-lived,
  # AWS-managed environment, never on the platform's own servers.
  artifacts { type = "NO_ARTIFACTS" }
  environment {
    compute_type    = "BUILD_GENERAL1_MEDIUM"
    image           = "aws/codebuild/standard:7.0"
    type            = "LINUX_CONTAINER"
    privileged_mode = true
  }
  source {
    type      = "S3"
    location  = "${aws_s3_bucket.sources.bucket}/placeholder.zip"
    buildspec = "buildspec.yml"
  }
  logs_config {
    cloudwatch_logs { group_name = "/aakaario/builds" }
  }
  tags = local.tags
}

# ── task roles ───────────────────────────────────────────────────────────────
data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${local.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
  tags               = local.tags
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = ["arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:aakaario/apps/*"]
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# Generated apps get no AWS permissions of their own.
resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
  tags               = local.tags
}

# ── shared database for generated apps ───────────────────────────────────────
resource "aws_db_subnet_group" "apps" {
  name       = "${local.name}-db"
  subnet_ids = var.private_subnet_ids
  tags       = local.tags
}

resource "aws_rds_cluster" "apps" {
  cluster_identifier          = "${local.name}-db"
  engine                      = "aurora-postgresql"
  engine_mode                 = "provisioned"
  engine_version              = "16.4"
  database_name               = "apps"
  master_username             = "aakaario_admin"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.apps.name
  vpc_security_group_ids      = [aws_security_group.apps_db.id]
  storage_encrypted           = true
  backup_retention_period     = 7
  deletion_protection         = true
  copy_tags_to_snapshot       = true
  serverlessv2_scaling_configuration {
    min_capacity = var.apps_db_min_acu
    max_capacity = var.apps_db_max_acu
  }
  tags = local.tags
}

resource "aws_rds_cluster_instance" "apps" {
  count              = 2 # writer + reader in another AZ
  identifier         = "${local.name}-db-${count.index}"
  cluster_identifier = aws_rds_cluster.apps.id
  instance_class     = "db.serverless"
  engine             = aws_rds_cluster.apps.engine
  engine_version     = aws_rds_cluster.apps.engine_version
  tags               = local.tags
}

# ── what the Deploy Agent (AakaarIO worker) may do ───────────────────────────
data "aws_iam_policy_document" "deployer" {
  statement {
    sid       = "Sources"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.sources.arn}/sources/*"]
  }
  statement {
    sid = "Repositories"
    actions = [
      "ecr:CreateRepository", "ecr:DescribeRepositories", "ecr:PutLifecyclePolicy",
      "ecr:TagResource",
    ]
    resources = ["arn:aws:ecr:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:repository/${var.ecr_prefix}/*"]
  }
  statement {
    sid       = "Builds"
    actions   = ["codebuild:StartBuild", "codebuild:BatchGetBuilds", "codebuild:StopBuild"]
    resources = [aws_codebuild_project.builder.arn]
  }
  statement {
    sid = "Secrets"
    actions = [
      "secretsmanager:CreateSecret", "secretsmanager:PutSecretValue", "secretsmanager:GetSecretValue",
      "secretsmanager:DescribeSecret", "secretsmanager:TagResource",
    ]
    resources = ["arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:aakaario/apps/*"]
  }
  statement {
    sid = "Services"
    actions = [
      "ecs:RegisterTaskDefinition", "ecs:DescribeServices", "ecs:CreateService", "ecs:UpdateService",
      "ecs:DeleteService", "ecs:TagResource", "elasticloadbalancing:DescribeTargetGroups",
      "elasticloadbalancing:CreateTargetGroup", "elasticloadbalancing:DeleteTargetGroup",
      "elasticloadbalancing:DescribeRules", "elasticloadbalancing:CreateRule",
      "elasticloadbalancing:DeleteRule", "elasticloadbalancing:AddTags",
      "elasticloadbalancing:DescribeListeners", "elasticloadbalancing:DescribeLoadBalancers",
      "logs:CreateLogGroup", "logs:PutRetentionPolicy",
    ]
    resources = ["*"]
  }
  statement {
    sid       = "PassTaskRoles"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.execution.arn, aws_iam_role.task.arn]
  }
  statement {
    sid       = "AppDns"
    actions   = ["route53:ChangeResourceRecordSets"]
    resources = ["arn:aws:route53:::hostedzone/${var.hosted_zone_id}"]
  }
}

resource "aws_iam_policy" "deployer" {
  name   = "${local.name}-deployer"
  policy = data.aws_iam_policy_document.deployer.json
}
