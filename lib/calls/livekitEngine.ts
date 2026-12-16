import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import Constants from 'expo-constants';

let globalsRegistered = false;

export interface LiveKitConnectParams {
  url: string;
  token: string;
  onRemoteParticipantJoined?: () => void;
  onDisconnected?: (reason?: string) => void;
}

/**
 * Safely checks whether LiveKit/WebRTC native modules are compiled into the
 * current runtime. Always returns false in Expo Go and web so calling flows
 * never trigger TurboModule red-box crashes.
 */
export const isLiveKitNativeAvailable = (): boolean => {
  try {
    if (Platform.OS === 'web') return false;
    const appOwnership = (Constants as any)?.appOwnership;
    const execEnv = (Constants as any)?.executionEnvironment;
    if (appOwnership === 'expo' || execEnv === 'storeClient') {
      return false;
    }

    const hasWebRtcNative = Boolean(
      (NativeModules as any)?.WebRTCModule ||
        (TurboModuleRegistry as any)?.get?.('WebRTCModule')
    );
    return hasWebRtcNative;
  } catch {
    return false;
  }
};

class LiveKitVoiceEngine {
  private room: any = null;
  private audioSession: any = null;

  public async connect(
    params: LiveKitConnectParams
  ): Promise<{ mode: 'livekit' | 'preview' }> {
    if (!isLiveKitNativeAvailable()) {
      return { mode: 'preview' };
    }

    try {
      // Lazy-require native WebRTC/LiveKit SDKs only in compiled native builds
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkNative = require('@livekit/react-native');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lkClient = require('livekit-client');

      if (!globalsRegistered && typeof lkNative?.registerGlobals === 'function') {
        lkNative.registerGlobals();
        globalsRegistered = true;
      }

      this.audioSession = lkNative?.AudioSession || null;
      if (this.audioSession?.startAudioSession) {
        await this.audioSession.startAudioSession();
      }

      if (this.audioSession?.configureAudio) {
        try {
          await this.audioSession.configureAudio({
            android: {
              preferredOutputList: ['earpiece', 'speaker'],
            },
            ios: {
              defaultOutput: 'earpiece',
            },
          });
        } catch {}
      }

      const Room = lkClient?.Room;
      const RoomEvent = lkClient?.RoomEvent;
      if (!Room) {
        return { mode: 'preview' };
      }

      await this.disconnect();

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
      });
      this.room = room;

      if (RoomEvent?.ParticipantConnected && params.onRemoteParticipantJoined) {
        room.on(RoomEvent.ParticipantConnected, () => {
          params.onRemoteParticipantJoined?.();
        });
      }

      if (RoomEvent?.Disconnected && params.onDisconnected) {
        room.on(RoomEvent.Disconnected, (reason: any) => {
          params.onDisconnected?.(reason ? String(reason) : undefined);
        });
      }

      await room.connect(params.url, params.token);

      if (room.remoteParticipants && room.remoteParticipants.size > 0) {
        params.onRemoteParticipantJoined?.();
      }

      if (room.localParticipant?.setMicrophoneEnabled) {
        await room.localParticipant.setMicrophoneEnabled(true);
      }

      return { mode: 'livekit' };
    } catch (err) {
      console.warn('[LiveKit] Native audio fallback to preview:', err);
      await this.disconnect();
      return { mode: 'preview' };
    }
  }

  public async setMuted(muted: boolean): Promise<void> {
    try {
      if (this.room?.localParticipant?.setMicrophoneEnabled) {
        await this.room.localParticipant.setMicrophoneEnabled(!muted);
      }
    } catch (err) {
      console.warn('[LiveKit] setMuted warning:', err);
    }
  }

  public async setSpeakerphone(enabled: boolean): Promise<void> {
    try {
      if (this.audioSession?.selectAudioOutput) {
        await this.audioSession.selectAudioOutput(enabled ? 'speaker' : 'earpiece');
        return;
      }
      if (this.audioSession?.configureAudio) {
        await this.audioSession.configureAudio({
          android: {
            preferredOutputList: enabled
              ? ['speaker', 'earpiece']
              : ['earpiece', 'speaker'],
          },
          ios: {
            defaultOutput: enabled ? 'speaker' : 'earpiece',
          },
        });
      }
    } catch (err) {
      console.warn('[LiveKit] setSpeakerphone warning:', err);
    }
  }

  public async disconnect(): Promise<void> {
    const activeRoom = this.room;
    this.room = null;
    try {
      if (activeRoom) {
        activeRoom.removeAllListeners?.();
        await activeRoom.disconnect?.();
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

export const livekitVoiceEngine = new LiveKitVoiceEngine();
