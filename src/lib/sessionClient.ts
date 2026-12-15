// In-memory session token store (never written to localStorage or sessionStorage)
let authToken = '';
let authRole: 'user' | 'admin' = 'user';
let authUid = '';

export function setSessionAuth(token: string, role: 'user' | 'admin', uid: string): void {
  authToken = token;
  authRole = role;
  authUid = uid;
}

export function clearSessionAuth(): void {
  authToken = '';
  authRole = 'user';
  authUid = '';
}

export function getSessionToken(): string {
  return authToken;
}

export function getSessionRole(): 'user' | 'admin' {
  return authRole;
}

export function getSessionUid(): string {
  return authUid;
}

export async function apiRequest<T>(
  url: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; requireToken?: boolean } = {},
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  } else if (options.requireToken) {
    throw new Error('Сессия не инициализирована.');
  }

  const res = await fetch(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}
