import { Platform, Vibration } from 'react-native';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// Local bundled mono 22.05kHz PCM WAV assets
// eslint-disable-next-line @typescript-eslint/no-require-imports
const INCOMING_RING_ASSET = require('../../assets/sounds/incoming_ring.wav');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const OUTGOING_RINGBACK_ASSET = require('../../assets/sounds/outgoing_ringback.wav');

type ToneMode = 'idle' | 'incoming' | 'outgoing';

/**
 * Manages looping ringtone + vibration for incoming calls and soft ringback
 * tone for outgoing ringing calls. Uses a generational operation token so rapid
 * Accept / Decline / End taps immediately silence audio with zero bleed into
 * LiveKit voice calls.
 */
class CallSoundManager {
  private player: AudioPlayer | null = null;
  private mode: ToneMode = 'idle';
  private opId = 0;
  private iosVibrateInterval: ReturnType<typeof setInterval> | null = null;

  private clearVibration() {
    if (this.iosVibrateInterval) {
      clearInterval(this.iosVibrateInterval);
      this.iosVibrateInterval = null;
    }
    try {
      Vibration.cancel();
    } catch {}
  }

  private startIncomingVibration() {
    this.clearVibration();
    try {
      if (Platform.OS === 'android') {
        Vibration.vibrate([0, 700, 1100], true);
      } else if (Platform.OS === 'ios') {
        Vibration.vibrate();
        this.iosVibrateInterval = setInterval(() => {
          try {
            Vibration.vibrate();
          } catch {}
        }, 1800);
      }
    } catch {}
  }

  private disposeCurrentPlayer() {
    const active = this.player;
    this.player = null;
    if (!active) return;
    try {
      active.pause();
    } catch {}
    try {
      active.remove();
    } catch {}
  }

  private async playLoopingAsset(
    targetMode: Exclude<ToneMode, 'idle'>,
    assetModule: any,
    volume: number,
    withVibration: boolean
  ) {
    if (this.mode === targetMode && this.player) return;

    const myOp = ++this.opId;
    this.clearVibration();
    this.disposeCurrentPlayer();
    this.mode = targetMode;

    if (withVibration) {
      this.startIncomingVibration();
    }

    try {
      if (Platform.OS !== 'web') {
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: false,
          interruptionMode: 'doNotMix',
        });
      }
    } catch {}

    if (myOp !== this.opId) {
      if (withVibration && this.mode !== 'incoming') {
        this.clearVibration();
      }
      return;
    }

    try {
      const nextPlayer = createAudioPlayer(assetModule);
      if (myOp !== this.opId) {
        try {
          nextPlayer.remove();
        } catch {}
        return;
      }
      nextPlayer.loop = true;
      nextPlayer.volume = volume;
      this.player = nextPlayer;
      nextPlayer.play();
    } catch (err) {
      console.warn('[CallSoundManager] audio start note:', err);
    }
  }

  public async startIncomingRing(): Promise<void> {
    await this.playLoopingAsset('incoming', INCOMING_RING_ASSET, 1.0, true);
  }

  public async startOutgoingRingback(): Promise<void> {
    await this.playLoopingAsset('outgoing', OUTGOING_RINGBACK_ASSET, 0.72, false);
  }

  public async stop(): Promise<void> {
    this.opId++;
    this.mode = 'idle';
    this.clearVibration();
    this.disposeCurrentPlayer();
  }
}

export const callSoundManager = new CallSoundManager();
