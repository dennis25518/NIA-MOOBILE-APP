import React from 'react';
import { isLiveKitNativeAvailable } from '../calls/livekitEngine';

let globalsRegistered = false;

export const getNativeLiveKitVideoView = (): React.ComponentType<any> | null => {
  if (!isLiveKitNativeAvailable()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lkNative = require('@livekit/react-native');
    return lkNative?.VideoView || null;
  } catch {
    return null;
  }
};

class LiveKitVideoEngine {
  private room: any = null;
  private audioSession: any = null;
  private facing: 'front' | 'back' = 'front';

  private ensureGlobals(lkNative: any) {
    if (!globalsRegistered && typeof lkNative?.registerGlobals === 'function') {
      lkNative.registerGlobals();
      globalsRegistered = true;
    }
  }

  private async configureSpeakerAudio(lkNative: any) {
    this.audioSession = lkNative?.AudioSession || null;
    if (this.audioSession?.startAudioSession) {
      await this.audioSession.startAudioSession();
    }
    if (this.audioSession?.configureAudio) {
      try {
        await this.audioSession.configureAudio({
          android: {
            preferredOutputList: ['speaker'],
          },
          ios: {
            defaultOutput: 'speaker',
          },
        });
      } catch {}
    }
  }

  private collectRemoteVideoTracks(room: any, hostSellerId?: string): {
    primaryTrack: any | null;
    tracksByIdentity: Record<string, any>;
  } {
    const tracksByIdentity: Record<string, any> = {};
    let primaryTrack: any | null = null;
    try {
      if (!room?.remoteParticipants) {
        return { primaryTrack: null, tracksByIdentity };
      }
      for (const participant of room.remoteParticipants.values()) {
        const identity = String(participant?.identity || '');
        const pubs = participant?.videoTrackPublications?.values?.();
        if (!pubs) continue;
        for (const pub of pubs) {
          if (pub?.track) {
            if (identity) {
              tracksByIdentity[identity] = pub.track;
            }
            if (!primaryTrack || (hostSellerId && identity === hostSellerId)) {
              primaryTrack = pub.track;
            }
            break;
          }
        }
      }
    } catch {}
    return { primaryTrack, tracksByIdentity };
  }

  private attachRemoteTrackListeners(
    room: any,
    RoomEvent: any,
    callbacks: {
      hostSellerId?: string;
      onRemoteVideoTrack?: (track: any | null) => void;
      onRemoteVideoTracks?: (tracksByIdentity: Record<string, any>) => void;
    }
  ) {
    const syncTracks = () => {
      const { primaryTrack, tracksByIdentity } = this.collectRemoteVideoTracks(
        room,
        callbacks.hostSellerId
      );
      callbacks.onRemoteVideoTrack?.(primaryTrack);
      callbacks.onRemoteVideoTracks?.(tracksByIdentity);
    };

    if (RoomEvent?.TrackSubscribed) {
      room.on(RoomEvent.TrackSubscribed, (track: any) => {
        if (track?.kind === 'video') {
          syncTracks();
        }
      });
    }
    if (RoomEvent?.TrackUnsubscribed) {
      room.on(RoomEvent.TrackUnsubscribed, (track: any) => {
        if (track?.kind === 'video') {
          syncTracks();
        }
      });
    }
    if (RoomEvent?.ParticipantDisconnected) {
      room.on(RoomEvent.ParticipantDisconnected, syncTracks);
    }

    syncTracks();
  }

  public async connectAsHost(params: {
    url: string;
    token: string;
    facing?: 'front' | 'back';
    onLocalVideoTrack?: (track: any | null) => void;
    onRemoteVideoTracks?: (tracksByIdentity: Record<string, any>) => void;
    onDisconnected?: (reason?: string) => void;
  }): Promise<{ mode: 'livekit' | 'preview' }> {
    this.facing = params.facing || 'front';

    if (!isLiveKitNativeAvailable()) {
      return { mode: 'preview' };
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.configureSpeakerAudio(lkNative);

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      const Track = lkClient?.Track;
      if (!Room) return { mode: 'preview' };

      await this.disconnect();

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });
      this.room = room;

      const emitLocalVideoTrack = () => {
        try {
          const camPub = room.localParticipant?.getTrackPublication?.(
            Track?.Source?.Camera || 'camera'
          );
          if (camPub?.track) {
            params.onLocalVideoTrack?.(camPub.track);
          }
        } catch {}
      };

      if (RoomEvent?.LocalTrackPublished) {
        room.on(RoomEvent.LocalTrackPublished, emitLocalVideoTrack);
      }

      if (RoomEvent?.Disconnected && params.onDisconnected) {
        room.on(RoomEvent.Disconnected, (reason: any) => {
          params.onDisconnected?.(reason ? String(reason) : undefined);
        });
      }

      await room.connect(params.url, params.token);

      if (room.localParticipant?.setMicrophoneEnabled) {
        await room.localParticipant.setMicrophoneEnabled(true);
      }
      if (room.localParticipant?.setCameraEnabled) {
        await room.localParticipant.setCameraEnabled(true, {
          facingMode: this.facing === 'back' ? 'environment' : 'user',
        });
      }

      this.attachRemoteTrackListeners(room, RoomEvent, {
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      emitLocalVideoTrack();
      return { mode: 'livekit' };
    } catch (err) {
      console.warn('[LiveKitVideo] Host fallback to preview:', err);
      await this.disconnect();
      return { mode: 'preview' };
    }
  }

