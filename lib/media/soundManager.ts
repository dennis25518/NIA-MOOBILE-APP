/**
 * Production-Grade Global Audio Manager for NIA
 * Follows the Instagram Feed Audio Architecture:
 * 1. Viewport Tracking: One active post soundtrack at a time.
 * 2. Master Sound Switch: Global isMuted state across the entire session.
 * 3. Single Universal Player: Strict mutex, zero duplicate or overlapping audio.
 * 4. Seamless Screen Continuity: Survives screen transitions without reloads.
 * 5. Continuous Loop: Pre-trimmed clips loop smoothly without dead silence.
 * 6. Physical Device Integration: Plays in silent mode, safe audio session.
 */

import { Platform } from 'react-native';
import {
  createAudioPlayer,
  setAudioModeAsync,
  AudioPlayer,
  AudioStatus,
} from 'expo-audio';

export interface ActiveTrackInfo {
  id: string;
  url: string;
  startTimeSec?: number;
  title?: string;
  artist?: string;
}

export interface PlaybackState {
  activeTrack: ActiveTrackInfo | null;
  trackId: string | null;
  isPlaying: boolean;
  isMuted: boolean;
  isLoading: boolean;
  positionMillis: number;
  durationMillis: number;
  error?: string | null;
}

type PlaybackListener = (state: PlaybackState) => void;

class SoundManager {
  private currentPlayer: AudioPlayer | null = null;
  private currentWebAudio: any = null;
  private statusSubscription: any = null;
  private isConfigured = false;

  // Master Global Switch (Instagram Model: default sound is unmuted)
  private isMuted: boolean = false;
  private activeTrack: ActiveTrackInfo | null = null;

  // Concurrency & Mutex: Generational Token to abort stale operations
  private operationId: number = 0;

  // Looping debouncer
  private lastLoopTimestamp: number = 0;

  private listeners: Set<PlaybackListener> = new Set();
  private state: PlaybackState = {
    activeTrack: null,
    trackId: null,
    isPlaying: false,
    isMuted: false,
    isLoading: false,
    positionMillis: 0,
    durationMillis: 30000,
    error: null,
  };

  constructor() {
    this.ensurePlaybackAudioSession(false);
  }

