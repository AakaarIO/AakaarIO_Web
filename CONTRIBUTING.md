# Contributing to AakaarIO

Thanks for helping build AakaarIO! This guide explains how changes get from your
machine to the live site.

## How changes reach production

```
your branch ──PR──▶ CI + maintainer review ──squash merge──▶ main ──▶ auto-deploy to aakaario.com
```

- **Nobody pushes to `main` directly**, maintainers included. Every change is a pull request.
- A PR can be merged when **CI passes** and **a maintainer approves** it (see `.github/CODEOWNERS`).
- Every merge to `main` is tested again and **deployed automatically**. If the new
  version fails its health checks, the server rolls back on its own.
- Releases (`v0.2.0`, ...) and the changelog are generated from PR titles.

## Who can do what

| Role | Can |
| --- | --- |
| Anyone | Open issues, fork the repo and open PRs from the fork |
| Contributors | Open issues; open PRs from a fork of this (private) repo; review |
| Maintainers (@Shreyit, @priyangshu24, @Yeshwanth-Krishna, @Shamanth-8) | Approve and merge PRs, manage releases and deployments |

## Workflow

1. **Find or open an issue** describing the bug or feature, so work isn't duplicated.
2. **Branch** from an up-to-date `main` (contributors) or **fork** the repo (everyone else):
   ```bash
   git switch main && git pull
   git switch -c fix/login-redirect      # feat/..., fix/..., docs/..., chore/...
   ```
3. **Make your change** with tests, and run the checks for the parts you touched (below).
4. **Push and open a PR** against `main`. Fill in the template and link the issue (`Fixes #123`).
5. **Address review comments** by pushing more commits to the same branch.
6. A maintainer **squash-merges** it. Your PR title becomes the commit message on `main`.

## PR titles: Conventional Commits

PR titles are checked automatically, and they drive the version number and changelog:

| Prefix | Use for | Version bump |
| --- | --- | --- |
| `feat: add CSV export` | A new feature | minor |
| `fix: login loops on Safari` | A bug fix | patch |
| `feat!: drop v1 API` | A breaking change | major |
| `docs:`, `chore:`, `refactor:`, `test:`, `ci:`, `perf:` | Everything else | none |

An optional scope names the area: `fix(orion): ...`, `feat(ui): ...`, `fix(api): ...`.

## Local setup

See the [Quick Start in the README](README.md#-quick-start-guide), or run everything with Docker:

```bash
cp .env.docker.example .env    # fill in your own keys
./start.sh
```

Never commit a real `.env` file or a key. Only `*.example` files belong in git, and CI
scans every PR for secrets. If you add a new setting, add it (with a fake value) to the
matching `.env.example`.

## Running the checks locally

CI only runs the jobs for the folders your PR changes.

```bash
# API-Server
cd API-Server && uv run pytest -q

# UI-Server
cd UI-Server && npm ci && npm run test:code && npm run test:editor && npm run test:discovery && npm run build

# Orion backend (needs Postgres + Redis, e.g. from ./start.sh)
cd Orion && pip install -e ".[dev]" && pytest -q
```

## Reporting bugs and security issues

- Bugs and ideas: [open an issue](https://github.com/AakaarIO/AakaarIO_Web/issues/new/choose).
- Security vulnerabilities: **do not open a public issue.** See [SECURITY.md](SECURITY.md).
