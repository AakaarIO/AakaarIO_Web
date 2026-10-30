# The lakehouse bucket — Bronze/Silver/Gold Delta tables and the
# file-backed stream broker's production equivalent (an s3:// URI, see
# ORION_LAKEHOUSE_BASE_URI) land here.

resource "aws_s3_bucket" "lakehouse" {
  bucket = "${var.environment}-orion-lakehouse"
  tags   = { Name = "${var.environment}-orion-lakehouse" }
}

resource "aws_s3_bucket_versioning" "lakehouse" {
  bucket = aws_s3_bucket.lakehouse.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "lakehouse" {
  bucket = aws_s3_bucket.lakehouse.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "lakehouse" {
  bucket                  = aws_s3_bucket.lakehouse.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Storage & Optimize's retention policy (Phase 6) already deletes
# past-TTL rows inside a Delta table; this lifecycle rule is a second,
# independent safety net at the object-storage level for the Delta
# transaction log's own old versions, not a substitute for it.
resource "aws_s3_bucket_lifecycle_configuration" "lakehouse" {
  bucket = aws_s3_bucket.lakehouse.id
  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"
    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}
