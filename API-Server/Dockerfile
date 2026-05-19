FROM python:3.13-slim

WORKDIR /app

# System deps for psycopg2 and compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
COPY app ./app
RUN pip install --no-cache-dir ".[dev]"

COPY . .

EXPOSE 8000
CMD ["uvicorn", "app.cai:app", "--host", "0.0.0.0", "--port", "8000"]
