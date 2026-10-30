import { apiUrl, authHeaders } from "./api";

export async function deploymentRequest(
  path,
  { method = "GET", body, signal, key } = {},
) {
  const response = await fetch(apiUrl(`/api/v1/app/deployer${path}`), {
    method,
    signal,
    headers: authHeaders(key ? { "Idempotency-Key": key } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const detail = Array.isArray(result.detail)
      ? result.detail.map((item) => item.msg).join("; ")
      : result.detail;
    throw new Error(
      response.status === 401
        ? "Sign in to manage your applications."
        : detail || "Deployment request failed",
    );
  }
  return result;
}

export async function readSourceFolder(fileList) {
  const selected = Array.from(fileList);
  const accepted = selected.filter(
    (file) =>
      !file.webkitRelativePath
        .split("/")
        .some(
          (part) =>
            [
              "node_modules",
              ".git",
              ".next",
              "__pycache__",
              "venv",
              ".venv",
            ].includes(part) || part.startsWith(".env"),
        ),
  );
  if (
    accepted.length > 500 ||
    accepted.reduce((size, file) => size + file.size, 0) > 2_000_000
  ) {
    throw new Error(
      "Choose up to 500 text source files, below 2 MB. Exclude dependencies and build output.",
    );
  }
  const entries = await Promise.all(
    accepted.map(async (file) => {
      const path =
        file.webkitRelativePath.split("/").slice(1).join("/") || file.name;
      const bytes = await file.arrayBuffer();
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error(
          `Binary file ${path} is unsupported. Use hosted assets or text SVGs.`,
        );
      }
      return [path, text];
    }),
  );
  return Object.fromEntries(entries);
}
