import { db, type CatalogRecord, type CatalogType } from './db';
import { catalogPage, playlistMembers, type Item, type LibraryKind, type LibrarySort, type SortOrder } from './jellyfin';
import { auth } from './session.svelte';

/**
 * Local copy of the server's catalog (artists, albums, playlists, genres, songs) in IndexedDB,
 * so search and filtering are instant and work offline. Separate from cache.ts, which caches
 * individual API responses. The index belongs to one server and user; it is cleared on logout.
 */

const TYPES: CatalogType[] = ['artist', 'album', 'playlist', 'genre', 'song'];
const PAGE: Record<CatalogType, number> = { artist: 1000, genre: 1000, album: 1000, playlist: 1000, song: 2000 };
const MIN_GAP_MS = 2 * 60 * 1000; // after the check on app load, refocus/online checks at most this often
const NEWEST = 100; // artists and genres can't be filtered by date: look at this many of the newest
const META_KEY = 'catalog:meta';
const RESULT_CAP = 300;

interface TypeMeta {
  complete: boolean;
  cursor: number; // next StartIndex of an unfinished full sweep
  skew?: number; // server count minus local count after the last full sweep, so a steady gap doesn't force re-reads
}

interface Meta {
  scope: string; // server + user the index belongs to
  syncId: string; // id of the sweep in progress, or the last one finished
  lastSync: number;
  lastFull: number;
  types: Record<CatalogType, TypeMeta>;
}

export const catalog = $state<{ status: 'idle' | 'syncing' | 'offline' | 'error'; progress: string; version: number }>({
  status: 'idle',
  progress: '',
  version: 0, // bumped whenever the data changes, so views can refresh
});

const mem: Record<CatalogType, Map<string, CatalogRecord>> = { artist: new Map(), album: new Map(), playlist: new Map(), genre: new Map(), song: new Map() };
let loaded: Promise<Meta | null> | undefined;
let running = false;
let lastCheck = 0; // in memory, so every app load checks once
let changes = 0; // bumped on every write to `mem`, so sorted listings know when to rebuild
let epoch = 0; // bumped by clearCatalog so a sync in flight stops writing

const scopeOf = () => (auth.session && !auth.session.demo ? `${auth.session.server}|${auth.session.userId}` : '');
const emptyMeta = (scope: string): Meta => ({
  scope,
  syncId: '',
  lastSync: 0,
  lastFull: 0,
  types: { artist: { complete: false, cursor: 0 }, album: { complete: false, cursor: 0 }, playlist: { complete: false, cursor: 0 }, genre: { complete: false, cursor: 0 }, song: { complete: false, cursor: 0 } },
});

