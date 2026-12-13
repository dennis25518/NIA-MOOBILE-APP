import { AppState, Platform } from 'react-native';
import { createVideoPlayer, VideoPlayer, VideoSource } from 'expo-video';
import { soundManager } from './soundManager';

const MAX_POOL_SIZE = 5;

export interface VideoOwnerState {
  paused: boolean;
  muted: boolean;
  loop: boolean;
}

export interface PooledVideoEntry {
  uri: string;
  player: VideoPlayer;
  isReady: boolean;
  lastUsedAt: number;
  owners: Map<number, VideoOwnerState>;
  activeSurfaceOwnerId: number | null;
  listeners: Set<() => void>;
  idlePauseTimer: ReturnType<typeof setTimeout> | null;
  statusSub: { remove: () => void } | null;
}

const pool = new Map<string, PooledVideoEntry>();
let nextOwnerSeq = 1;
let appStateSubRegistered = false;

export const allocateVideoOwnerId = (): number => {
  return nextOwnerSeq++;
};

export const buildCachedVideoSource = (uri: string): VideoSource => {
  // iOS expo-video resource-loader caching proxy stalls progressive .mov/.mp4 streams; use native AVURLAsset streaming on iOS
  if (Platform.OS === 'android' && /^https?:\/\//i.test(uri) && !/\.m3u8(\?|$)/i.test(uri)) {
    return { uri, useCaching: true };
  }
  return { uri };
};

const applyActiveBufferOptions = (player: VideoPlayer) => {
  try {
    player.bufferOptions = {
      preferredForwardBufferDuration: 8,
      minBufferForPlayback: 1.5,
      waitsToMinimizeStalling: true,
      prioritizeTimeOverSizeThreshold: true,
    };
  } catch {}
};

const applyIdleBufferOptions = (player: VideoPlayer) => {
  try {
    player.bufferOptions = {
      preferredForwardBufferDuration: 2,
      minBufferForPlayback: 1.0,
      waitsToMinimizeStalling: true,
      prioritizeTimeOverSizeThreshold: true,
    };
  } catch {}
};

const ensureAppStateListener = () => {
  if (appStateSubRegistered) return;
  appStateSubRegistered = true;
  try {
    AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        pool.forEach((entry) => {
          try {
            entry.player.pause();
          } catch {}
        });
      }
    });
  } catch {}
};

const notifyEntryListeners = (entry: PooledVideoEntry) => {
  entry.listeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
};

const evictIfNeeded = (excludeUri?: string) => {
  while (pool.size >= MAX_POOL_SIZE) {
    let oldestIdle: PooledVideoEntry | null = null;
    for (const candidate of pool.values()) {
      if (candidate.owners.size === 0 && candidate.uri !== excludeUri) {
        if (!oldestIdle || candidate.lastUsedAt < oldestIdle.lastUsedAt) {
          oldestIdle = candidate;
        }
      }
    }
    if (!oldestIdle) {
      break;
    }
    if (oldestIdle.idlePauseTimer) {
      clearTimeout(oldestIdle.idlePauseTimer);
      oldestIdle.idlePauseTimer = null;
    }
    try {
      oldestIdle.statusSub?.remove();
    } catch {}
    try {
      oldestIdle.player.pause();
    } catch {}
    try {
      oldestIdle.player.release();
    } catch {}
    pool.delete(oldestIdle.uri);
  }
};

