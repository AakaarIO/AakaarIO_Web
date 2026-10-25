# ORION infrastructure (Phase 10)

- `docker/` — multi-stage Dockerfiles for crm-api, databelt-api, and every
  Celery worker. See `docker/README.md`.
- `k8s/` — plain `kubectl`/`kustomize`-apply-able manifests for a local
  kind/minikube deploy. See `k8s/README.md`.
- `terraform/` — AWS modules (VPC, RDS, ElastiCache, S3, EKS + ECR) for a
  real cloud environment. See `terraform/README.md`.

Local dev compose still lives in `../infrastructure/docker-compose.yml`
(pre-existing repo convention, unchanged by this phase) — these three
directories are for building images and deploying them, not for local
dev's Postgres/Redis/MinIO.
