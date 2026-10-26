# ORION Terraform (AWS)

Provisions the cloud target named in the architecture doc: a VPC, managed
Postgres (RDS, pgvector-capable engine version), managed Redis
(ElastiCache), an S3 lakehouse bucket, and an EKS cluster + ECR
repositories for the three container images `infra/docker` builds.

```bash
cp terraform.tfvars.example terraform.tfvars   # fill in db_master_password
terraform init
terraform validate
terraform plan
terraform apply
```

**Not run in this repository's own build session** — no `terraform`
binary and no AWS credentials were available in that environment. Every
`.tf` file here was verified to be syntactically valid HCL
(`python-hcl2` parsed all 19 files with zero errors), but `terraform
validate`/`plan`/`apply` — which also check provider schemas, resource
attribute validity, and real API reachability — were not run. Run them
before the first real `apply`.

## Modules

| Module | Provisions |
|---|---|
| `modules/vpc` | 2 public + 2 private subnets across two AZs, one NAT gateway, route tables |
| `modules/rds` | Single-AZ Postgres 17 in staging, Multi-AZ in production; private subnet only, `storage_encrypted = true` |
| `modules/redis` | A single ElastiCache Redis node, private subnet only |
| `modules/s3` | The lakehouse bucket — versioned, encrypted, public access blocked |
| `modules/eks` | The cluster `infra/k8s`'s manifests deploy onto, one managed node group, and the three ECR repositories the CI build/push job pushes to |

## State

No remote backend is configured — add an `s3` (with `dynamodb` locking) or
`terraform cloud` backend block in `versions.tf` before using this against
a real environment with more than one operator.
