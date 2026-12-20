import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Linking,
  PermissionsAndroid,
  Platform,
  View,
} from 'react-native';
import { Camera } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { soundManager } from '../media/soundManager';
import { sanitizeDisplayName } from '../core/textNormalize';
import { livekitVoiceEngine } from './livekitEngine';
import { callSoundManager } from './callSoundManager';
import {
  VoiceCallRecord,
  createVoiceCall,
  fetchLatestActiveIncomingCall,
  fetchLiveKitToken,
  fetchVoiceCallById,
  sendMissedCallNotification,
  subscribeToCallUpdates,
  subscribeToIncomingCalls,
  updateVoiceCallStatus,
} from './voiceCallService';
import {
  CallConnectionState,
  VoiceCallOverlay,
} from '../../components/calls/VoiceCallOverlay';

interface VoiceCallContextValue {
  activeCall: VoiceCallRecord | null;
  callDirection: 'outgoing' | 'incoming' | null;
  connectionState: CallConnectionState;
  topPortalHostId: string | null;
  startInAppCall: (params: { callee: any; listing?: any }) => Promise<void>;
  openIncomingCallById: (callId: string) => Promise<'opened' | 'missed'>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  fallbackToPhoneCall: () => Promise<void>;
  registerPortalHost: (hostId: string) => () => void;
  renderCallOverlay: (zIndex?: number) => React.ReactNode;
}

const VoiceCallContext = createContext<VoiceCallContextValue | null>(null);

let nextPortalHostSeq = 0;

const ensureMicrophonePermission = async (): Promise<boolean> => {
  try {
    if (Platform.OS === 'android') {
      const already = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
      );
      if (already) return true;
      const status = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        {
          title: 'Microphone Permission',
          message: 'NIA needs microphone access so people can hear you on voice calls.',
          buttonPositive: 'Allow',
        }
      );
      return status === PermissionsAndroid.RESULTS.GRANTED;
    }
    if (Platform.OS === 'ios') {
      const res = await Camera.requestMicrophonePermissionsAsync();
      return Boolean(res?.granted);
    }
    return true;
  } catch (err) {
    console.warn('[VoiceCall] Mic permission check warning:', err);
    return false;
  }
};

export const useVoiceCall = (): VoiceCallContextValue => {
  const ctx = useContext(VoiceCallContext);
  if (!ctx) {
    return {
      activeCall: null,
      callDirection: null,
      connectionState: 'ended',
      topPortalHostId: null,
      startInAppCall: async () => {},
      openIncomingCallById: async () => 'missed',
      acceptIncomingCall: async () => {},
      declineIncomingCall: async () => {},
      endActiveCall: async () => {},
      toggleMute: async () => {},
      toggleSpeaker: async () => {},
      fallbackToPhoneCall: async () => {},
      registerPortalHost: () => () => {},
      renderCallOverlay: () => null,
    };
  }
  return ctx;
};

interface VoiceCallProviderProps {
  currentSeller: SellerProfile | null;
  children: React.ReactNode;
}