export function normalize(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// ---------- storage ----------

async function readMeta(): Promise<Meta | null> {
  return ((await (await db()).get('state', META_KEY)) as Meta | undefined) ?? null;
}

async function writeMeta(meta: Meta) {
  await (await db()).put('state', JSON.parse(JSON.stringify(meta)), META_KEY);
}

/** Load the stored index into memory once (dropping it if it belongs to someone else). */
function load(): Promise<Meta | null> {
  if (!scopeOf()) return Promise.resolve(null); // signed out or demo: nothing to load, and don't cache that
  loaded ??= (async () => {
    const scope = scopeOf();
    let meta = await readMeta();
    if (meta && meta.scope !== scope) {
      await clearStore();
      meta = null;
    }
    const store = await db();
    const legacy: CatalogRecord[] = [];
    for (const type of TYPES) {
      mem[type].clear();
      for (const r of await store.getAllFromIndex('catalog', 'byType', type)) {
        if ('q' in r) legacy.push(r);
        mem[type].set(r.id, derive(r));
      }
    }
    changes++;
    // Records saved before n and q were derived on load still carry them: rewrite those once, slimmer.
    if (legacy.length) {
      const tx = store.transaction('catalog', 'readwrite');
      Promise.all([...legacy.map((r) => tx.store.put(slim(r))), tx.done]).catch(() => {});
    }
    return meta;
  })();
  return loaded;
}

async function clearStore() {
  const store = await db();
  await store.clear('catalog');
  await store.delete('state', META_KEY);
  for (const type of TYPES) mem[type].clear();
  changes++;
}

/** Drop the whole index (Settings, logout). Any sync in progress notices and stops. */
export async function clearCatalog() {
  epoch++;
  loaded = undefined;
  await clearStore();
  catalog.status = 'idle';
  catalog.progress = '';
  catalog.version++;
}

// ---------- building ----------

/** Fill in the fields that are worked out from the others rather than stored. */
function derive(r: CatalogRecord): CatalogRecord {
  r.n = normalize(r.name);
  r.q = normalize([r.name, r.artist, r.album].filter(Boolean).join(' '));
  return r;
}

/** The record as stored: without the derived n and q, which roughly a third of its size. */
function slim(r: CatalogRecord) {
  const { n: _n, q: _q, ...stored } = r;
  return stored as CatalogRecord;
}

function toRecord(type: CatalogType, it: Item, syncId: string): CatalogRecord {
  const name = it.Name ?? '';
  const artist = type === 'song' ? (it.Artists?.[0] ?? it.AlbumArtist) : type === 'album' ? it.AlbumArtist : undefined;
  const r: CatalogRecord = { id: it.Id, type, name, n: '', q: '', s: syncId };
  if (artist) r.artist = artist;
  if (type === 'song') {
    if (it.ArtistItems?.[0]) r.artistId = it.ArtistItems[0].Id;
    if (it.Album) r.album = it.Album;
    if (it.AlbumId) r.albumId = it.AlbumId;
    if (it.RunTimeTicks) r.dur = it.RunTimeTicks;
    if (it.IndexNumber != null) r.track = it.IndexNumber;
    if (it.ParentIndexNumber != null) r.disc = it.ParentIndexNumber;
    if (it.AlbumPrimaryImageTag) r.img = it.AlbumPrimaryImageTag;
  } else {
    if (it.ImageTags?.Primary) r.img = it.ImageTags.Primary;
    if (it.ChildCount) r.count = it.ChildCount;
  }
  if (it.DateCreated) r.added = it.DateCreated;
  if (it.ProductionYear) r.year = it.ProductionYear;
  return derive(r);
}

async function putPage(records: CatalogRecord[]) {
  // Keep a playlist's stored track list while its track count is unchanged; otherwise refetch it.
  for (const r of records) {
    const prev = r.type === 'playlist' ? mem.playlist.get(r.id) : undefined;
    if (prev?.members && prev.count === r.count) r.members = prev.members;
  }
  const tx = (await db()).transaction('catalog', 'readwrite');
  await Promise.all([...records.map((r) => tx.store.put(slim(r))), tx.done]);
  for (const r of records) mem[r.type].set(r.id, r);
  changes++;
}

async function dropStale(type: CatalogType, syncId: string) {
  const stale = [...mem[type].values()].filter((r) => r.s !== syncId).map((r) => r.id);
  for (let i = 0; i < stale.length; i += 500) {
    const tx = (await db()).transaction('catalog', 'readwrite');
    await Promise.all([...stale.slice(i, i + 500).map((id) => tx.store.delete(id)), tx.done]);
  }
  for (const id of stale) mem[type].delete(id);
  if (stale.length) changes++;
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

class Stop extends Error {}

/** Fetch every item of a type in pages, resuming from the saved cursor. */
async function sweep(type: CatalogType, meta: Meta, guard: () => void) {
  const t = meta.types[type];
  t.complete = false;
  for (;;) {
    guard();
    const page = await catalogPage(type, t.cursor, PAGE[type]);
    guard();
    if (page.Items.length) await putPage(page.Items.map((it) => toRecord(type, it, meta.syncId)));
    t.cursor += page.Items.length;
    catalog.progress = `${label(type)} ${Math.min(t.cursor, page.TotalRecordCount).toLocaleString()} of ${page.TotalRecordCount.toLocaleString()}`;
    catalog.version++;
    const done = !page.Items.length || t.cursor >= page.TotalRecordCount;
    if (done) await dropStale(type, meta.syncId);
    if (done) {
      t.skew = page.TotalRecordCount - mem[type].size;
      t.complete = true;
      t.cursor = 0;
    }
    await writeMeta(meta);
    if (done) return;
    await yieldToUi();
  }
}

/**
 * Add what's new without re-reading everything. Albums, songs and playlists ask for items saved
 * since the last check; artists and genres, which the server can't filter by date, look at the
 * newest few. If the local count still differs from the server's afterwards (something was
 * deleted, or more changed than one page holds), that one type is re-read in full.
 */
async function refreshType(type: CatalogType, meta: Meta, guard: () => void) {
  const byDate = type === 'album' || type === 'song' || type === 'playlist';
  const since = new Date(meta.lastSync - 60_000).toISOString();
  const page = byDate ? await catalogPage(type, 0, PAGE[type], since) : await catalogPage(type, 0, NEWEST, undefined, true);
  guard();
  if (!byDate || page.TotalRecordCount <= PAGE[type]) {
    if (page.Items.length) await putPage(page.Items.map((it) => toRecord(type, it, meta.syncId)));
    const total = byDate ? (await catalogPage(type, 0, 0)).TotalRecordCount : page.TotalRecordCount;
    guard();
    if (total - (meta.types[type].skew ?? 0) === mem[type].size) return;
  }
  meta.types[type].cursor = 0;
  await sweep(type, meta, guard);
}

const toMembers = (items: Item[]): [string, string?][] => items.map((t) => (t.PlaylistItemId ? [t.Id, t.PlaylistItemId] : [t.Id]));

async function storeMembers(r: CatalogRecord, members: [string, string?][]) {
  const next = { ...r, members };
  await (await db()).put('catalog', slim(next));
  mem.playlist.set(r.id, next);
  changes++;
}

/** Fetch the track list of each playlist that doesn't have one stored (new or changed ones). */
async function fillPlaylists(guard: () => void) {
  for (const r of [...mem.playlist.values()]) {
    if (r.members) continue;
    const items = await playlistMembers(r.id);
    guard();
    await storeMembers(r, toMembers(items));
  }
}

const label = (t: CatalogType) => ({ artist: 'Artists', album: 'Albums', playlist: 'Playlists', genre: 'Genres', song: 'Songs' })[t];

/**
 * Build or refresh the index. `force` ignores the refresh interval (Sync now).
 * Safe to call any time: it does nothing when offline, in demo mode, or while already running.
 */
export async function syncCatalog(force = false) {
  const scope = scopeOf();
  if (!scope || running) return;
  if (!navigator.onLine) {
    catalog.status = 'offline';
    return;
  }
  running = true;
  const mine = epoch;
  const guard = () => {
    if (epoch !== mine || scopeOf() !== scope) throw new Stop();
    if (!navigator.onLine) throw new Error('Offline');
  };
  try {
    let meta = (await load()) ?? emptyMeta(scope);
    guard();
    const now = Date.now();
    const built = TYPES.every((t) => meta.types[t].complete);
    if (built && !force && now - lastCheck < MIN_GAP_MS) return;
    lastCheck = now;
    catalog.status = 'syncing';
    // A first build and Sync now re-read everything. Otherwise only look for what's new.
    const full = !built || force;
    if (built || !meta.syncId) meta.syncId = crypto.randomUUID(); // an unfinished build resumes under its old id
    if (built && full) for (const t of TYPES) meta.types[t] = { complete: false, cursor: 0 };
    for (const type of ['artist', 'genre', 'playlist', 'album', 'song'] as const) {
      if (!built && meta.types[type].complete) continue; // finished before an earlier interruption
      if (built && !full) await refreshType(type, meta, guard);
      else await sweep(type, meta, guard);
    }
    await fillPlaylists(guard);
    meta.lastSync = now;
    if (full) meta.lastFull = now;
    guard();
    await writeMeta(meta);
    catalog.status = 'idle';
    catalog.progress = '';
  } catch (err) {
    catalog.progress = '';
    if (err instanceof Stop) catalog.status = 'idle';
    else catalog.status = navigator.onLine ? 'error' : 'offline';
  } finally {
    running = false;
    catalog.version++;
  }
}

let watching = false;

/** Check now (app load), and again when the connection returns or the app is reopened (rate limited). */
export function startCatalogSync() {
  syncCatalog();
  if (watching) return;
  watching = true;
  const again = () => syncCatalog();
  addEventListener('online', again);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && again());
}

// ---------- querying ----------

const KIND_TYPE: Record<LibraryKind, CatalogType> = { albums: 'album', artists: 'artist', playlists: 'playlist', tracks: 'song', genres: 'genre' };

function toItem(r: CatalogRecord): Item {
  const item: Item = { Id: r.id, Name: r.name, Type: { artist: 'MusicArtist', album: 'MusicAlbum', playlist: 'Playlist', genre: 'MusicGenre', song: 'Audio' }[r.type] };
  if (r.year) item.ProductionYear = r.year;
  if (r.count) item.ChildCount = r.count;
  if (r.added) item.DateCreated = r.added;
  if (r.type === 'song') {
    if (r.artist) item.Artists = [r.artist];
    item.AlbumArtist = r.artist;
    item.Album = r.album;
    item.AlbumId = r.albumId;
    item.RunTimeTicks = r.dur;
    item.IndexNumber = r.track;
    item.ParentIndexNumber = r.disc;
    if (r.artistId && r.artist) item.ArtistItems = [{ Id: r.artistId, Name: r.artist }];
    if (r.img) item.AlbumPrimaryImageTag = r.img;
  } else {
    item.AlbumArtist = r.artist;
    if (r.img) item.ImageTags = { Primary: r.img };
  }
  return item;
}

function matcher(term: string) {
  const words = normalize(term).split(/\s+/).filter(Boolean);
  return {
    words,
    test: (r: CatalogRecord) => words.every((w) => r.q.includes(w)),
    // Names that start with, then contain a word starting with, the whole term rank first.
    rank: (r: CatalogRecord) => {
      const full = words.join(' ');
      return r.n.startsWith(full) ? 0 : r.n.includes(' ' + full) ? 1 : 2;
    },
  };
}

function find(type: CatalogType, term: string, cap: number): CatalogRecord[] {
  const m = matcher(term);
  if (!m.words.length) return [];
  const hits: [number, CatalogRecord][] = [];
  for (const r of mem[type].values()) if (m.test(r)) hits.push([m.rank(r), r]);
  hits.sort((a, b) => a[0] - b[0] || a[1].n.localeCompare(b[1].n));
  return hits.slice(0, cap).map((h) => h[1]);
}

/** True once every type has been fully indexed for the signed-in server and user. */
export async function catalogComplete() {
  const meta = await load();
  return !!meta && TYPES.every((t) => meta.types[t].complete);
}

/** Results from the local index, or null when nothing has been indexed yet. */
export async function searchCatalog(term: string) {
  await load();
  if (!TYPES.some((t) => mem[t].size)) return null;
  const pick = (t: CatalogType, cap: number) => find(t, term, cap).map(toItem);
  return { artists: pick('artist', 20), albums: pick('album', 20), tracks: pick('song', 40), playlists: pick('playlist', 20) };
}

/** A library tab filtered from the local index, or null when that tab isn't indexed enough to use. */
export async function filterCatalog(kind: LibraryKind, term: string, sort: LibrarySort, order: SortOrder, requireComplete: boolean) {
  const meta = await load();
  const type = KIND_TYPE[kind];
  if (!meta || !mem[type].size || (requireComplete && !meta.types[type].complete)) return null;
  const key = (r: CatalogRecord) => (sort === 'artist' ? `${normalize(r.artist ?? '')}\u0000${r.n}` : sort === 'released' ? String(r.year ?? '').padStart(4, '0') + r.n : sort === 'added' ? (r.added ?? '') : r.n);
  const dir = order === 'Descending' ? -1 : 1;
  const hits = find(type, term, RESULT_CAP).sort((a, b) => dir * key(a).localeCompare(key(b)));
  return { Items: hits.map(toItem), TotalRecordCount: hits.length, StartIndex: 0 };
}

// Close to Jellyfin's SortName: ignore case, accents and a leading article, and order numbers naturally.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const sortName = (r: CatalogRecord) => r.n.replace(/^(the|a|an) /, '');

let sorted: { key: string; list: CatalogRecord[] } | undefined;

/**
 * One page of an unfiltered library tab, read from the local index so it shows without waiting
 * on the network. Null until that type has been fully indexed at least once; after that a
 * refresh in progress keeps serving the copy already stored.
 */
export async function listCatalog(kind: LibraryKind, sort: LibrarySort, order: SortOrder, offset: number, limit: number) {
  const meta = await load();
  const type = KIND_TYPE[kind];
  if (!meta || !mem[type].size || !(meta.types[type].complete || meta.lastFull > 0)) return null;
  const key = `${type}|${sort}|${order}|${changes}`;
  if (sorted?.key !== key) {
    const name = (a: CatalogRecord, b: CatalogRecord) => collator.compare(sortName(a), sortName(b));
    const by: (a: CatalogRecord, b: CatalogRecord) => number =
      sort === 'artist'
        ? (a, b) => collator.compare(a.artist ?? '', b.artist ?? '') || name(a, b)
        : sort === 'released'
          ? (a, b) => (a.year ?? 0) - (b.year ?? 0) || name(a, b)
          : sort === 'added'
            ? (a, b) => (a.added ?? '').localeCompare(b.added ?? '') || name(a, b)
            : name;
    const dir = order === 'Descending' ? -1 : 1;
    sorted = { key, list: [...mem[type].values()].sort((a, b) => dir * by(a, b)) };
  }
  return { Items: sorted.list.slice(offset, offset + limit).map(toItem), TotalRecordCount: sorted.list.length, StartIndex: offset };
}

/** An album and its songs from the local index, so the album page can show without the network. */
export async function catalogAlbum(id: string): Promise<{ item: Item; tracks: Item[] } | null> {
  await load();
  const album = mem.album.get(id);
  if (!album) return null;
  const songs = [...mem.song.values()].filter((r) => r.albumId === id);
  if (!songs.length) return null;
  songs.sort((a, b) => (a.disc ?? 1) - (b.disc ?? 1) || (a.track ?? 0) - (b.track ?? 0) || collator.compare(a.n, b.n));
  return { item: toItem(album), tracks: songs.map(toItem) };
}

/** A playlist and its songs from the local index, or null if its track list isn't stored or a song is missing. */
export async function catalogPlaylist(id: string): Promise<{ item: Item; tracks: Item[] } | null> {
  await load();
  const pl = mem.playlist.get(id);
  if (!pl?.members) return null;
  const tracks: Item[] = [];
  for (const [songId, pid] of pl.members) {
    const song = mem.song.get(songId);
    if (!song) return null;
    tracks.push(pid ? { ...toItem(song), PlaylistItemId: pid } : toItem(song));
  }
  return { item: toItem(pl), tracks };
}

/** Save a playlist's track list as the server just returned it, so the next open is current. */
export async function rememberPlaylist(id: string, tracks: Item[]) {
  await load();
  const pl = mem.playlist.get(id);
  if (pl) await storeMembers(pl, toMembers(tracks)).catch(() => {});
}

// ---------- Settings ----------

export interface CatalogStats {
  lastSync: number;
  counts: Record<CatalogType, number>;
  bytes: number;
  complete: boolean;
}

export async function catalogStats(): Promise<CatalogStats> {
  const meta = await load();
  const counts = {} as Record<CatalogType, number>;
  let size = 0;
  for (const t of TYPES) {
    counts[t] = mem[t].size;
    // Sample the first few records and scale up, rather than serializing a huge library.
    let n = 0;
    let sample = 0;
    for (const r of mem[t].values()) {
      sample += JSON.stringify(slim(r)).length;
      if (++n === 200) break;
    }
    size += n ? (sample / n) * mem[t].size : 0;
  }
  return { lastSync: meta?.lastSync ?? 0, counts, bytes: Math.round(size), complete: !!meta && TYPES.every((t) => meta.types[t].complete) };
}
