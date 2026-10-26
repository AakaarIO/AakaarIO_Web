# ORION Kubernetes manifests

Plain `kubectl`-apply-able YAML (via `kustomize`), not a Helm chart —
either satisfies the deliverable; plain manifests were chosen so every
resource is readable end to end without a templating layer, for a project
this size.

```bash
kind create cluster --name orion   # or: minikube start

# Build the three images locally and load them into the cluster (kind
# does not pull from a registry by default):
docker build -f infra/docker/Dockerfile.crm-api      -t orion/crm-api:latest      .
docker build -f infra/docker/Dockerfile.databelt-api -t orion/databelt-api:latest .
docker build -f infra/docker/Dockerfile.worker       -t orion/worker:latest       .
kind load docker-image orion/crm-api:latest orion/databelt-api:latest orion/worker:latest --name orion

kubectl apply -k infra/k8s
kubectl wait --for=condition=available deployment/postgres deployment/redis -n orion --timeout=120s
kubectl wait --for=condition=complete job/orion-migrate -n orion --timeout=120s
kubectl wait --for=condition=available deployment/crm-api deployment/databelt-api -n orion --timeout=120s

kubectl port-forward -n orion svc/crm-api 8000:8000 &
curl http://localhost:8000/health

kubectl port-forward -n orion svc/databelt-api 8001:8001 &
curl http://localhost:8001/health
```

**Not run in this repository's own build session** — no `kubectl`,
`kind`, or `docker` were available in that environment. Every manifest
was verified to be syntactically valid YAML (parsed cleanly with
`PyYAML`), but no schema validation against the actual Kubernetes API
(`kubectl apply --dry-run=client`/`--dry-run=server`) and no real
`kind`/`minikube` deploy were possible. Run the steps above — which is
exactly what the Phase 10 acceptance criterion asks for — before
considering this manifest set proven.

## What's here

| File | Provides |
|---|---|
| `namespace.yaml` | The `orion` namespace every other manifest targets |
| `configmap.yaml` | Non-secret settings |
| `secret.yaml` | **Template only** — placeholder values; see its own comments |
| `postgres.yaml`, `redis.yaml` | Single-replica Deployments + PVC (Postgres) for a local smoke test; use `infra/terraform`'s RDS/ElastiCache for anything beyond that |
| `migration-job.yaml` | `alembic upgrade head`, run once before the API Deployments |
| `crm-api.yaml`, `databelt-api.yaml` | The two API services — `readiness`/`livenessProbe` both hit `/health`, which deliberately never touches the database (see `shared/api.py`) |
| `worker.yaml` | The Celery worker Deployment (2 replicas) + exactly one Beat scheduler Deployment (never more than one — see its own comment) |
| `kustomization.yaml` | Ties the above into one `kubectl apply -k infra/k8s` |

## Known gaps

- No Ingress/TLS — reach services via `kubectl port-forward` locally, or
  add an Ingress manifest (and a cert-manager `Certificate`) for a real
  environment.
- No `HorizontalPodAutoscaler`, `NetworkPolicy`, or `PodDisruptionBudget`
  yet.
- MinIO is not included here (object storage is handled by `infra
  /terraform`'s S3 bucket for anything beyond local dev, which already
  has MinIO via `infrastructure/docker-compose.yml`).
