"""End-to-end Data Belt demo against a real business dataset.

Registers a data source, builds a pipeline over it (source -> quality ->
transform -> warehouse load), triggers a run, and polls until it settles —
driving the live HTTP API exactly as the web app does, so what it proves is
the deployed path and not a test harness.

    # against a published Kaggle dataset (needs a Kaggle API token)
    python -m scripts.demo_kaggle --dataset carrie1/ecommerce-data \
        --file data.csv --columns InvoiceNo,Description,Quantity,UnitPrice,Country

    # against any public CSV URL — no account, no credentials
    python -m scripts.demo_kaggle --url https://example.com/sales.csv \
        --columns City,Product line,Unit price,Quantity,Total

    # against a generated local CSV of the same shape
    python -m scripts.demo_kaggle --local

Kaggle credentials come from `ORION_KAGGLE_USERNAME` / `ORION_KAGGLE_KEY`
(or `--username` / `--key`); get a token from kaggle.com -> Settings ->
Create New Token, which downloads a kaggle.json holding both values.
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

CRM_URL = "http://localhost:8000"
BELT_URL = "http://localhost:8001"

#: The five business fields the demo narrows any wider dataset down to.
DEMO_COLUMNS = ["InvoiceNo", "Description", "Quantity", "UnitPrice", "Country"]

#: Bronze -> Silver: type the raw strings and drop rows that cannot be priced.
#: The transform engines expose the batch as a table called `input`.
SILVER_SQL = """
SELECT
    InvoiceNo,
    Description,
    CAST(Quantity AS BIGINT) AS Quantity,
    CAST(UnitPrice AS DOUBLE) AS UnitPrice,
    Country
FROM input
WHERE Quantity IS NOT NULL
  AND UnitPrice IS NOT NULL
  AND Quantity != ''
  AND UnitPrice != ''
"""

#: Silver -> Gold: the business question — revenue by country.
GOLD_SQL = """
SELECT
    Country,
    COUNT(*) AS order_lines,
    SUM(Quantity) AS units,
    ROUND(SUM(Quantity * UnitPrice), 2) AS revenue
