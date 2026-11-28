import { getActiveAuthToken, getCachedGmailToken } from './firebaseAuth.ts';

async function buildAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const authToken = await getActiveAuthToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${authToken}`,
    ...(extra || {}),
  };
  const gmailToken = getCachedGmailToken();
  if (gmailToken) {
    headers['X-Gmail-Token'] = gmailToken;
  }
  return headers;
}

export async function apiJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers = await buildAuthHeaders(
    isFormData ? undefined : { 'Content-Type': 'application/json' }
  );

  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error) message = errJson.error;
    } catch {
      // keep fallback message
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export async function apiFetchBlobUrl(url: string): Promise<string> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let message = `Failed to load document (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error) message = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function apiDownloadFile(url: string, filename: string): Promise<void> {
  const blobUrl = await apiFetchBlobUrl(url);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}