const reconcileEntry = (entry: PooledVideoEntry) => {
  const prevSurfaceOwnerId = entry.activeSurfaceOwnerId;

  if (entry.owners.size > 0 && entry.idlePauseTimer) {
    clearTimeout(entry.idlePauseTimer);
    entry.idlePauseTimer = null;
  }

  let nextSurfaceOwnerId: number | null = null;
  let targetState: VideoOwnerState | null = null;

  // Pick most recently registered active (unpaused) owner
  for (const [ownerId, state] of entry.owners.entries()) {
    if (!state.paused) {
      nextSurfaceOwnerId = ownerId;
      targetState = state;
    }
  }

  if (nextSurfaceOwnerId !== null && targetState) {
    entry.activeSurfaceOwnerId = nextSurfaceOwnerId;
    entry.lastUsedAt = Date.now();
    // Throttle background/idle prewarmed videos so active playback gets full bandwidth
    for (const other of pool.values()) {
      if (other !== entry) {
        applyIdleBufferOptions(other.player);
      }
    }
    applyActiveBufferOptions(entry.player);
    try {
      entry.player.audioMixingMode = 'mixWithOthers';
      entry.player.volume = 1.0;
      entry.player.loop = targetState.loop;
      entry.player.muted = targetState.muted;
      if (!targetState.muted) {
        soundManager.ensurePlaybackAudioSession(true).catch(() => {});
      }
      if (
        !targetState.loop &&
        entry.player.duration > 0 &&
        entry.player.currentTime >= entry.player.duration - 0.3
      ) {
        entry.player.currentTime = 0;
      }
      entry.player.play();
    } catch {}
  } else if (entry.owners.size > 0) {
    // All registered owners are paused; keep the latest owner holding the surface
    applyIdleBufferOptions(entry.player);
    let latestOwnerId: number | null = null;
    let latestState: VideoOwnerState | null = null;
    for (const [ownerId, state] of entry.owners.entries()) {
      latestOwnerId = ownerId;
      latestState = state;
    }
    entry.activeSurfaceOwnerId = latestOwnerId;
    if (latestState) {
      try {
        entry.player.audioMixingMode = 'mixWithOthers';
        entry.player.loop = latestState.loop;
        entry.player.muted = latestState.muted;
      } catch {}
    }
    try {
      entry.player.pause();
    } catch {}
  } else {
    // No live owners: brief 80ms grace window so Hero <-> Fullscreen handoffs never stutter
    applyIdleBufferOptions(entry.player);
    entry.activeSurfaceOwnerId = null;
    if (!entry.idlePauseTimer) {
      entry.idlePauseTimer = setTimeout(() => {
        entry.idlePauseTimer = null;
        if (entry.owners.size === 0) {
          try {
            entry.player.pause();
          } catch {}
        }
      }, 80);
    }
  }

  if (prevSurfaceOwnerId !== entry.activeSurfaceOwnerId) {
    notifyEntryListeners(entry);
  }
};

export const getOrCreatePooledEntry = (uri: string): PooledVideoEntry => {
  ensureAppStateListener();

  const existing = pool.get(uri);
  if (existing) {
    existing.lastUsedAt = Date.now();
    return existing;
  }

  evictIfNeeded(uri);

  const player = createVideoPlayer(buildCachedVideoSource(uri));
  applyIdleBufferOptions(player);
  try {
    player.audioMixingMode = 'mixWithOthers';
    player.volume = 1.0;
    player.muted = true;
    player.loop = false;
  } catch {}

  const entry: PooledVideoEntry = {
    uri,
    player,
    isReady: player.status === 'readyToPlay',
    lastUsedAt: Date.now(),
    owners: new Map(),
    activeSurfaceOwnerId: null,
    listeners: new Set(),
    idlePauseTimer: null,
    statusSub: null,
  };

  try {
    entry.statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        entry.isReady = true;
      }
    });
  } catch {}

  pool.set(uri, entry);
  return entry;
};

export const registerVideoOwner = (
  uri: string,
  ownerId: number,
  state: VideoOwnerState
): PooledVideoEntry => {
  const entry = getOrCreatePooledEntry(uri);
  entry.owners.set(ownerId, state);
  entry.lastUsedAt = Date.now();
  reconcileEntry(entry);
  return entry;
};

export const updateVideoOwner = (
  uri: string,
  ownerId: number,
  state: VideoOwnerState
): void => {
  const entry = pool.get(uri);
  if (!entry || !entry.owners.has(ownerId)) return;
  entry.owners.set(ownerId, state);
  entry.lastUsedAt = Date.now();
  reconcileEntry(entry);
};

export const unregisterVideoOwner = (uri: string, ownerId: number): void => {
  const entry = pool.get(uri);
  if (!entry) return;
  if (entry.owners.delete(ownerId)) {
    entry.lastUsedAt = Date.now();
    reconcileEntry(entry);
  }
};

export const subscribePoolEntry = (
  entry: PooledVideoEntry,
  cb: () => void
): (() => void) => {
  entry.listeners.add(cb);
  return () => {
    entry.listeners.delete(cb);
  };
};

export const getPooledVideoState = (
  uri: string | null | undefined
): { isReady: boolean; durationMs: number | null } => {
  if (!uri) return { isReady: false, durationMs: null };
  const entry = pool.get(uri);
  if (!entry) return { isReady: false, durationMs: null };
  const isReady = Boolean(entry.isReady || entry.player.status === 'readyToPlay');
  const durationMs =
    entry.player.duration && entry.player.duration > 0
      ? Math.round(entry.player.duration * 1000)
      : null;
  return { isReady, durationMs };
};

export const prewarmVideo = (uri: string | null | undefined): void => {
  if (!uri || typeof uri !== 'string' || !/^https?:\/\//i.test(uri)) return;
  if (pool.has(uri)) {
    const existing = pool.get(uri)!;
    existing.lastUsedAt = Date.now();
    return;
  }
  try {
    const entry = getOrCreatePooledEntry(uri);
    entry.player.muted = true;
    entry.player.pause();
  } catch {}
};
