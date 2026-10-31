module "vpc" {
  source      = "./modules/vpc"
  environment = var.environment
  vpc_cidr    = var.vpc_cidr
}

module "rds" {
  source              = "./modules/rds"
  environment         = var.environment
  vpc_id              = module.vpc.vpc_id
  vpc_cidr            = var.vpc_cidr
  private_subnet_ids  = module.vpc.private_subnet_ids
  instance_class      = var.db_instance_class
  allocated_storage_gb = var.db_allocated_storage_gb
  master_password     = var.db_master_password
}

module "redis" {
  source              = "./modules/redis"
  environment         = var.environment
  vpc_id              = module.vpc.vpc_id
  vpc_cidr            = var.vpc_cidr
  private_subnet_ids  = module.vpc.private_subnet_ids
  node_type           = var.redis_node_type
}

module "s3" {
  source      = "./modules/s3"
  environment = var.environment
}

module "eks" {
  source               = "./modules/eks"
  environment          = var.environment
  cluster_version      = var.eks_cluster_version
  public_subnet_ids    = module.vpc.public_subnet_ids
  private_subnet_ids   = module.vpc.private_subnet_ids
  node_instance_types  = var.eks_node_instance_types
  node_desired_size    = var.eks_node_desired_size
}

# Hosting for apps built by AakaarIO's Deploy Agent (Agent 5). Optional:
# set apps_domain + apps_hosted_zone_id to enable.
module "app_hosting" {
  count              = var.apps_domain == "" ? 0 : 1
  source             = "./modules/app_hosting"
  environment        = var.environment
  vpc_id             = module.vpc.vpc_id
  public_subnet_ids  = module.vpc.public_subnet_ids
  private_subnet_ids = module.vpc.private_subnet_ids
  apps_domain        = var.apps_domain
  hosted_zone_id     = var.apps_hosted_zone_id
  listener_shards    = var.apps_listener_shards
}
