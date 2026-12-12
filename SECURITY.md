# Security Policy

## Reporting a vulnerability

Please **do not** report security issues in public issues, pull requests or discussions.

Report them privately through
[GitHub's private vulnerability reporting](https://github.com/AakaarIO/AakaarIO_Web/security/advisories/new),
or email **aakaario_official@aakaario.com**.

Include what you found, how to reproduce it, and its impact. We aim to acknowledge
reports within 3 working days and will keep you updated until it is fixed.

## Supported versions

Only the version currently deployed from `main` receives security fixes.

## For contributors

- Never commit real credentials. Use `.env` files (git-ignored) and keep `.env.example` up to date.
- Every pull request is scanned for secrets with gitleaks. A finding blocks the merge.
- If a secret was committed by mistake, tell a maintainer right away. The secret must be
  **rotated** (revoked and replaced), because deleting it from git does not make it safe again.
