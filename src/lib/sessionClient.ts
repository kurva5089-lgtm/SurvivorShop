// In-memory session token store (never written to localStorage or sessionStorage)
let authToken = '';
let authRole: 'user' | 'admin' = 'user';
let authUid = '';
let backendOfflineMode = false;

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

export class ApiUnavailableError extends Error {
  constructor(message = 'Бэкенд-сервер недоступен на этом адресе.') {
    super(message);
    this.name = 'ApiUnavailableError';
  }
}

export function isBackendOfflineMode(): boolean {
  return backendOfflineMode;
}

export function setBackendOfflineMode(flag: boolean): void {
  backendOfflineMode = flag;
}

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

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE ? `${API_BASE}${path}` : path;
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

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(url), {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiUnavailableError('Не удалось подключиться к серверу API.');
  }

  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  const looksJson = contentType.includes('application/json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[');

  if (!looksJson) {
    // Static hosts (e.g. Vercel static build) return plain text/HTML "The page could not be found" for /api/*
    if (res.status === 404 || res.status === 405 || res.status >= 500) {
      throw new ApiUnavailableError(`Сервер API недоступен (HTTP ${res.status}).`);
    }
    throw new Error(`Некорректный ответ сервера (HTTP ${res.status}).`);
  }

  let data: (T & { error?: string }) | null = null;
  try {
    data = JSON.parse(rawText) as T & { error?: string };
  } catch {
    throw new ApiUnavailableError('Сервер вернул некорректный формат данных.');
  }

  if (!res.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  backendOfflineMode = false;
  return data;
}
