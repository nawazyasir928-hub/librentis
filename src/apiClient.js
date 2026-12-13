const apiBaseUrl = String(import.meta.env?.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const socketEndpoint = String(import.meta.env?.VITE_SOCKET_URL || apiBaseUrl).trim();

export async function apiFetch(path, options = {}) {
  if (import.meta.env?.PROD && !apiBaseUrl) {
    throw new Error(
      "The production API URL is not configured. Set VITE_API_BASE_URL to the deployed Librentis backend URL in Vercel."
    );
  }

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
