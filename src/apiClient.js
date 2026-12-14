const configuredApiUrl =
  import.meta.env?.VITE_API_BASE_URL ||
  import.meta.env?.VITE_API_URL ||
  "";
const apiBaseUrl = String(configuredApiUrl)
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

export const socketEndpoint = String(import.meta.env?.VITE_SOCKET_URL || apiBaseUrl).trim();

export async function apiFetch(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    credentials: "include",
    ...options,
  });
  const contentType = response.headers.get("content-type") || "";

  if (!/\b(?:application\/json|[^;\s]+\+json)\b/i.test(contentType)) {
    throw new Error(
      `The Librentis API returned ${contentType || "an unknown content type"} instead of JSON. Check the production API URL and deployment routing.`
    );
  }

  return response;
}
