import React from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import {
  ensureLiveKitGlobalsRegistered,
  isLiveKitNativeAvailable,
} from '../calls/livekitEngine';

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
    ensureLiveKitGlobalsRegistered(lkNative);
  }

  private async ensureMediaPermissions(needCamera: boolean): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      const micGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
      );
      if (!micGranted) {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
        );
      }
      if (needCamera) {
        const camGranted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.CAMERA
        );
        if (!camGranted) {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
        }
      }
    } catch (err) {
      console.warn('[LiveKitVideo] Media permission check warning:', err);
    }
  }

  private async configureSpeakerAudio(
    lkNative: any,
    _role: 'host' | 'cohost' | 'viewer'
  ) {
    this.audioSession = lkNative?.AudioSession || null;
    if (!this.audioSession) return;

    const audioTypeOptions = lkNative?.AndroidAudioTypePresets?.communication;

    if (this.audioSession.configureAudio) {
      try {
        await this.audioSession.configureAudio({
          android: {
            preferredOutputList: ['speaker', 'bluetooth', 'headset', 'earpiece'],
            ...(audioTypeOptions ? { audioTypeOptions } : {}),
          },
          ios: {
            defaultOutput: 'speaker',
          },
        });
      } catch (err) {
        console.warn('[LiveKitVideo] configureAudio warning:', err);
      }
    }

    if (this.audioSession.startAudioSession) {
      await this.audioSession.startAudioSession();
    }

    if (this.audioSession.setDefaultRemoteAudioTrackVolume) {
      try {
        await this.audioSession.setDefaultRemoteAudioTrackVolume(1.0);
      } catch {}
    }

    if (this.audioSession.selectAudioOutput) {
      try {
        await this.audioSession.selectAudioOutput(
          Platform.OS === 'ios' ? 'force_speaker' : 'speaker'
        );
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
        const videoPubs = participant?.videoTrackPublications?.values?.();
        const fallbackPubs = participant?.trackPublications?.values?.();
        const candidates = [
          ...(videoPubs ? Array.from(videoPubs) : []),
          ...(fallbackPubs ? Array.from(fallbackPubs) : []),
        ] as any[];

        for (const pub of candidates) {
          const isVideoPub =
            pub?.kind === 'video' ||
            pub?.track?.kind === 'video' ||
            Boolean(pub?.videoTrack);
          const track = pub?.videoTrack || pub?.track;
          if (isVideoPub && track) {
            if (identity) {
              tracksByIdentity[identity] = track;
            }
            if (!primaryTrack || (hostSellerId && identity === hostSellerId)) {
              primaryTrack = track;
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
  ): () => void {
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
    if (RoomEvent?.TrackPublished) {
      room.on(RoomEvent.TrackPublished, (pub: any) => {
        if (pub?.kind === 'video') {
          syncTracks();
        }
      });
    }
    if (RoomEvent?.TrackUnmuted) {
      room.on(RoomEvent.TrackUnmuted, (pub: any) => {
        if (pub?.kind === 'video') {
          syncTracks();
        }
      });
    }
    if (RoomEvent?.TrackStreamStateChanged) {
      room.on(RoomEvent.TrackStreamStateChanged, (pub: any) => {
        if (pub?.kind === 'video') {
          syncTracks();
        }
      });
    }
    if (RoomEvent?.ParticipantConnected) {
      room.on(RoomEvent.ParticipantConnected, syncTracks);
    }
    if (RoomEvent?.ParticipantDisconnected) {
      room.on(RoomEvent.ParticipantDisconnected, syncTracks);
    }

    syncTracks();
    return syncTracks;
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
      await this.disconnect();

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.ensureMediaPermissions(true);
      await this.configureSpeakerAudio(lkNative, 'host');

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      const Track = lkClient?.Track;
      if (!Room) {
        await this.disconnect();
        return { mode: 'preview' };
      }

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        publishDefaults: {
          simulcast: false,
        },
      });
      this.room = room;

      const emitLocalVideoTrack = () => {
        try {
          const camPub = room.localParticipant?.getTrackPublication?.(
            Track?.Source?.Camera || 'camera'
          );
          const track = (camPub as any)?.videoTrack || camPub?.track;
          if (track) {
            params.onLocalVideoTrack?.(track);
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

      const syncRemoteTracks = this.attachRemoteTrackListeners(room, RoomEvent, {
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      await room.connect(params.url, params.token);
      syncRemoteTracks();

      if (room.localParticipant?.setMicrophoneEnabled) {
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
        } catch (micErr) {
          console.warn('[LiveKitVideo] Host mic enable warning:', micErr);
        }
      }

      let camPub: any = null;
      if (room.localParticipant?.setCameraEnabled) {
        try {
          camPub = await room.localParticipant.setCameraEnabled(true, {
            facingMode: this.facing === 'back' ? 'environment' : 'user',
          });
        } catch (camErr) {
          console.warn(
            '[LiveKitVideo] Retrying host setCameraEnabled with default constraints:',
            camErr
          );
          camPub = await room.localParticipant.setCameraEnabled(true);
        }
      }
      if (camPub?.videoTrack || camPub?.track) {
        params.onLocalVideoTrack?.(camPub.videoTrack || camPub.track);
      }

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
      await this.disconnect();

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.ensureMediaPermissions(params.cameraEnabled !== false);
      await this.configureSpeakerAudio(lkNative, 'cohost');

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      const Track = lkClient?.Track;
      if (!Room) {
        await this.disconnect();
        return { mode: 'preview' };
      }

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        publishDefaults: {
          simulcast: false,
        },
      });
      this.room = room;

      const emitLocalVideoTrack = () => {
        try {
          const camPub = room.localParticipant?.getTrackPublication?.(
            Track?.Source?.Camera || 'camera'
          );
          const track = (camPub as any)?.videoTrack || camPub?.track || null;
          params.onLocalVideoTrack?.(track);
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

      const syncRemoteTracks = this.attachRemoteTrackListeners(room, RoomEvent, {
        hostSellerId: params.hostSellerId,
        onRemoteVideoTrack: params.onRemoteVideoTrack,
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      await room.connect(params.url, params.token);
      syncRemoteTracks();

      if (room.localParticipant?.setMicrophoneEnabled) {
        try {
          await room.localParticipant.setMicrophoneEnabled(
            params.micEnabled !== false
          );
        } catch (micErr) {
          console.warn('[LiveKitVideo] Co-host mic enable warning:', micErr);
        }
      }

      let camPub: any = null;
      if (room.localParticipant?.setCameraEnabled) {
        const wantCamera = params.cameraEnabled !== false;
        try {
          camPub = await room.localParticipant.setCameraEnabled(wantCamera, {
            facingMode: this.facing === 'back' ? 'environment' : 'user',
          });
        } catch (camErr) {
          if (wantCamera) {
            console.warn(
              '[LiveKitVideo] Retrying co-host setCameraEnabled with default constraints:',
              camErr
            );
            camPub = await room.localParticipant.setCameraEnabled(true);
          }
        }
      }
      if (camPub?.videoTrack || camPub?.track) {
        params.onLocalVideoTrack?.(camPub.videoTrack || camPub.track);
      }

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
      await this.disconnect();

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      this.ensureGlobals(lkNative);
      await this.configureSpeakerAudio(lkNative, 'viewer');

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      if (!Room) {
        await this.disconnect();
        return { mode: 'preview' };
      }

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        publishDefaults: {
          simulcast: false,
        },
      });
      this.room = room;

      if (RoomEvent?.Disconnected && params.onDisconnected) {
        room.on(RoomEvent.Disconnected, (reason: any) => {
          params.onDisconnected?.(reason ? String(reason) : undefined);
        });
      }

      const syncRemoteTracks = this.attachRemoteTrackListeners(room, RoomEvent, {
        hostSellerId: params.hostSellerId,
        onRemoteVideoTrack: params.onRemoteVideoTrack,
        onRemoteVideoTracks: params.onRemoteVideoTracks,
      });

      await room.connect(params.url, params.token);
      syncRemoteTracks();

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
    const activeRoom = this.room;
    this.room = null;
    try {
      if (activeRoom) {
        activeRoom.removeAllListeners?.();
        await activeRoom.disconnect();
      }
    } catch {}

    try {
      if (this.audioSession?.stopAudioSession) {
        await this.audioSession.stopAudioSession();
      }
    } catch {}
    this.audioSession = null;
  }
}

export const liveVideoEngine = new LiveKitVideoEngine();
