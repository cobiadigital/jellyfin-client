import { downloadUrl, imageUrl, type Item } from './jellyfin';
import { isDemo, isIOS, settings } from './session.svelte';
import { showToast } from './toast.svelte';

/**
 * Chromecast sender (Google Cast web SDK, Default Media Receiver). The SDK only exists in
 * Chrome-family browsers, so it is loaded there and nowhere else (iOS browsers can't cast;
 * AirPlay covers that case). While a session is connected the player hands playback to this
 * module and mirrors the Cast device's state back through the handlers below.
 */

export interface CastHandlers {
  /** a session began (or was resumed after a page reload) */
  onStart(resumed: boolean): void;
  /** the session ended; time is the last known remote position */
  onEnd(time: number): void;
  onProgress(time: number, duration: number): void;
  onState(state: 'playing' | 'paused' | 'buffering' | 'idle'): void;
  /** the receiver finished the loaded track */
  onFinished(): void;
}

export const cast = $state({
  /** SDK loaded and at least one Cast device is on the network */
  available: false,
  connected: false,
  device: '',
});

// The SDK has no type package worth adding; keep its surface local and untyped.
/* eslint-disable @typescript-eslint/no-explicit-any */
const g = globalThis as any;

let handlers: CastHandlers | undefined;
let context: any;
let remote: any;
let controller: any;
let lastTime = 0;
let loadedId = '';
let finishedId = '';

const canTryCast = () => !isIOS && /Chrome\//.test(navigator.userAgent) && !isDemo();

export function initCast(h: CastHandlers) {
  handlers = h;
  if (!canTryCast() || !navigator.onLine) return;
  g.__onGCastApiAvailable = (ok: boolean) => ok && setup();
  const s = document.createElement('script');
  s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
  s.async = true;
  document.head.append(s);
}

function setup() {
  const fw = g.cast.framework;
  context = fw.CastContext.getInstance();
  context.setOptions({
    receiverApplicationId: g.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
    autoJoinPolicy: g.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
  });
  remote = new fw.RemotePlayer();
  controller = new fw.RemotePlayerController(remote);

  context.addEventListener(fw.CastContextEventType.CAST_STATE_CHANGED, () => updateAvailable());
  context.addEventListener(fw.CastContextEventType.SESSION_STATE_CHANGED, (e: any) => {
    const S = fw.SessionState;
    if (e.sessionState === S.SESSION_STARTED || e.sessionState === S.SESSION_RESUMED) {
      cast.connected = true;
      cast.device = context.getCurrentSession()?.getCastDevice()?.friendlyName ?? 'Cast device';
      handlers?.onStart(e.sessionState === S.SESSION_RESUMED);
    } else if (e.sessionState === S.SESSION_ENDED && cast.connected) {
      cast.connected = false;
      cast.device = '';
      loadedId = '';
      handlers?.onEnd(lastTime);
    }
  });

  const T = fw.RemotePlayerEventType;
  controller.addEventListener(T.CURRENT_TIME_CHANGED, () => {
    lastTime = remote.currentTime ?? 0;
    handlers?.onProgress(lastTime, remote.duration ?? 0);
  });
  controller.addEventListener(T.DURATION_CHANGED, () => handlers?.onProgress(remote.currentTime ?? 0, remote.duration ?? 0));
  controller.addEventListener(T.PLAYER_STATE_CHANGED, onPlayerState);
  updateAvailable();
}

function updateAvailable() {
  const state = context.getCastState();
  cast.available = state !== g.cast.framework.CastState.NO_DEVICES_AVAILABLE;
}

function onPlayerState() {
  const s: string = remote.playerState ?? 'IDLE';
  if (s === 'PLAYING') return handlers?.onState('playing');
  if (s === 'PAUSED') return handlers?.onState('paused');
  if (s === 'BUFFERING') return handlers?.onState('buffering');
  handlers?.onState('idle');
  // IDLE after a natural end means advance; IDLE from us loading a new track does not.
  const media = context.getCurrentSession()?.getMediaSession();
  const finished = media?.idleReason === g.chrome.cast.media.IdleReason.FINISHED;
  if (finished && loadedId && finishedId !== loadedId) {
    finishedId = loadedId;
    handlers?.onFinished();
  }
}

/** Id of the track the receiver currently has loaded (used to adopt a resumed session). */
export const remoteTrackId = (): string => remote?.mediaInfo?.contentId ?? '';

export const remoteTime = (): number => remote?.currentTime ?? 0;

/** Show the Cast device picker, or stop casting when already connected. */
export async function toggleCast() {
  if (!context) return;
  if (cast.connected) return context.endCurrentSession(true);
  try {
    const err = await context.requestSession();
    if (err && err !== 'cancel') showToast(`Couldn't start casting (${err})`, true);
  } catch (err) {
    showToast(`Couldn't start casting: ${(err as Error).message ?? err}`, true);
  }
}

/** Load a track on the receiver. Uses AAC from the server: a known type the Chromecast always plays. */
export async function castLoad(track: Item, startAt: number, autoplay: boolean) {
  const session = context?.getCurrentSession();
  if (!session) return;
  const chrome = g.chrome.cast;
  const q = settings.streamQuality;
  const info = new chrome.media.MediaInfo(track.Id, 'audio/aac');
  info.contentUrl = downloadUrl(track.Id, 'transcoded', q === 'original' ? 320 : q);
  info.streamType = chrome.media.StreamType.BUFFERED;
  if (track.RunTimeTicks) info.duration = track.RunTimeTicks / 10_000_000;
  const md = new chrome.media.MusicTrackMediaMetadata();
  md.title = track.Name;
  md.artist = track.Artists?.join(', ') ?? track.AlbumArtist ?? '';
  md.albumName = track.Album ?? '';
  const art = imageUrl(track, 512);
  if (art) md.images = [new chrome.Image(art)];
  info.metadata = md;

  const req = new chrome.media.LoadRequest(info);
  req.autoplay = autoplay;
  req.currentTime = startAt;
  loadedId = track.Id;
  finishedId = '';
  lastTime = startAt;
  const err = await session.loadMedia(req);
  if (err) {
    showToast(`Cast couldn't play "${track.Name}" (${err})`, true);
    throw new Error(String(err));
  }
}

export function castSetPaused(paused: boolean) {
  if (controller && remote.isPaused !== paused) controller.playOrPause();
}

export function castSeek(seconds: number) {
  if (!controller) return;
  remote.currentTime = seconds;
  controller.seek();
  lastTime = seconds;
}
