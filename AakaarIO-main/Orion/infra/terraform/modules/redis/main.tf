resource "aws_elasticache_subnet_group" "this" {
  name       = "${var.environment}-orion-redis"
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "redis" {
  name        = "${var.environment}-orion-redis-sg"
  description = "Allow Redis from inside the VPC only"
  vpc_id      = var.vpc_id

  ingress {
    description = "Redis from within the VPC"
    from_port   = 6379
    to_port     = 6379
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-orion-redis-sg" }
}

resource "aws_elasticache_cluster" "this" {
  cluster_id           = "${var.environment}-orion-redis"
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = var.node_type
  num_cache_nodes      = 1
  port                 = 6379
  subnet_group_name    = aws_elasticache_subnet_group.this.name
  security_group_ids   = [aws_security_group.redis.id]

  tags = { Name = "${var.environment}-orion-redis" }
}