FROM input
GROUP BY Country
ORDER BY revenue DESC
"""


class DemoError(RuntimeError):
    """Something the operator needs to fix before the demo can run."""


# ── HTTP ──────────────────────────────────────────────────────────────────


def request(
    method: str,
    url: str,
    *,
    body: dict[str, Any] | None = None,
    token: str | None = None,
    headers: dict[str, str] | None = None,
) -> Any:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Accept", "application/json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    for key, value in (headers or {}).items():
        req.add_header(key, value)

    try:
        with urllib.request.urlopen(req, timeout=180) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")[:400]
        raise DemoError(f"{method} {url} -> HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise DemoError(
            f"Cannot reach {url} ({exc.reason}). Start the APIs with "
            "`make run-crm` and `make run-databelt`."
        ) from exc


def login(email: str, password: str, workspace_id: str) -> str:
    tokens = request(
        "POST",
        f"{CRM_URL}/api/v1/auth/login",
        body={"email": email, "password": password},
        headers={"X-Workspace-Id": workspace_id},
    )
    return str(tokens["access_token"])


# ── local sample, for running without a Kaggle token ──────────────────────

_DESCRIPTIONS = [
    "WHITE HANGING HEART T-LIGHT HOLDER",
    "REGENCY CAKESTAND 3 TIER",
    "JUMBO BAG RED RETROSPOT",
    "PARTY BUNTING",
    "ASSORTED COLOUR BIRD ORNAMENT",
]
_COUNTRIES = ["United Kingdom", "Germany", "France", "EIRE", "Netherlands"]


def write_local_csv(path: Path, rows: int) -> Path:
    """A stand-in with the same five columns as the Kaggle retail dataset."""
    rng = random.Random(20260925)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(DEMO_COLUMNS)
        for index in range(rows):
            writer.writerow(
                [
                    f"5{36365 + index // 4}",
                    rng.choice(_DESCRIPTIONS),
                    rng.randint(1, 48),
                    f"{rng.uniform(0.42, 12.75):.2f}",
                    rng.choice(_COUNTRIES),
                ]
            )
    return path


# ── demo steps ────────────────────────────────────────────────────────────


def register_source(token: str, args: argparse.Namespace) -> dict[str, Any]:
    if args.url:
        config: dict[str, Any] = {"url": args.url, "cache_dir": args.cache_dir}
        if args.columns:
            config["columns"] = [c.strip() for c in args.columns.split(",")]
        if args.file:
            config["file"] = args.file
        payload = {"name": args.source_name, "connector_type": "HTTP", "config": config}
        print(f"  http        {args.url}")
    elif args.local:
        csv_path = write_local_csv(Path(args.cache_dir) / "retail_orders.csv", args.rows)
        payload = {
            "name": args.source_name,
            "connector_type": "CSV",
            "config": {"file_path": str(csv_path.resolve())},
        }
        print(f"  local CSV   {csv_path} ({args.rows} rows)")
    else:
        config: dict[str, Any] = {
            "dataset": args.dataset,
            "columns": args.columns.split(","),
            "cache_dir": args.cache_dir,
        }
        if args.file:
            config["file"] = args.file
        if args.username:
            config["username"] = args.username
        payload = {
            "name": args.source_name,
            "connector_type": "KAGGLE",
            "config": config,
            # The API key is the credential — stored envelope-encrypted, never
            # echoed back by the read schema.
            "credential": args.key or None,
        }
        print(f"  kaggle      {args.dataset} -> {args.columns}")

    try:
        return dict(request("POST", f"{BELT_URL}/api/v1/sources", body=payload, token=token))
    except DemoError as exc:
        if "409" not in str(exc):
            raise
        existing = request("GET", f"{BELT_URL}/api/v1/sources?limit=200", token=token)
        for item in existing["items"]:
            if item["name"] == args.source_name:
                print("  (reusing the source registered by an earlier run)")
                return dict(item)
        raise


def build_pipeline(
    token: str,
    source_id: str,
    dataset_key: str,
    name: str,
    *,
    silver_sql: str = "",
    gold_sql: str = "",
) -> dict[str, Any]:
    """source -> quality -> transform(silver) -> transform(gold) -> warehouse."""
    nodes = [
        {
            "key": "source",
            "node_type": "SOURCE",
            "config": {
                "source_id": source_id,
                "dataset_key": dataset_key,
                # Registers the schema and lands the raw rows in Bronze.
                "land_bronze": True,
                "chunk_size": 500,
            },
        },
        {
            "key": "quality",
            "node_type": "QUALITY_CHECK",
            "config": {"source_id": source_id, "chunk_size": 500},
        },
        {
            "key": "to_silver",
            "node_type": "TRANSFORM",
            "config": {
                "dataset_key": dataset_key,
                "engine": "polars",
                "target_layer": "silver",
                "sql": silver_sql or SILVER_SQL,
            },
        },
        {
            "key": "to_gold",
            "node_type": "TRANSFORM",
            "config": {
                "dataset_key": dataset_key,
                "engine": "polars",
                "target_layer": "gold",
                "sql": gold_sql or GOLD_SQL,
            },
        },
        {
            "key": "load",
            "node_type": "WAREHOUSE_LOAD",
            "config": {"dataset_key": dataset_key, "database": "orion", "schema": "gold"},
        },
    ]
    edges = [
        {"from_key": "source", "to_key": "quality"},
        {"from_key": "quality", "to_key": "to_silver"},
        {"from_key": "to_silver", "to_key": "to_gold"},
        {"from_key": "to_gold", "to_key": "load"},
    ]
    payload = {
        "name": name,
        "description": "Data Belt demo pipeline",
        "nodes": nodes,
        "edges": edges,
    }

    try:
        return dict(request("POST", f"{BELT_URL}/api/v1/pipelines", body=payload, token=token))
    except DemoError as exc:
        if "409" not in str(exc):
            raise
        existing = request("GET", f"{BELT_URL}/api/v1/pipelines?limit=200", token=token)
        for item in existing["items"]:
            if item["name"] == name:
                print("  (reusing the pipeline created by an earlier run)")
                return dict(item)
        raise


def poll_run(token: str, run_id: str, *, timeout: float) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    seen: str | None = None
    while time.monotonic() < deadline:
        run = request("GET", f"{BELT_URL}/api/v1/runs/{run_id}", token=token)
        state = str(run["state"])
        if state != seen:
            print(f"  run state   {state}")
            seen = state
        if state in {"SUCCESS", "FAILED"}:
            return dict(run)
        time.sleep(1.5)
    raise DemoError(
        f"run {run_id} was still {seen} after {timeout:.0f}s — is a Celery worker running? "
        "Start one with `make worker`."
    )


# ── entrypoint ────────────────────────────────────────────────────────────


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--workspace-id", required=True, help="printed by `make bootstrap`")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--dataset", default="carrie1/ecommerce-data", help="owner/dataset-slug")
    parser.add_argument("--file", default="data.csv", help="which CSV inside the archive")
    parser.add_argument("--columns", default=",".join(DEMO_COLUMNS))
    parser.add_argument(
        "--username", default=None, help="Kaggle username (else ORION_KAGGLE_USERNAME)"
    )
    parser.add_argument("--key", default=None, help="Kaggle API key (else ORION_KAGGLE_KEY)")
    parser.add_argument("--url", default=None, help="public CSV URL (no credentials needed)")
    parser.add_argument("--local", action="store_true", help="use a generated CSV, no Kaggle token")
    parser.add_argument("--rows", type=int, default=2000, help="rows for --local")
    parser.add_argument("--cache-dir", default=".orion-cache/kaggle")
    parser.add_argument("--source-name", default="Retail orders (demo)")
    parser.add_argument("--pipeline-name", default="Retail orders demo")
    parser.add_argument("--dataset-key", default="retail_orders")
    parser.add_argument("--silver-sql", default=None, help="override the Bronze->Silver SQL")
    parser.add_argument("--gold-sql", default=None, help="override the Silver->Gold SQL")
    parser.add_argument("--timeout", type=float, default=180.0)
    args = parser.parse_args(argv)

    print("→ signing in")
    token = login(args.email, args.password, args.workspace_id)

    print("→ registering the data source")
    source = register_source(token, args)
    print(f"  source      {source['id']}")

    print("→ testing the connection")
    test = request(
        "POST", f"{BELT_URL}/api/v1/sources/{source['id']}/test-connection", body={}, token=token
    )
    print(f"  {'ok' if test.get('ok') else 'FAILED'}: {test.get('message')}")
    if not test.get("ok"):
        raise DemoError("connection test failed — fix the source config or credentials first")

    print("→ discovering the schema")
    discovered = request(
        "POST", f"{BELT_URL}/api/v1/sources/{source['id']}/discover-schema", body={}, token=token
    )
    for column in discovered["columns"]:
        print(f"  {column['name']:<28} {column['data_type']}")

    print("→ building the pipeline")
    pipeline = build_pipeline(
        token,
        str(source["id"]),
        args.dataset_key,
        args.pipeline_name,
        silver_sql=args.silver_sql or SILVER_SQL,
        gold_sql=args.gold_sql or GOLD_SQL,
    )
    print(f"  pipeline    {pipeline['id']}")

    print("→ triggering a run")
    run = request(
        "POST", f"{BELT_URL}/api/v1/pipelines/{pipeline['id']}/trigger", body={}, token=token
    )
    settled = poll_run(token, str(run["id"]), timeout=args.timeout)

    print()
    print(f"RESULT: {settled['state']}")
    if settled.get("output"):
        print(json.dumps(settled["output"], indent=2)[:1200])
    if settled.get("error"):
        print(f"error: {settled['error']}")
    return 0 if settled["state"] == "SUCCESS" else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except DemoError as exc:
        print(f"\nDEMO FAILED: {exc}", file=sys.stderr)
        sys.exit(2)
