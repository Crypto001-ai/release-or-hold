type Entry<T> = { value: T; storedAt: number; freshUntil: number };

export function createTtlCache<T>(maxEntries = 200) {
  const map = new Map<string, Entry<T>>();

  function prune(now: number) {
    if (map.size <= maxEntries) return;
    const oldest = [...map.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt);
    for (const [key] of oldest.slice(0, map.size - maxEntries)) map.delete(key);
  }

  return {
    getFresh(key: string, now = Date.now()): T | null {
      const entry = map.get(key);
      if (!entry || entry.freshUntil <= now) return null;
      return entry.value;
    },
    getAny(key: string): { value: T; storedAt: number } | null {
      const entry = map.get(key);
      if (!entry) return null;
      return { value: entry.value, storedAt: entry.storedAt };
    },
    set(key: string, value: T, ttlMs: number, now = Date.now()) {
      map.set(key, { value, storedAt: now, freshUntil: now + ttlMs });
      prune(now);
    },
  };
}
