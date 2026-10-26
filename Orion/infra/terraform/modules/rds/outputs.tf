output "endpoint" {
  value = aws_db_instance.this.endpoint
}

output "database_url" {
  description = "The ORION_DATABASE_URL-shaped connection string (password interpolated — treat this output as sensitive, it's marked so)."
  value       = "postgresql+asyncpg://orion:${var.master_password}@${aws_db_instance.this.endpoint}/orion"
  sensitive   = true
}
