export function normalizeApiBaseUrl(rawBase: string | undefined | null): string {
  const trimmed = typeof rawBase === 'string' ? rawBase.trim() : '';
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

// Railway runs the Vite build and Express API/WebSocket server together in one service.
// An empty base keeps /api and /ws requests on the same origin.
export function resolveConfiguredApiBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : '';
  return normalizeApiBaseUrl(envBase);
}

export function buildApiUrl(path: string, baseOverride?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base =
    baseOverride !== undefined
      ? normalizeApiBaseUrl(baseOverride)
      : resolveConfiguredApiBaseUrl();
  if (!base) {
    return cleanPath;
  }
  return `${base}${cleanPath}`;
}

export function buildWsUrl(
  path: string,
  options?: {
    baseOverride?: string;
    locationProtocol?: string;
    locationHost?: string;
    token?: string | null;
  }
): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base =
    options?.baseOverride !== undefined
      ? normalizeApiBaseUrl(options.baseOverride)
      : resolveConfiguredApiBaseUrl();

  let originPart = '';
  if (base) {
    if (base.startsWith('https://')) {
      originPart = `wss://${base.slice('https://'.length)}`;
    } else if (base.startsWith('http://')) {
      originPart = `ws://${base.slice('http://'.length)}`;
    } else if (base.startsWith('wss://') || base.startsWith('ws://')) {
      originPart = base;
    } else {
      originPart = `wss://${base}`;
    }
  } else {
    const proto =
      options?.locationProtocol ??
      (typeof window !== 'undefined' ? window.location.protocol : 'http:');
    const host =
      options?.locationHost ??
      (typeof window !== 'undefined' ? window.location.host : 'localhost:3000');
    const wsProto = proto === 'https:' ? 'wss:' : 'ws:';
    originPart = `${wsProto}//${host}`;
  }

  const token = options?.token?.trim();
  if (token && /^[a-f0-9]{64}$/i.test(token)) {
    const sep = cleanPath.includes('?') ? '&' : '?';
    return `${originPart}${cleanPath}${sep}token=${encodeURIComponent(token)}`;
  }
  return `${originPart}${cleanPath}`;
}