  /**
   * Point 6: Physical Device Integration
   * Allows audio playback even when the device physical silent switch is ON,
   * and restores playback routing after camera/microphone recording on iOS.
   */
  public async ensurePlaybackAudioSession(force: boolean = false) {
    if (this.isConfigured && !force) return;
    try {
      if (Platform.OS !== 'web') {
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: false,
          interruptionMode: 'mixWithOthers',
        });
      }
      this.isConfigured = true;
    } catch {
      // Silently proceed if mode configuration fails
    }
  }

  private emitState() {
    const currentState = { ...this.state, isMuted: this.isMuted };
    this.listeners.forEach((listener) => {
      try {
        listener(currentState);
      } catch {
        // Safe against listener exceptions
      }
    });
  }

  public subscribe(listener: PlaybackListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state, isMuted: this.isMuted });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): PlaybackState {
    return { ...this.state, isMuted: this.isMuted };
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  /**
   * Point 3: Single Universal Player - Complete Cleanup
   * Guarantees any previously active player is completely destroyed before starting a new one.
   */
  private async cleanupExistingPlayer() {
    if (this.statusSubscription) {
      try {
        this.statusSubscription.remove?.();
      } catch {}
      this.statusSubscription = null;
    }

    if (this.currentPlayer) {
      try {
        this.currentPlayer.pause();
        this.currentPlayer.remove();
      } catch {}
      this.currentPlayer = null;
    }

    if (this.currentWebAudio) {
      try {
        this.currentWebAudio.pause();
        this.currentWebAudio.currentTime = 0;
        this.currentWebAudio.src = '';
      } catch {}
      this.currentWebAudio = null;
    }
  }

  /**
   * Point 2: Global Audio State (Master Switch)
   * Tapping the speaker icon anywhere in the app toggles the master switch.
   */
  public async toggleMute() {
    this.isMuted = !this.isMuted;
    this.state.isMuted = this.isMuted;

    if (this.isMuted) {
      // Mute requested: silence playback immediately and cancel any in-flight start
      this.operationId++;
      await this.cleanupExistingPlayer();
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.emitState();
    } else {
      // Unmute requested: resume playing the currently active post if it has audio
      if (this.activeTrack?.url) {
        await this.startPlaybackForTrack(this.activeTrack);
      } else {
        this.emitState();
      }
    }
  }

  /**
   * Deterministic Post Speaker Toggle
   * Directly starts or stops audio for a specific post.
   * If this post is currently playing unmuted, it mutes the player.
   * If muted or another track was active, it un-mutes and plays this post immediately.
   */
  public async toggleSpeakerForPost(track: ActiveTrackInfo | null) {
    if (!track || !track.url) {
      return this.toggleMute();
    }

    const isPlayingThisTrack =
      !this.isMuted &&
      this.state.isPlaying &&
      this.activeTrack?.id === track.id;

    if (isPlayingThisTrack) {
      // Mute requested for this post
      this.isMuted = true;
      this.state.isMuted = true;
      await this.cleanupExistingPlayer();
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.emitState();
    } else {
      // Unmute and force this post to play immediately
      this.isMuted = false;
      this.state.isMuted = false;
      this.activeTrack = track;
      this.state.activeTrack = track;
      this.state.trackId = track.id;
      await this.startPlaybackForTrack(track);
    }
  }

  /**
   * Point 1: Viewport Tracking & Screen Continuity
   * Sets the currently active viewed post.
   * If sound is unmuted, it automatically plays the post's music.
   * If sound is muted, it keeps track of the active post without playing.
   * If the post is already active and playing, it does NOT restart or stutter.
   */
  public async setActivePost(track: ActiveTrackInfo | null) {
    // If no post is in view, or active post has no soundtrack: stop sound
    if (!track || !track.url) {
      if (this.activeTrack !== null) {
        this.activeTrack = null;
        this.operationId++;
        await this.cleanupExistingPlayer();
        this.state.activeTrack = null;
        this.state.trackId = null;
        this.state.isPlaying = false;
        this.state.isLoading = false;
        this.emitState();
      }
      return;
    }

    // Point 4: Screen Continuity - If same track is already playing or loading, preserve it!
    if (this.activeTrack?.id === track.id) {
      if (!this.isMuted && !this.state.isPlaying && !this.state.isLoading) {
        await this.startPlaybackForTrack(track);
      }
      return;
    }

    // New post soundtrack entered viewport
    this.activeTrack = track;
    this.state.activeTrack = track;
    this.state.trackId = track.id;

    if (this.isMuted) {
      // Master switch is MUTED: stay completely silent as user scrolls
      await this.cleanupExistingPlayer();
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.emitState();
      return;
    }

    // Master switch is UNMUTED: start playback seamlessly
    await this.startPlaybackForTrack(track);
  }

  /**
   * Explicit Track Play (Used by Post Trimmer preview modal or direct calls)
   */
  public async playTrack(
    url: string,
    trackId: string,
    shouldLoop: boolean = true,
    startPositionMillis: number = 0
  ) {
    this.isMuted = false;
    this.state.isMuted = false;
    const track: ActiveTrackInfo = {
      id: trackId,
      url,
      startTimeSec: startPositionMillis / 1000,
    };
    this.activeTrack = track;
    await this.startPlaybackForTrack(track, shouldLoop);
  }

  /**
   * Core Audio Stream Dispatcher with Mutex Locking
   */
  private async startPlaybackForTrack(track: ActiveTrackInfo, shouldLoop: boolean = true) {
    const currentOp = ++this.operationId;

    await this.cleanupExistingPlayer();

    // If another operation arrived while cleaning up, abort this one
    if (this.operationId !== currentOp) return;

    this.state = {
      ...this.state,
      activeTrack: track,
      trackId: track.id,
      isPlaying: false,
      isLoading: true,
      positionMillis: Math.round((track.startTimeSec || 0) * 1000),
      durationMillis: 30000,
      error: null,
      isMuted: this.isMuted,
    };
    this.emitState();

    const startSec = track.startTimeSec || 0;

    // 1. Native Environment (iOS & Android): expo-audio
    if (Platform.OS !== 'web') {
      try {
        await this.ensurePlaybackAudioSession(true);
        if (this.operationId !== currentOp) return;

        const player = createAudioPlayer(track.url, { updateInterval: 250 });
        player.loop = shouldLoop;
        try {
          player.volume = 1.0;
          player.muted = false;
        } catch {}

        this.statusSubscription = player.addListener(
          'playbackStatusUpdate',
          (status: AudioStatus) => {
            if (this.operationId === currentOp) {
              this.handleStatusUpdate(status, startSec, shouldLoop);
            }
          }
        );

        if (startSec > 0) {
          try {
            await player.seekTo(startSec);
          } catch {}
        }

        if (this.operationId !== currentOp) {
          try {
            player.pause();
            player.remove();
          } catch {}
          return;
        }

        player.play();

        this.currentPlayer = player;
        this.state.isLoading = false;
        this.state.isPlaying = true;
        this.emitState();
        return;
      } catch (nativeErr: any) {
        console.warn('[SoundManager] Native audio start failed:', nativeErr?.message || nativeErr);
      }
    }

    // 2. Web Environment Only: HTML5 Audio
    if (Platform.OS === 'web' && typeof window !== 'undefined' && (window as any).Audio) {
      try {
        const webAudio = new (window as any).Audio(track.url);
        webAudio.loop = shouldLoop;
        if (startSec > 0) {
          webAudio.currentTime = startSec;
        }

        webAudio.ontimeupdate = () => {
          if (this.operationId === currentOp) {
            this.state.positionMillis = Math.round(webAudio.currentTime * 1000);
            this.state.durationMillis = Math.round((webAudio.duration || 30) * 1000);
            this.emitState();
          }
        };

        // Point 5: Seamless Continuous Looping for Web
        webAudio.onended = () => {
          if (this.operationId === currentOp && shouldLoop) {
            try {
              webAudio.currentTime = startSec;
              webAudio.play();
            } catch {}
          }
        };

        await webAudio.play();

        if (this.operationId !== currentOp) {
          try {
            webAudio.pause();
            webAudio.src = '';
          } catch {}
          return;
        }

        this.currentWebAudio = webAudio;
        this.state.isLoading = false;
        this.state.isPlaying = true;
        this.emitState();
        return;
      } catch (webErr) {
        console.warn('[SoundManager] Web audio start failed:', webErr);
      }
    }

    // Fallback if unable to play
    if (this.operationId === currentOp) {
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.emitState();
    }
  }

  /**
   * Point 5: Seamless Looping of Pre-Trimmed Clips
   * When clip finishes, instantly restarts from starting second without dead silence.
   */
  private handleStatusUpdate(status: AudioStatus, startSec: number, shouldLoop: boolean) {
    if (!status) return;

    const positionMillis = Math.round((status.currentTime || 0) * 1000);
    const durationMillis = Math.round((status.duration || 30) * 1000);

    this.state.isLoading = !!status.isBuffering;
    this.state.positionMillis = positionMillis;
    if (durationMillis > 0) {
      this.state.durationMillis = durationMillis;
    }

    // Loop trigger with 1.2s cooldown to prevent multiple overlapping seek calls
    if (shouldLoop && status.didJustFinish) {
      const now = Date.now();
      if (now - this.lastLoopTimestamp > 1200) {
        this.lastLoopTimestamp = now;
        if (this.currentPlayer) {
          try {
            this.currentPlayer.seekTo(startSec);
            this.currentPlayer.play();
            this.state.isPlaying = true;
            this.state.positionMillis = Math.round(startSec * 1000);
            this.emitState();
            return;
          } catch {}
        }
      }
    }

    if (status.didJustFinish && !shouldLoop) {
      this.state.isPlaying = false;
    } else {
      this.state.isPlaying = Boolean(status.playing || status.isBuffering);
    }

    this.emitState();
  }

  public async seekTo(positionMillis: number) {
    this.state.positionMillis = positionMillis;
    this.emitState();

    if (this.currentPlayer) {
      try {
        await this.currentPlayer.seekTo(positionMillis / 1000);
      } catch {}
    }
    if (this.currentWebAudio) {
      try {
        this.currentWebAudio.currentTime = positionMillis / 1000;
      } catch {}
    }
  }

  public async pauseTrack() {
    if (this.currentPlayer) {
      try {
        this.currentPlayer.pause();
      } catch {}
    }
    if (this.currentWebAudio) {
      try {
        this.currentWebAudio.pause();
      } catch {}
    }
    this.state.isPlaying = false;
    this.emitState();
  }

  public async resumeTrack() {
    if (this.isMuted) {
      await this.toggleMute();
      return;
    }
    if (this.currentPlayer) {
      try {
        this.currentPlayer.play();
        this.state.isPlaying = true;
        this.emitState();
        return;
      } catch {}
    }
    if (this.currentWebAudio) {
      try {
        await this.currentWebAudio.play();
        this.state.isPlaying = true;
        this.emitState();
        return;
      } catch {}
    }
  }

  public async stopTrack() {
    this.operationId++;
    await this.cleanupExistingPlayer();
    this.activeTrack = null;
    this.state = {
      activeTrack: null,
      trackId: null,
      isPlaying: false,
      isMuted: this.isMuted,
      isLoading: false,
      positionMillis: 0,
      durationMillis: 30000,
      error: null,
    };
    this.emitState();
  }
}

export const soundManager = new SoundManager();
