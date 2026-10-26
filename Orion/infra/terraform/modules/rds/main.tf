resource "aws_db_subnet_group" "this" {
  name       = "${var.environment}-orion-db"
  subnet_ids = var.private_subnet_ids
  tags       = { Name = "${var.environment}-orion-db-subnet-group" }
}

resource "aws_security_group" "db" {
  name        = "${var.environment}-orion-db-sg"
  description = "Allow Postgres from inside the VPC only"
  vpc_id      = var.vpc_id

  ingress {
    description = "Postgres from within the VPC"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-orion-db-sg" }
}

# pgvector requires Postgres 15+; the engine_version below is picked for
# that (and matches the local dev stack's `pgvector/pgvector:pg17` image).
resource "aws_db_instance" "this" {
  identifier     = "${var.environment}-orion-postgres"
  engine         = "postgres"
  engine_version = "17"

  instance_class        = var.instance_class
  allocated_storage     = var.allocated_storage_gb
  storage_type          = "gp3"
  storage_encrypted     = true
  db_subnet_group_name  = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.db.id]

  db_name  = "orion"
  username = "orion"
  password = var.master_password

  multi_az                = var.environment == "production"
  backup_retention_period = 7
  deletion_protection     = var.environment == "production"
  skip_final_snapshot     = var.environment != "production"
  publicly_accessible     = false

  tags = { Name = "${var.environment}-orion-postgres" }
}
