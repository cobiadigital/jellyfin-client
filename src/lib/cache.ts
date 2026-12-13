import { db } from './db';

const TIMEOUT_MS = 8000;
const SLOW_MS = 1500; // with a stored copy, wait this long for the network before showing it
const MAX_ENTRIES = 500;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TRIM_EVERY = 50; // writes between trims (plus one soon after the app opens)
let writes = TRIM_EVERY - 5;

/**
 * JSON fetch that writes every successful response to IndexedDB. It prefers the network, but
 * when a stored copy exists it only waits SLOW_MS: on a slow connection the stored copy is shown
 * and the network response, when it arrives, refreshes the store for next time. With no stored
 * copy it waits up to TIMEOUT_MS. Offline, the stored copy is used straight away.
 */
export async function cachedJson<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const store = await db();
  if (!navigator.onLine) {
    const hit = await store.get('api', key);
    if (hit) return hit.data as T;
  }
  const network = withTimeout(fetcher(), TIMEOUT_MS).then((data) => {
    store
      .put('api', { key, data, savedAt: Date.now() })
      .then(() => {
        if (++writes >= TRIM_EVERY) return trimApiCache();
      })
      .catch(() => {});
    return data;
  });
  network.catch(() => {}); // a late failure after the stored copy was shown is not an error
  const hit = await store.get('api', key);
  if (!hit) return network;
  const slow = new Promise<'slow'>((resolve) => setTimeout(() => resolve('slow'), SLOW_MS));
  try {
    const first = await Promise.race([network, slow]);
    return first === 'slow' ? (hit.data as T) : first;
  } catch {
    return hit.data as T;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Request timed out')), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

/** Drop responses older than MAX_AGE_MS, then the oldest beyond MAX_ENTRIES. Reads keys only, never payloads. */
export async function trimApiCache() {
  writes = 0;
  const tx = (await db()).transaction('api', 'readwrite');
  const bySaved = tx.store.index('bySaved');
  let extra = (await bySaved.count()) - MAX_ENTRIES;
  const cutoff = Date.now() - MAX_AGE_MS;
  for (let c = await bySaved.openKeyCursor(); c; c = await c.continue()) {
    if (extra <= 0 && c.key >= cutoff) break;
    await tx.store.delete(c.primaryKey);
    extra--;
  }
  await tx.done;
}

export async function apiCacheCount() {
  return (await db()).count('api');
}

export async function clearApiCache() {
  await (await db()).clear('api');
}
