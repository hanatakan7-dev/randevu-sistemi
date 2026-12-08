export class ApiError extends Error {
  constructor(code, status, data = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

let csrf = null;
export const setCsrf = (v) => { csrf = v; };

export async function api(path, { method = 'GET', body, passive = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf && method !== 'GET') headers['x-csrf-token'] = csrf;
  if (passive) headers['x-passive'] = '1';
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError('network', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw new ApiError(data?.error ?? 'server_error', res.status, data ?? {});
  return data;
}

/**
 * Yeniden bağlanan SSE akışı. Telefon kilitlenip açılınca ve internet geri gelince
 * durumu yeniden çeker. onStatus('online' | 'offline').
 */
export function liveStream(url, { onEvent, onStatus, refetch }) {
  let es = null;
  let closed = false;
  let retryTimer = null;
  let offline = false;

  const setOffline = (v) => {
    if (v === offline) return;
    offline = v;
    onStatus?.(v ? 'offline' : 'online');
  };

  const connect = () => {
    if (closed) return;
    es?.close();
    es = new EventSource(url);
    es.onopen = () => setOffline(false);
    es.onerror = () => {
      // Tarayıcı kendisi yeniden dener; uzun sürerse uyarı göster
      if (es.readyState === EventSource.CLOSED) {
        setOffline(true);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, 3000);
      } else if (!navigator.onLine) {
        setOffline(true);
      }
    };
    for (const ev of ['state', 'change', 'hello', 'slots']) {
      es.addEventListener(ev, (e) => {
        setOffline(false);
        let data = null;
        try { data = JSON.parse(e.data); } catch { /* boş */ }
        onEvent?.(ev, data);
      });
    }
  };

  const resync = async () => {
    try {
      await refetch?.();
      setOffline(false);
    } catch (e) {
      if (e.code === 'network') setOffline(true);
    }
    if (!es || es.readyState === EventSource.CLOSED) connect();
  };

  const onVisible = () => { if (document.visibilityState === 'visible') resync(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', resync);
  window.addEventListener('online', () => { setOffline(false); connect(); resync(); });
  window.addEventListener('offline', () => setOffline(true));

  connect();
  return {
    close() {
      closed = true;
      es?.close();
      clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
    },
    resync,
  };
}
