// Basit bellek içi hız sınırı (tek bilgisayar için yeterli)
export function createLimiter({ windowMs, max }) {
  // Yalnız otomatik ekran görüntüsü betiği için kapatılabilir
  if (process.env.RATE_LIMIT_DISABLED === "1") return () => ({ ok: true });
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, arr] of hits) {
      const kept = arr.filter((t) => t > cutoff);
      if (kept.length) hits.set(k, kept); else hits.delete(k);
    }
  }, windowMs).unref();

  return function hit(key, nowMs = Date.now()) {
    const cutoff = nowMs - windowMs;
    const arr = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (arr.length >= max) {
      hits.set(key, arr);
      return { ok: false, retryAfter: Math.ceil((arr[0] + windowMs - nowMs) / 1000) };
    }
    arr.push(nowMs);
    hits.set(key, arr);
    return { ok: true };
  };
}