  public async connectAsCoHost(params: {
    url: string;
    token: string;
    hostSellerId?: string;
    micEnabled?: boolean;
    cameraEnabled?: boolean;
    facing?: 'front' | 'back';
    onLocalVideoTrack?: (track: any | null) => void;
    onRemoteVideoTrack?: (track: any | null) => void;
    onRemoteVideoTracks?: (tracksByIdentity: Record<string, any>) => void;
    onDisconnected?: (reason?: string) => void;
  }): Promise<{ mode: 'livekit' | 'preview' }> {
    this.facing = params.facing || 'front';

    if (!isLiveKitNativeAvailable()) {
      return { mode: 'preview' };
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.configureSpeakerAudio(lkNative);

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      const Track = lkClient?.Track;
      if (!Room) return { mode: 'preview' };

      await this.disconnect();

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });
      this.room = room;

      const emitLocalVideoTrack = () => {
        try {
          const camPub = room.localParticipant?.getTrackPublication?.(
            Track?.Source?.Camera || 'camera'
          );
          params.onLocalVideoTrack?.(camPub?.track || null);
        } catch {}
      };

      if (RoomEvent?.LocalTrackPublished) {
        room.on(RoomEvent.LocalTrackPublished, emitLocalVideoTrack);
      }

      if (RoomEvent?.Disconnected && params.onDisconnected) {
        room.on(RoomEvent.Disconnected, (reason: any) => {
          params.onDisconnected?.(reason ? String(reason) : undefined);
        });
      }

      await room.connect(params.url, params.token);

      if (room.localParticipant?.setMicrophoneEnabled) {
        await room.localParticipant.setMicrophoneEnabled(
          params.micEnabled !== false
        );
      }
      if (room.localParticipant?.setCameraEnabled) {
        await room.localParticipant.setCameraEnabled(
          params.cameraEnabled !== false,
          {
            facingMode: this.facing === 'back' ? 'environment' : 'user',
          }
        );
      }

      this.attachRemoteTrackListeners(room, RoomEvent, {
        hostSellerId: params.hostSellerId,
        onRemoteVideoTrack: params.onRemoteVideoTrack,
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      emitLocalVideoTrack();
      return { mode: 'livekit' };
    } catch (err) {
      console.warn('[LiveKitVideo] Co-host fallback to preview:', err);
      await this.disconnect();
      return { mode: 'preview' };
    }
  }

  public async connectAsViewer(params: {
    url: string;
    token: string;
    hostSellerId?: string;
    onRemoteVideoTrack?: (track: any | null) => void;
    onRemoteVideoTracks?: (tracksByIdentity: Record<string, any>) => void;
    onDisconnected?: (reason?: string) => void;
  }): Promise<{ mode: 'livekit' | 'preview' }> {
    if (!isLiveKitNativeAvailable()) {
      return { mode: 'preview' };
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.configureSpeakerAudio(lkNative);

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      if (!Room) return { mode: 'preview' };

      await this.disconnect();

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });
      this.room = room;

      if (RoomEvent?.Disconnected && params.onDisconnected) {
        room.on(RoomEvent.Disconnected, (reason: any) => {
          params.onDisconnected?.(reason ? String(reason) : undefined);
        });
      }

      await room.connect(params.url, params.token);
      this.attachRemoteTrackListeners(room, RoomEvent, {
        hostSellerId: params.hostSellerId,
        onRemoteVideoTrack: params.onRemoteVideoTrack,
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      return { mode: 'livekit' };
    } catch (err) {
      console.warn('[LiveKitVideo] Viewer fallback to preview:', err);
      await this.disconnect();
      return { mode: 'preview' };
    }
  }

  public async setMicMuted(muted: boolean): Promise<void> {
    try {
      if (this.room?.localParticipant?.setMicrophoneEnabled) {
        await this.room.localParticipant.setMicrophoneEnabled(!muted);
      }
    } catch {}
  }

  public async setCameraEnabled(enabled: boolean): Promise<void> {
    try {
      if (this.room?.localParticipant?.setCameraEnabled) {
        await this.room.localParticipant.setCameraEnabled(enabled, {
          facingMode: this.facing === 'back' ? 'environment' : 'user',
        });
      }
    } catch {}
  }

  public async flipCamera(): Promise<'front' | 'back'> {
    this.facing = this.facing === 'front' ? 'back' : 'front';
    if (!isLiveKitNativeAvailable()) {
      return this.facing;
    }
    try {
      if (this.room?.localParticipant) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const lkClient = require('livekit-client');
        const camPub = this.room.localParticipant.getTrackPublication?.(
          lkClient?.Track?.Source?.Camera || 'camera'
        );
        if (camPub?.videoTrack?.restartTrack) {
          await camPub.videoTrack.restartTrack({
            facingMode: this.facing === 'back' ? 'environment' : 'user',
          });
        }
      }
    } catch {}
    return this.facing;
  }

  public async disconnect(): Promise<void> {
    try {
      if (this.room) {
        await this.room.disconnect();
        this.room = null;
      }
    } catch {
      this.room = null;
    }

    try {
      if (this.audioSession?.stopAudioSession) {
        await this.audioSession.stopAudioSession();
      }
    } catch {}
  }
}

export const liveVideoEngine = new LiveKitVideoEngine();