export const VoiceCallProvider: React.FC<VoiceCallProviderProps> = ({
  currentSeller,
  children,
}) => {
  const [activeCall, setActiveCall] = useState<VoiceCallRecord | null>(null);
  const [callDirection, setCallDirection] = useState<'outgoing' | 'incoming' | null>(null);
  const [connectionState, setConnectionState] = useState<CallConnectionState>('ended');
  const [engineMode, setEngineMode] = useState<'livekit' | 'preview'>('preview');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [showNoAnswerFallback, setShowNoAnswerFallback] = useState(false);
  const [portalHostIds, setPortalHostIds] = useState<string[]>([]);
  const topPortalHostId =
    portalHostIds.length > 0 ? portalHostIds[portalHostIds.length - 1] : null;

  const activeCallRef = useRef<VoiceCallRecord | null>(null);
  activeCallRef.current = activeCall;
  const connectionStateRef = useRef<CallConnectionState>(connectionState);
  connectionStateRef.current = connectionState;
  const durationRef = useRef(0);
  durationRef.current = durationSeconds;
  const handledTerminalRef = useRef<string | null>(null);
  const pendingCancelledRef = useRef(false);
  const connectedCallIdRef = useRef<string | null>(null);

  const cleanupCallState = useCallback(async () => {
    connectedCallIdRef.current = null;
    void callSoundManager.stop();
    await livekitVoiceEngine.disconnect();
    setActiveCall(null);
    setCallDirection(null);
    setConnectionState('ended');
    setIsMuted(false);
    setIsSpeakerOn(false);
    setDurationSeconds(0);
    setShowNoAnswerFallback(false);
  }, []);

  const connectAudioRoom = useCallback(
    async (call: VoiceCallRecord, role: 'outgoing' | 'incoming') => {
      if (!currentSeller?.id) return;
      if (connectedCallIdRef.current === call.id) return;
      connectedCallIdRef.current = call.id;
      setConnectionState((prev) => (role === 'incoming' ? 'connecting' : prev));

      try {
        await callSoundManager.stop();
        const micGranted = await ensureMicrophonePermission();
        if (!micGranted) {
          console.warn('[VoiceCall] Microphone permission denied; audio capture may be muted.');
        }

        const participantName = sanitizeDisplayName(
          currentSeller.full_name,
          'NIA User'
        );
        const tokenResp = await fetchLiveKitToken({
          roomName: call.room_name,
          participantId: String(currentSeller.id),
          participantName,
        });

        const result = await livekitVoiceEngine.connect({
          url: tokenResp.url,
          token: tokenResp.token,
          onRemoteParticipantJoined: () => {
            if (activeCallRef.current?.id === call.id) {
              setConnectionState('connected');
            }
          },
          onDisconnected: () => {
            if (
              activeCallRef.current?.id === call.id &&
              connectionStateRef.current === 'connected'
            ) {
              void cleanupCallState();
            }
          },
        });

        setEngineMode(result.mode);
        if (role === 'incoming') {
          setConnectionState('connected');
        } else if (result.mode === 'preview' && connectionStateRef.current === 'connecting') {
          setConnectionState('connected');
        }
      } catch (err: any) {
        connectedCallIdRef.current = null;
        console.warn('[VoiceCall] Room connect error:', err);
        if (role === 'incoming') {
          setConnectionState('connected');
        }
      }
    },
    [currentSeller?.id, currentSeller?.full_name, cleanupCallState]
  );

  const presentIncomingCall = useCallback((incoming: VoiceCallRecord) => {
    if (activeCallRef.current?.id === incoming.id) return;
    if (activeCallRef.current) {
      // Already on another call: mark missed quietly
      void updateVoiceCallStatus(incoming.id, 'missed', {
        ended_at: new Date().toISOString(),
      });
      void sendMissedCallNotification(incoming);
      return;
    }

    soundManager.setActivePost(null);
    handledTerminalRef.current = null;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setActiveCall(incoming);
    setCallDirection('incoming');
    setConnectionState('ringing');
    setEngineMode('preview');
    setIsMuted(false);
    setIsSpeakerOn(false);
    setDurationSeconds(0);
    setShowNoAnswerFallback(false);
  }, []);

  const openIncomingCallById = useCallback(
    async (callId: string): Promise<'opened' | 'missed'> => {
      const cleanId = String(callId || '').trim();
      if (!cleanId) return 'missed';
      if (activeCallRef.current?.id === cleanId) return 'opened';

      const row = await fetchVoiceCallById(cleanId);
      if (!row || row.status !== 'ringing') return 'missed';
      if (
        currentSeller?.id &&
        String(row.callee_id) !== String(currentSeller.id)
      ) {
        return 'missed';
      }

      const startedMs = new Date(row.started_at).getTime();
      if (Number.isFinite(startedMs) && Date.now() - startedMs > 55000) {
        return 'missed';
      }

      presentIncomingCall(row);
      return 'opened';
    },
    [currentSeller?.id, presentIncomingCall]
  );

  // Sync ringtone & outgoing ringback audio/vibration with active ringing state
  useEffect(() => {
    if (activeCall && connectionState === 'ringing') {
      if (callDirection === 'incoming') {
        void callSoundManager.startIncomingRing();
      } else if (callDirection === 'outgoing') {
        void callSoundManager.startOutgoingRingback();
      }
    } else {
      void callSoundManager.stop();
    }
  }, [activeCall?.id, callDirection, connectionState]);

  useEffect(() => {
    return () => {
      void callSoundManager.stop();
    };
  }, []);

  // Listen for incoming calls for the logged-in seller
  useEffect(() => {
    if (!currentSeller?.id) return;
    const unsub = subscribeToIncomingCalls(String(currentSeller.id), (incoming) => {
      presentIncomingCall(incoming);
    });

    return unsub;
  }, [currentSeller?.id, presentIncomingCall]);

  // App resume check: if seller taps app icon while push banner was ringing, pop up Accept/Decline
  useEffect(() => {
    if (!currentSeller?.id) return;
    let lastState = AppState.currentState;
    const sub = AppState.addEventListener('change', (nextState) => {
      const cameFromBackground =
        lastState === 'background' || lastState === 'inactive';
      lastState = nextState;
      if (
        cameFromBackground &&
        nextState === 'active' &&
        !activeCallRef.current &&
        currentSeller?.id
      ) {
        void fetchLatestActiveIncomingCall(String(currentSeller.id)).then(
          (call) => {
            if (call && !activeCallRef.current) {
              presentIncomingCall(call);
            }
          }
        );
      }
    });
    return () => sub.remove();
  }, [currentSeller?.id, presentIncomingCall]);

  // Subscribe to status updates for the active call
  useEffect(() => {
    if (!activeCall?.id || activeCall.id.startsWith('pending_')) return;
    const callId = activeCall.id;

    const unsub = subscribeToCallUpdates(callId, (updated) => {
      setActiveCall((prev) => (prev && prev.id === callId ? { ...prev, ...updated } : prev));

      if (updated.status === 'accepted' && callDirection === 'outgoing') {
        void callSoundManager.stop();
        if (
          connectionStateRef.current === 'ringing' ||
          connectionStateRef.current === 'connecting'
        ) {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          setConnectionState('connected');
        }
        const mergedCall = activeCallRef.current
          ? { ...activeCallRef.current, ...updated }
          : updated;
        void connectAudioRoom(mergedCall, 'outgoing');
      } else if (
        updated.status === 'declined' ||
        updated.status === 'missed' ||
        updated.status === 'ended'
      ) {
        if (handledTerminalRef.current === callId) return;
        handledTerminalRef.current = callId;
        void cleanupCallState();
      }
    });

    return unsub;
  }, [activeCall?.id, callDirection, cleanupCallState, connectAudioRoom]);

  // Tick call duration while connected
  useEffect(() => {
    if (!activeCall || connectionState !== 'connected') return;
    const interval = setInterval(() => {
      setDurationSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeCall, connectionState]);

  // Show fallback option after 20s and auto-end unanswered outgoing call after 45s
  useEffect(() => {
    if (!activeCall || callDirection !== 'outgoing' || connectionState !== 'ringing') {
      return;
    }

    const fallbackTimer = setTimeout(() => {
      setShowNoAnswerFallback(true);
    }, 20000);

    const timeoutTimer = setTimeout(async () => {
      const current = activeCallRef.current;
      if (!current || connectionStateRef.current !== 'ringing') return;
      handledTerminalRef.current = current.id;
      await updateVoiceCallStatus(current.id, 'missed', {
        ended_at: new Date().toISOString(),
      });
      void sendMissedCallNotification(current);
      await cleanupCallState();
    }, 45000);

    return () => {
      clearTimeout(fallbackTimer);
      clearTimeout(timeoutTimer);
    };
  }, [activeCall, callDirection, connectionState, cleanupCallState]);

  const startInAppCall = useCallback(
    async ({ callee, listing }: { callee: any; listing?: any }) => {
      if (!currentSeller?.id) {
        Alert.alert('Sign In Required', 'Please sign in to place free NIA voice calls.');
        return;
      }

      if (activeCallRef.current) {
        return;
      }

      const calleeId = String(callee?.id || listing?.seller_id || '').trim();
      if (!calleeId || calleeId === String(currentSeller.id)) {
        Alert.alert('Cannot Call', 'This seller cannot be called in-app.');
        return;
      }

      soundManager.setActivePost(null);
      handledTerminalRef.current = null;
      pendingCancelledRef.current = false;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      const listingImage =
        listing?.thumbnail_url ||
        (Array.isArray(listing?.images) && listing.images[0]
          ? listing.images[0]
          : listing?.image_url) ||
        null;
      const rawPrice = listing?.price_tzs ?? listing?.price;
      const parsedPrice =
        typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice > 0
          ? rawPrice
          : parseInt(String(rawPrice ?? '').replace(/[^0-9]/g, ''), 10) || null;

      const optimisticCall: VoiceCallRecord = {
        id: `pending_${Date.now()}`,
        room_name: '',
        caller_id: String(currentSeller.id),
        caller_name: sanitizeDisplayName(currentSeller.full_name, 'NIA Buyer'),
        caller_avatar: currentSeller.avatar_url || null,
        caller_phone: currentSeller.phone || currentSeller.whatsapp_phone || null,
        callee_id: calleeId,
        callee_name: sanitizeDisplayName(callee?.full_name, 'Nia Seller'),
        callee_avatar: callee?.avatar_url || null,
        callee_phone: callee?.phone || callee?.whatsapp_phone || null,
        callee_verified: Boolean(callee?.is_verified),
        listing_id: listing?.id ? String(listing.id) : null,
        listing_title: listing?.title ? String(listing.title) : null,
        listing_price_tzs: parsedPrice,
        listing_image: listingImage,
        status: 'ringing',
        started_at: new Date().toISOString(),
      };

      setActiveCall(optimisticCall);
      setCallDirection('outgoing');
      setConnectionState('ringing');
      setEngineMode('preview');
      setIsMuted(false);
      setIsSpeakerOn(false);
      setDurationSeconds(0);
      setShowNoAnswerFallback(false);

      try {
        const created = await createVoiceCall({
          caller: currentSeller,
          callee,
          listing,
        });

        if (pendingCancelledRef.current) {
          void updateVoiceCallStatus(created.id, 'ended', {
            ended_at: new Date().toISOString(),
          });
          return;
        }

        setActiveCall(created);
      } catch (err: any) {
        await cleanupCallState();
        Alert.alert(
          'Call Unavailable',
          err?.message || 'Could not start in-app call. You can still call using your phone.'
        );
      }
    },
    [currentSeller, connectAudioRoom, cleanupCallState]
  );

  const acceptIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    await callSoundManager.stop();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setConnectionState('connecting');

    await updateVoiceCallStatus(current.id, 'accepted', {
      answered_at: new Date().toISOString(),
    });
    await connectAudioRoom(current, 'incoming');
  }, [connectAudioRoom]);

  const declineIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    void callSoundManager.stop();
    handledTerminalRef.current = current.id;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await updateVoiceCallStatus(current.id, 'declined', {
      ended_at: new Date().toISOString(),
    });
    await cleanupCallState();
  }, [cleanupCallState]);

  const endActiveCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    void callSoundManager.stop();
    handledTerminalRef.current = current.id;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (current.id.startsWith('pending_')) {
      pendingCancelledRef.current = true;
      await cleanupCallState();
      return;
    }

    const wasRingingOutgoing =
      callDirection === 'outgoing' && connectionStateRef.current === 'ringing';
    const nextStatus = wasRingingOutgoing ? 'missed' : 'ended';

    await updateVoiceCallStatus(current.id, nextStatus, {
      ended_at: new Date().toISOString(),
      duration_seconds: durationRef.current,
    });

    if (wasRingingOutgoing) {
      void sendMissedCallNotification(current);
    }

    await cleanupCallState();
  }, [callDirection, cleanupCallState]);

  const toggleMute = useCallback(async () => {
    const next = !isMuted;
    setIsMuted(next);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await livekitVoiceEngine.setMuted(next);
  }, [isMuted]);

  const toggleSpeaker = useCallback(async () => {
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await livekitVoiceEngine.setSpeakerphone(next);
  }, [isSpeakerOn]);

  const fallbackToPhoneCall = useCallback(async () => {
    const current = activeCallRef.current;
    const phone =
      callDirection === 'outgoing' ? current?.callee_phone : current?.caller_phone;
    await endActiveCall();
    if (phone) {
      void Linking.openURL(`tel:${phone}`);
    }
  }, [callDirection, endActiveCall]);

  // Intercept Android back button when a call screen is open
  useEffect(() => {
    if (!activeCall) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (callDirection === 'incoming' && connectionState === 'ringing') {
        void declineIncomingCall();
      } else {
        void endActiveCall();
      }
      return true;
    });
    return () => sub.remove();
  }, [activeCall, callDirection, connectionState, declineIncomingCall, endActiveCall]);

  const registerPortalHost = useCallback((hostId: string) => {
    setPortalHostIds((prev) => [...prev.filter((id) => id !== hostId), hostId]);
    return () => {
      setPortalHostIds((prev) => prev.filter((id) => id !== hostId));
    };
  }, []);

  const renderCallOverlay = useCallback(
    (zIndex = 999) => (
      <VoiceCallOverlay
        call={activeCall}
        direction={callDirection}
        connectionState={connectionState}
        engineMode={engineMode}
        isMuted={isMuted}
        isSpeakerOn={isSpeakerOn}
        durationSeconds={durationSeconds}
        showNoAnswerFallback={showNoAnswerFallback}
        zIndex={zIndex}
        onAccept={() => void acceptIncomingCall()}
        onDecline={() => void declineIncomingCall()}
        onEnd={() => void endActiveCall()}
        onToggleMute={() => void toggleMute()}
        onToggleSpeaker={() => void toggleSpeaker()}
        onFallbackToPhone={() => void fallbackToPhoneCall()}
      />
    ),
    [
      activeCall,
      callDirection,
      connectionState,
      engineMode,
      isMuted,
      isSpeakerOn,
      durationSeconds,
      showNoAnswerFallback,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleSpeaker,
      fallbackToPhoneCall,
    ]
  );

  const value = useMemo<VoiceCallContextValue>(
    () => ({
      activeCall,
      callDirection,
      connectionState,
      topPortalHostId,
      startInAppCall,
      openIncomingCallById,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleSpeaker,
      fallbackToPhoneCall,
      registerPortalHost,
      renderCallOverlay,
    }),
    [
      activeCall,
      callDirection,
      connectionState,
      topPortalHostId,
      startInAppCall,
      openIncomingCallById,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleSpeaker,
      fallbackToPhoneCall,
      registerPortalHost,
      renderCallOverlay,
    ]
  );

  return (
    <VoiceCallContext.Provider value={value}>
      <View style={{ flex: 1 }}>
        {children}
        {topPortalHostId === null && renderCallOverlay(999)}
      </View>
    </VoiceCallContext.Provider>
  );
};

/**
 * Mounts the active/incoming VoiceCallOverlay inside standalone <Modal> screens
 * or top-level in-tree overlays so the calling screen always renders on the
 * topmost active window/layer.
 */
export const VoiceCallModalPortal: React.FC<{ zIndex?: number }> = ({
  zIndex = 500,
}) => {
  const { topPortalHostId, registerPortalHost, renderCallOverlay } = useVoiceCall();
  const hostId = useRef(`vc_portal_${++nextPortalHostSeq}`).current;

  useEffect(() => {
    const unregister = registerPortalHost(hostId);
    return unregister;
  }, [registerPortalHost, hostId]);

  return <>{topPortalHostId === hostId ? renderCallOverlay(zIndex) : null}</>;
};
