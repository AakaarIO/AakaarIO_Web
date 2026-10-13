# ORION container images

Three multi-stage Dockerfiles: `Dockerfile.crm-api`, `Dockerfile.databelt-api`,
`Dockerfile.worker` (one image for every Celery worker type — see its own
top comment for why). Each builds in a `python:3.12-slim` stage with a
compiler toolchain, then copies only the resulting virtualenv and source
tree into a compiler-free runtime stage running as a non-root `orion` user.

```bash
docker build -f infra/docker/Dockerfile.crm-api      -t orion/crm-api:latest      .
docker build -f infra/docker/Dockerfile.databelt-api -t orion/databelt-api:latest .
docker build -f infra/docker/Dockerfile.worker       -t orion/worker:latest       .

docker run --rm -p 8000:8000 --env-file .env orion/crm-api:latest
curl http://localhost:8000/health
```

Build context is the **repository root** (note the trailing `.` above,
and the `COPY shared ./shared` etc. paths inside each Dockerfile) — not
`infra/docker/` — since every image needs `shared/` plus its own app
directory. `.dockerignore` at the repo root keeps `.venv/`, `node_modules/`,
`tests/`, and `apps/web/` out of the build context.

**Not run in this repository's own build session** — no `docker` binary
was available in that environment, so none of these images were actually
built. Each Dockerfile was reviewed carefully (multi-stage split, explicit
`COPY` paths matching this repo's real layout, non-root user, health
checks matching the real `/health` route) but `docker build` itself
was not exercised — run it before relying on these in a real pipeline.
