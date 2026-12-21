import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Dimensions,
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {
  CameraType,
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
} from 'expo-camera';
import { SellerProfile } from '../../types/marketplace';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';
import {
  createLiveReactionChannel,
  createLiveStream,
  endLiveStream,
  fetchLiveComments,
  fetchLiveGuests,
  fetchLiveKitStreamToken,
  inviteCoHostToLive,
  LiveCommentRecord,
  LiveGuestRecord,
  LiveStreamRecord,
  MAX_LIVE_COHOSTS,
  notifyFollowersGoingLive,
  subscribeToLiveGuests,
  subscribeToLiveStreamSession,
  updateLiveGuestStatus,
  updatePinnedListing,
} from '../../lib/live/liveStreamService';
import { isLiveKitNativeAvailable } from '../../lib/calls/livekitEngine';
import {
  getNativeLiveKitVideoView,
  liveVideoEngine,
} from '../../lib/live/liveVideoEngine';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { ModalOfflinePill } from '../common/ModalOfflinePill';
import { LiveCoHostRail } from './LiveCoHostRail';
import { HostAuctionDrawer } from './HostAuctionDrawer';
import { LiveAuctionStageCard } from './LiveAuctionStageCard';
import {
  cancelLiveAuction,
  computeRemainingSeconds,
  fetchStreamAuctions,
  finalizeLiveAuction,
  formatLiveTzs,
  LiveAuctionRecord,
  startLiveAuction,
  startLiveBuyNow,
  subscribeToStreamAuctions,
  summarizeLiveSales,
} from '../../lib/live/liveAuctionService';

type QueuedLiveSaleItem =
  | {
      mode: 'auction';
      title: string;
      startingPriceTzs: number;
      minIncrementTzs: number;
      durationSec: number;
      listingId?: string | null;
      imageUrl?: string | null;
      category?: string | null;
    }
  | {
      mode: 'buy_now';
      title: string;
      priceTzs: number;
      quantity: number;
      listingId?: string | null;
      imageUrl?: string | null;
      category?: string | null;
    };

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const NIA_APP_ICON = require('../../assets/icons/icon.png');

export interface LiveEndedSummaryPayload {
  stream: LiveStreamRecord;
  durationSec: number;
  peakViewers: number;
  likesCount: number;
  commentsCount: number;
}

interface FloatingHeart {
  id: string;
  anim: Animated.Value;
  xOffset: number;
}

interface LiveBroadcasterScreenProps {
  visible: boolean;
  currentSeller: SellerProfile | null;
  myListings: any[];
  allSellers?: SellerProfile[];
  onClose: () => void;
  onStreamCreated?: (stream: LiveStreamRecord) => void;
  onStreamEnded?: (streamId: string) => void;
  onShowLiveAnalysis?: (payload: LiveEndedSummaryPayload) => void;
}

type StudioChatRow =
  | { kind: 'system'; id: string; text: string }
  | { kind: 'user'; id: string; data: LiveCommentRecord };

const HOST_WELCOME_MESSAGES: Array<{ id: string; text: string }> = [
  {
    id: 'sys_welcome',
    text: 'Welcome to NIA LIVE! Have fun interacting with your buyers in real time. Remember to create a safe shopping experience by following our Community Guidelines.',
  },
  {
    id: 'sys_notifying',
    text: "We're notifying viewers that you're LIVE!",
  },
];

const formatDurationClock = (secs: number) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
};

const getListingThumb = (listing: any): string | null => {
  if (!listing) return null;
  if (listing.thumbnail_url) return String(listing.thumbnail_url);
  if (Array.isArray(listing.images) && listing.images[0]) {
    return String(listing.images[0]);
  }
  if (listing.image_url) return String(listing.image_url);
  return null;
};

const getListingPrice = (listing: any): string => {
  if (!listing) return '';
  if (listing.price_tzs) {
    return `${Number(listing.price_tzs).toLocaleString('en-US')} TZS`;
  }
  if (listing.price) return String(listing.price);
  return '';
};

export const LiveBroadcasterScreen: React.FC<LiveBroadcasterScreenProps> = ({
  visible,
  currentSeller,
  myListings,
  allSellers = [],
  onClose,
  onStreamCreated,
  onStreamEnded,
  onShowLiveAnalysis,
}) => {
  const insets = useSafeAreaInsets();
  const [camPermission, requestCamPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const [stage, setStage] = useState<'setup' | 'countdown' | 'live'>('setup');
  const [countdownValue, setCountdownValue] = useState<number>(3);
  const [facing, setFacing] = useState<CameraType>('front');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [streamTitle, setStreamTitle] = useState('');
  const [pinnedListing, setPinnedListing] = useState<any | null>(null);
  const [queuedSetupItem, setQueuedSetupItem] = useState<QueuedLiveSaleItem | null>(null);
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [showCoHostSheet, setShowCoHostSheet] = useState(false);
  const [coHostSearch, setCoHostSearch] = useState('');
  const [coHostActionError, setCoHostActionError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);

  const [activeStream, setActiveStream] = useState<LiveStreamRecord | null>(null);
  const [comments, setComments] = useState<LiveCommentRecord[]>([]);
  const [guests, setGuests] = useState<LiveGuestRecord[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveLikesCount, setLiveLikesCount] = useState(0);
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [engineMode, setEngineMode] = useState<'livekit' | 'preview'>('preview');
  const [localVideoTrack, setLocalVideoTrack] = useState<any | null>(null);
  const [remoteVideoTracks, setRemoteVideoTracks] = useState<Record<string, any>>({});
  const [activeAuction, setActiveAuction] = useState<LiveAuctionRecord | null>(null);
  const [sessionAuctions, setSessionAuctions] = useState<LiveAuctionRecord[]>([]);
  const [auctionRemainingSec, setAuctionRemainingSec] = useState<number>(0);
  const [antiSnipeFlash, setAntiSnipeFlash] = useState(false);
  const [isStartingAuction, setIsStartingAuction] = useState(false);
  const finalizedAuctionIdRef = useRef<string | null>(null);
  const antiSnipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevEndsAtRef = useRef<{ id: string; endsAtMs: number; bids: number } | null>(null);

  const activeStreamRef = useRef<LiveStreamRecord | null>(null);
  activeStreamRef.current = activeStream;
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSec;
  const commentsCountRef = useRef(0);
  commentsCountRef.current = comments.filter(
    (c) => c.kind === 'chat' || c.kind === 'order'
  ).length;
  const liveLikesCountRef = useRef(0);
  liveLikesCountRef.current = liveLikesCount;
  const countdownCancelledRef = useRef(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const countdownScaleAnim = useRef(new Animated.Value(1)).current;

  const NativeVideoView = useMemo(() => getNativeLiveKitVideoView(), []);
  const hasNativeLiveKit = useMemo(() => isLiveKitNativeAvailable(), []);

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (!visible) {
      countdownCancelledRef.current = true;
      return;
    }
    countdownCancelledRef.current = false;
    setStage('setup');
    setCountdownValue(3);
    setFacing('front');
    setIsMicMuted(false);
    setStreamTitle('');
    setPinnedListing(null);
    setQueuedSetupItem(null);
    setShowPinPicker(false);
    setShowCoHostSheet(false);
    setCoHostSearch('');
    setCoHostActionError(null);
    setStartError(null);
    setShowEndConfirm(false);
    setActiveStream(null);
    setComments([]);
    setGuests([]);
    setElapsedSec(0);
    setLiveLikesCount(0);
    setFloatingHearts([]);
    setEngineMode('preview');
    setLocalVideoTrack(null);
    setRemoteVideoTracks({});
    setActiveAuction(null);
    setSessionAuctions([]);
    setAuctionRemainingSec(0);
    setAntiSnipeFlash(false);
    setIsStartingAuction(false);
    finalizedAuctionIdRef.current = null;
    prevEndsAtRef.current = null;

    if (!camPermission?.granted) {
      void requestCamPermission();
    }
    if (!micPermission?.granted) {
      void requestMicPermission();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || stage !== 'live' || !activeStream?.id) return;
    let active = true;

    void fetchStreamAuctions(activeStream.id).then((list) => {
      if (!active) return;
      setSessionAuctions(list);
      const currentActive = list.find((a) => a.status === 'active') || null;
      if (currentActive) {
        setActiveAuction(currentActive);
        setAuctionRemainingSec(computeRemainingSeconds(currentActive.ends_at));
      }
    });

    const unsub = subscribeToStreamAuctions(activeStream.id, (record) => {
      if (!active) return;
      setSessionAuctions((prev) => {
        const idx = prev.findIndex((a) => String(a.id) === String(record.id));
        if (idx === -1) return [record, ...prev];
        const copy = [...prev];
        copy[idx] = record;
        return copy;
      });

      if (record.status === 'cancelled') {
        setActiveAuction((prev) =>
          prev && String(prev.id) === String(record.id) ? null : prev
        );
        return;
      }

      if (
        record.mode === 'auction' &&
        record.status === 'active' &&
        record.ends_at
      ) {
        const nextMs = new Date(record.ends_at).getTime();
        const prevMeta = prevEndsAtRef.current;
        if (
          prevMeta &&
          prevMeta.id === String(record.id) &&
          record.bids_count > prevMeta.bids &&
          nextMs > prevMeta.endsAtMs + 400
        ) {
          setAntiSnipeFlash(true);
          if (antiSnipeTimerRef.current) clearTimeout(antiSnipeTimerRef.current);
          antiSnipeTimerRef.current = setTimeout(() => setAntiSnipeFlash(false), 1800);
        }
        prevEndsAtRef.current = {
          id: String(record.id),
          endsAtMs: nextMs,
          bids: record.bids_count,
        };
      }

      setActiveAuction((prev) => {
        if (!prev || String(prev.id) === String(record.id) || record.status === 'active') {
          return record;
        }
        return prev;
      });
    });

    return () => {
      active = false;
      unsub();
      if (antiSnipeTimerRef.current) clearTimeout(antiSnipeTimerRef.current);
    };
  }, [visible, stage, activeStream?.id]);

  useEffect(() => {
    if (!activeAuction || activeAuction.mode !== 'auction' || activeAuction.status !== 'active') {
      setAuctionRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = computeRemainingSeconds(activeAuction.ends_at);
      setAuctionRemainingSec(rem);
      if (
        rem <= 0 &&
        finalizedAuctionIdRef.current !== String(activeAuction.id)
      ) {
        finalizedAuctionIdRef.current = String(activeAuction.id);
        void finalizeLiveAuction({
          auction: activeAuction,
          actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
        });
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [activeAuction, currentSeller?.id]);

  const salesSummary = useMemo(
    () => summarizeLiveSales(sessionAuctions),
    [sessionAuctions]
  );

  useEffect(() => {
    if (!visible || stage !== 'live') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.4,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [visible, stage, pulseAnim]);

  useEffect(() => {
    if (!visible || stage !== 'live') return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [visible, stage]);

  const spawnHostHearts = (count = 1) => {
    const burst = Math.min(3, Math.max(1, count));
    for (let i = 0; i < burst; i++) {
      const id = `${Date.now()}-${Math.random()}`;
      const anim = new Animated.Value(0);
      const xOffset = (Math.random() - 0.5) * 44;
      setFloatingHearts((prev) => [...prev.slice(-11), { id, anim, xOffset }]);
      Animated.timing(anim, {
        toValue: 1,
        duration: 1200 + i * 110,
        useNativeDriver: true,
      }).start(() => {
        setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
      });
    }
  };

  // Live comments, viewer count, realtime likes & co-hosts sync
  useEffect(() => {
    if (!visible || stage !== 'live' || !activeStream?.id) return;
    const sid = activeStream.id;
    let active = true;
    setLiveLikesCount(Number(activeStream.likes_count || 0));

    void fetchLiveComments(sid, 45).then((rows) => {
      if (active) setComments(rows);
    });
    void fetchLiveGuests(sid).then((rows) => {
      if (active) setGuests(rows);
    });

    const unsubSession = subscribeToLiveStreamSession(sid, {
      onStreamUpdate: (updated) => {
        if (!active) return;
        setActiveStream(updated);
        const dbLikes = Number(updated.likes_count || 0);
        setLiveLikesCount((prev) => {
          if (dbLikes > prev) {
            spawnHostHearts(Math.min(3, dbLikes - prev));
          }
          return Math.max(prev, dbLikes);
        });
      },
      onNewComment: (comment) => {
        if (!active) return;
        setComments((prev) => {
          if (prev.some((c) => c.id === comment.id)) return prev;
          return [...prev.slice(-59), comment];
        });
      },
    });

    const reactionChannel = createLiveReactionChannel(sid, (payload) => {
      if (!active) return;
      const count = Math.max(1, Number(payload.count || 1));
      setLiveLikesCount((prev) => prev + count);
      spawnHostHearts(Math.min(3, count));
    });

    const unsubGuests = subscribeToLiveGuests(sid, () => {
      void fetchLiveGuests(sid).then((rows) => {
        if (active) setGuests(rows);
      });
    });

    return () => {
      active = false;
      unsubSession();
      reactionChannel.cleanup();
      unsubGuests();
    };
  }, [visible, stage, activeStream?.id]);

  useEffect(() => {
    if (!visible) {
      void liveVideoEngine.disconnect();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showCoHostSheet) {
        setShowCoHostSheet(false);
        return true;
      }
      if (showPinPicker) {
        setShowPinPicker(false);
        return true;
      }
      if (showEndConfirm) {
        setShowEndConfirm(false);
        return true;
      }
      if (stage === 'countdown') {
        return true;
      }
      if (stage === 'live') {
        setShowEndConfirm(true);
        return true;
      }
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, stage, showCoHostSheet, showPinPicker, showEndConfirm, onClose]);

  const activeCoHosts = useMemo(
    () => guests.filter((g) => g.status === 'active').slice(0, MAX_LIVE_COHOSTS),
    [guests]
  );
  const pendingRequests = useMemo(
    () => guests.filter((g) => g.status === 'requested'),
    [guests]
  );

  const invitableSellers = useMemo(() => {
    const q = coHostSearch.trim().toLowerCase();
    const myId = String(currentSeller?.id || '');
    const busyIds = new Set(
      guests
        .filter(
          (g) =>
            g.status === 'active' ||
            g.status === 'invited' ||
            g.status === 'requested'
        )
        .map((g) => String(g.guest_seller_id))
    );
    return allSellers
      .filter((s) => {
        const sid = String(s?.id || '');
        if (!sid || sid === myId || busyIds.has(sid)) return false;
        if (!q) return true;
        return String(s.full_name || '').toLowerCase().includes(q);
      })
      .slice(0, 20);
  }, [allSellers, guests, coHostSearch, currentSeller?.id]);

  const studioChatRows = useMemo<StudioChatRow[]>(() => {
    const sysRows: StudioChatRow[] = HOST_WELCOME_MESSAGES.map((m) => ({
      kind: 'system',
      id: m.id,
      text: m.text,
    }));
    const userRows: StudioChatRow[] = comments.map((c) => ({
      kind: 'user',
      id: c.id,
      data: c,
    }));
    return [...sysRows, ...userRows];
  }, [comments]);

  const invertedStudioChatRows = useMemo(
    () => [...studioChatRows].reverse(),
    [studioChatRows]
  );

  if (!visible) return null;

  const animateCountdownTick = (val: number) => {
    setCountdownValue(val);
    triggerHaptic(
      val === 1
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light
    );
    countdownScaleAnim.setValue(0.72);
    Animated.spring(countdownScaleAnim, {
      toValue: 1,
      friction: 6,
      tension: 120,
      useNativeDriver: true,
    }).start();
  };

  const handleGoLive = async () => {
    if (stage !== 'setup') return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Keyboard.dismiss();
    setStartError(null);

    if (!camPermission?.granted) {
      const camRes = await requestCamPermission();
      if (!camRes?.granted) {
        setStartError('Camera permission is required to go live.');
        return;
      }
    }
    if (!micPermission?.granted) {
      await requestMicPermission();
    }

    countdownCancelledRef.current = false;
    setStage('countdown');
    animateCountdownTick(3);

    const countdownPromise = (async () => {
      await new Promise((r) => setTimeout(r, 850));
      if (countdownCancelledRef.current) return;
      animateCountdownTick(2);
      await new Promise((r) => setTimeout(r, 850));
      if (countdownCancelledRef.current) return;
      animateCountdownTick(1);
      await new Promise((r) => setTimeout(r, 850));
    })();

    const setupPromise = (async () => {
      if (hasNativeLiveKit) {
        // Give Android Camera2 time to release expo-camera's CameraView before WebRTC opens the camera
        await new Promise((r) => setTimeout(r, 350));
      }

      const created = await createLiveStream({
        hostSeller: currentSeller,
        title: streamTitle,
        pinnedListing,
      });

      if (!created.ok || !created.stream) {
        return { ok: false as const, error: created.error || 'Could not start live stream.' };
      }

      const stream = created.stream;
      const hostId = String(currentSeller?.id || stream.host_seller_id);
      const hostName = sanitizeDisplayName(currentSeller?.full_name, 'Nia Seller');
      const tokenRes = await fetchLiveKitStreamToken({
        roomName: stream.room_name,
        participantId: hostId,
        participantName: hostName,
        role: 'host',
      });

      let mode: 'livekit' | 'preview' = 'preview';
      if (tokenRes.ok && tokenRes.url && tokenRes.token) {
        const res = await liveVideoEngine.connectAsHost({
          url: tokenRes.url,
          token: tokenRes.token,
          facing,
          onLocalVideoTrack: (track) => setLocalVideoTrack(track),
          onRemoteVideoTracks: (tracks) => setRemoteVideoTracks(tracks),
        });
        mode = res.mode;
      }

      return { ok: true as const, stream, mode };
    })();

    try {
      const [, setupRes] = await Promise.all([countdownPromise, setupPromise]);
      if (countdownCancelledRef.current) return;

      if (!setupRes.ok) {
        setStage('setup');
        setStartError(setupRes.error);
        return;
      }

      setActiveStream(setupRes.stream);
      setEngineMode(setupRes.mode);
      onStreamCreated?.(setupRes.stream);
      setStage('live');
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

      if (queuedSetupItem && currentSeller?.id) {
        const queued = queuedSetupItem;
        setQueuedSetupItem(null);
        void (async () => {
          const res =
            queued.mode === 'auction'
              ? await startLiveAuction({
                  streamId: setupRes.stream.id,
                  hostSellerId: String(currentSeller.id),
                  title: queued.title,
                  startingPriceTzs: queued.startingPriceTzs,
                  minIncrementTzs: queued.minIncrementTzs,
                  durationSec: queued.durationSec,
                  listingId: queued.listingId,
                  imageUrl: queued.imageUrl,
                  category: queued.category,
                })
              : await startLiveBuyNow({
                  streamId: setupRes.stream.id,
                  hostSellerId: String(currentSeller.id),
                  title: queued.title,
                  priceTzs: queued.priceTzs,
                  quantity: queued.quantity,
                  listingId: queued.listingId,
                  imageUrl: queued.imageUrl,
                  category: queued.category,
                });
          if (res.ok && res.auction) {
            finalizedAuctionIdRef.current = null;
            prevEndsAtRef.current = res.auction.ends_at
              ? {
                  id: String(res.auction.id),
                  endsAtMs: new Date(res.auction.ends_at).getTime(),
                  bids: 0,
                }
              : null;
            setActiveAuction(res.auction);
            setAuctionRemainingSec(computeRemainingSeconds(res.auction.ends_at));
            setSessionAuctions((prev) => [
              res.auction!,
              ...prev.filter((a) => String(a.id) !== String(res.auction!.id)),
            ]);
          }
        })();
      }

      void notifyFollowersGoingLive({
        hostSeller: currentSeller,
        streamId: setupRes.stream.id,
        title: setupRes.stream.title || undefined,
      });
    } catch (err: any) {
      if (!countdownCancelledRef.current) {
        setStage('setup');
        setStartError(err?.message || 'Could not start live stream.');
      }
    }
  };

  const handleFinishLive = async () => {
    const stream = activeStreamRef.current;
    setShowEndConfirm(false);
    setShowCoHostSheet(false);
    setShowPinPicker(false);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);

    const summary: LiveEndedSummaryPayload | null = stream
      ? {
          stream,
          durationSec: elapsedRef.current,
          peakViewers: Math.max(
            Number(stream.peak_viewers || 0),
            Number(stream.viewer_count || 0)
          ),
          likesCount: Math.max(
            Number(stream.likes_count || 0),
            liveLikesCountRef.current
          ),
          commentsCount: commentsCountRef.current,
        }
      : null;

    await liveVideoEngine.disconnect();
    setLocalVideoTrack(null);
    setRemoteVideoTracks({});

    if (stream?.id) {
      if (activeAuction?.status === 'active') {
        if (activeAuction.mode === 'auction') {
          await finalizeLiveAuction({
            auction: activeAuction,
            actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
          });
        } else {
          await cancelLiveAuction(activeAuction.id);
        }
      }
      await endLiveStream(stream.id);
      onStreamEnded?.(stream.id);
    }

    if (summary && onShowLiveAnalysis) {
      onShowLiveAnalysis(summary);
    } else {
      onClose();
    }
  };

  const handleFlipCamera = async () => {
    triggerHaptic();
    if (engineMode === 'livekit') {
      const next = await liveVideoEngine.flipCamera();
      setFacing(next);
    } else {
      setFacing((prev) => (prev === 'front' ? 'back' : 'front'));
    }
  };

  const handleToggleMic = async () => {
    triggerHaptic();
    const nextMuted = !isMicMuted;
    setIsMicMuted(nextMuted);
    if (engineMode === 'livekit') {
      await liveVideoEngine.setMicMuted(nextMuted);
    }
  };

  const handleSelectPinnedItem = async (item: any | null) => {
    triggerHaptic();
    setPinnedListing(item);
    setShowPinPicker(false);
    if (activeStream?.id) {
      await updatePinnedListing(activeStream.id, item);
    }
  };

  const handleHostStartAuction = async (payload: {
    title: string;
    startingPriceTzs: number;
    minIncrementTzs: number;
    durationSec: number;
    listingId?: string | null;
    imageUrl?: string | null;
    category?: string | null;
  }) => {
    if (!activeStream?.id || !currentSeller?.id) return;
    setIsStartingAuction(true);
    const res = await startLiveAuction({
      streamId: activeStream.id,
      hostSellerId: String(currentSeller.id),
      ...payload,
    });
    setIsStartingAuction(false);
    if (!res.ok || !res.auction) {
      setStartError(res.error || 'Could not start auction.');
      return;
    }
    finalizedAuctionIdRef.current = null;
    prevEndsAtRef.current = res.auction.ends_at
      ? {
          id: String(res.auction.id),
          endsAtMs: new Date(res.auction.ends_at).getTime(),
          bids: 0,
        }
      : null;
    setActiveAuction(res.auction);
    setAuctionRemainingSec(computeRemainingSeconds(res.auction.ends_at));
    setSessionAuctions((prev) => [
      res.auction!,
      ...prev.filter((a) => String(a.id) !== String(res.auction!.id)),
    ]);
    setShowPinPicker(false);
  };

  const handleHostStartBuyNow = async (payload: {
    title: string;
    priceTzs: number;
    quantity: number;
    listingId?: string | null;
    imageUrl?: string | null;
    category?: string | null;
  }) => {
    if (!activeStream?.id || !currentSeller?.id) return;
    setIsStartingAuction(true);
    const res = await startLiveBuyNow({
      streamId: activeStream.id,
      hostSellerId: String(currentSeller.id),
      ...payload,
    });
    setIsStartingAuction(false);
    if (!res.ok || !res.auction) {
      setStartError(res.error || 'Could not pin Buy It Now item.');
      return;
    }
    setActiveAuction(res.auction);
    setSessionAuctions((prev) => [
      res.auction!,
      ...prev.filter((a) => String(a.id) !== String(res.auction!.id)),
    ]);
    setShowPinPicker(false);
  };

  const handleHostEndAuctionNow = async () => {
    if (!activeAuction || activeAuction.status !== 'active') return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    finalizedAuctionIdRef.current = String(activeAuction.id);
    await finalizeLiveAuction({
      auction: activeAuction,
      actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
    });
  };

  const handleHostCancelAuction = async () => {
    if (!activeAuction) return;
    triggerHaptic();
    const idToCancel = activeAuction.id;
    setActiveAuction(null);
    await cancelLiveAuction(idToCancel);
  };

  const handleAcceptRequest = async (guest: LiveGuestRecord) => {
    if (!activeStream?.id) return;
    triggerHaptic();
    setCoHostActionError(null);
    const res = await updateLiveGuestStatus(
      activeStream.id,
      guest.guest_seller_id,
      'active'
    );
    if (!res.ok) {
      setCoHostActionError(res.error || 'Could not add co-host.');
    } else {
      const fresh = await fetchLiveGuests(activeStream.id);
      setGuests(fresh);
    }
  };

  const handleDeclineOrRemoveGuest = async (
    guest: LiveGuestRecord,
    nextStatus: 'declined' | 'removed'
  ) => {
    if (!activeStream?.id) return;
    triggerHaptic();
    setCoHostActionError(null);
    await updateLiveGuestStatus(activeStream.id, guest.guest_seller_id, nextStatus);
    const fresh = await fetchLiveGuests(activeStream.id);
    setGuests(fresh);
  };

  const handleInviteSeller = async (target: SellerProfile) => {
    if (!activeStream?.id) return;
    triggerHaptic();
    setCoHostActionError(null);
    const res = await inviteCoHostToLive({
      streamId: activeStream.id,
      targetSeller: target,
    });
    if (!res.ok) {
      setCoHostActionError(res.error || 'Could not invite co-host.');
    } else {
      const fresh = await fetchLiveGuests(activeStream.id);
      setGuests(fresh);
    }
  };

  const showNativeVideo = Boolean(
    stage !== 'setup' && localVideoTrack && NativeVideoView
  );
  const showExpoCameraPreview = Boolean(
    camPermission?.granted &&
      (stage === 'setup' ||
        !hasNativeLiveKit ||
        (stage === 'live' && engineMode === 'preview'))
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* CAMERA / LIVE VIDEO LAYER */}
      {showNativeVideo && NativeVideoView ? (
        <NativeVideoView
          style={styles.cameraLayer}
          videoTrack={localVideoTrack}
          mirror={facing === 'front'}
          objectFit="cover"
          zOrder={0}
        />
      ) : showExpoCameraPreview ? (
        <CameraView style={styles.cameraLayer} facing={facing} />
      ) : camPermission?.granted ? (
        <View style={styles.darkBackdrop} />
      ) : (
        <View style={styles.darkBackdrop}>
          <TouchableOpacity
            style={styles.permissionBtn}
            onPress={() => void requestCamPermission()}
            activeOpacity={0.85}
          >
            <Ionicons name="videocam" size={20} color="#0F172A" />
            <Text style={styles.permissionBtnText}>Enable Camera</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* STAGE 1: PRE-LIVE SETUP */}
      {stage === 'setup' && (
        <KeyboardAvoidingView behavior="padding" style={styles.overlayLayer}>
          <LinearGradient
            colors={['rgba(0,0,0,0.6)', 'transparent', 'rgba(0,0,0,0.8)']}
            style={styles.gradientFill}
            pointerEvents="box-none"
          >
            <View
              style={[
                styles.topBar,
                { paddingTop: Math.max(insets.top, 16) + 4 },
              ]}
            >
              <TouchableOpacity
                style={styles.circleGlassBtn}
                onPress={() => {
                  triggerHaptic();
                  onClose();
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>

              <View style={styles.setupTagPill}>
                <Ionicons name="flash" size={14} color="#FFFFFF" />
                <Text style={styles.setupTagText}>Live Shopping</Text>
              </View>

              <TouchableOpacity
                style={styles.circleGlassBtn}
                onPress={() => void handleFlipCamera()}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="camera-reverse-outline" size={21} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.setupBottom,
                { paddingBottom: Math.max(insets.bottom, 20) + 8 },
              ]}
            >
              <TextInput
                style={styles.titleInput}
                value={streamTitle}
                onChangeText={setStreamTitle}
                placeholder="Add a title for your live..."
                placeholderTextColor="rgba(255,255,255,0.65)"
                maxLength={80}
                returnKeyType="done"
              />

              <TouchableOpacity
                style={styles.pinSetupCard}
                onPress={() => {
                  triggerHaptic();
                  setShowPinPicker(true);
                }}
                activeOpacity={0.82}
              >
                {queuedSetupItem?.imageUrl ? (
                  <Image
                    source={{ uri: queuedSetupItem.imageUrl }}
                    style={styles.pinSetupThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.pinSetupIconBoxGold}>
                    <Ionicons
                      name={queuedSetupItem?.mode === 'buy_now' ? 'bag-handle' : 'flash'}
                      size={20}
                      color="#FFFFFF"
                    />
                  </View>
                )}

                <View style={{ flex: 1 }}>
                  <Text style={styles.pinSetupTitle} numberOfLines={1}>
                    {queuedSetupItem ? queuedSetupItem.title : 'Add first auction or deal'}
                  </Text>
                  {queuedSetupItem && (
                    <Text style={styles.pinSetupPrice} numberOfLines={1}>
                      {queuedSetupItem.mode === 'auction'
                        ? `Auction · ${formatLiveTzs(queuedSetupItem.startingPriceTzs)} · ${queuedSetupItem.durationSec}s`
                        : `Buy Now · ${formatLiveTzs(queuedSetupItem.priceTzs)} · ${queuedSetupItem.quantity} left`}
                    </Text>
                  )}
                </View>

                {queuedSetupItem ? (
                  <TouchableOpacity
                    onPress={(e) => {
                      e.stopPropagation();
                      triggerHaptic();
                      setQueuedSetupItem(null);
                      setPinnedListing(null);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name="close-circle"
                      size={20}
                      color="rgba(255,255,255,0.8)"
                    />
                  </TouchableOpacity>
                ) : (
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color="rgba(255,255,255,0.75)"
                  />
                )}
              </TouchableOpacity>

              {Boolean(startError) && (
                <Text style={styles.errorText}>{startError}</Text>
              )}

              <TouchableOpacity
                style={styles.goLiveBtn}
                onPress={() => void handleGoLive()}
                activeOpacity={0.86}
              >
                <Ionicons name="radio" size={18} color="#FFFFFF" />
                <Text style={styles.goLiveBtnText}>Go Live</Text>
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </KeyboardAvoidingView>
      )}

      {/* STAGE 1.5: 3 -> 2 -> 1 COUNTDOWN OVERLAY */}
      {stage === 'countdown' && (
        <View style={styles.countdownOverlay} pointerEvents="auto">
          <Animated.View
            style={[
              styles.countdownCircle,
              { transform: [{ scale: countdownScaleAnim }] },
            ]}
          >
            <Text style={styles.countdownDigit}>{countdownValue}</Text>
          </Animated.View>
        </View>
      )}

      {/* STAGE 2: LIVE BROADCAST STUDIO */}
      {stage === 'live' && (
        <View style={styles.overlayLayer} pointerEvents="box-none">
          <LinearGradient
            colors={['rgba(0,0,0,0.52)', 'transparent', 'rgba(0,0,0,0.8)']}
            style={styles.gradientFill}
            pointerEvents="box-none"
          >
            {/* Top Host Profile & Status Header */}
            <View
              style={[
                styles.liveTopHeader,
                { paddingTop: Math.max(insets.top, 14) + 4 },
              ]}
            >
              <View style={styles.liveTopRow}>
                <View style={styles.hostIdentityPill}>
                  {currentSeller?.avatar_url ? (
                    <Image
                      source={{ uri: currentSeller.avatar_url }}
                      style={styles.hostHeaderAvatar}
                      contentFit="cover"
                    />
                  ) : (
                    <DefaultUserAvatar size={32} />
                  )}
                  <Text style={styles.hostHeaderName} numberOfLines={1}>
                    {sanitizeDisplayName(currentSeller?.full_name, 'Nia Seller')}
                  </Text>
                  {Boolean(currentSeller?.is_verified) && (
                    <Image
                      source={require('../../assets/black-badge.png')}
                      style={styles.hostHeaderVerifiedBadge}
                      contentFit="contain"
                      tintColor="#FFFFFF"
                    />
                  )}
                </View>

                <TouchableOpacity
                  style={styles.endLiveBtn}
                  onPress={() => {
                    triggerHaptic();
                    setShowEndConfirm(true);
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={styles.endLiveBtnText}>End</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.liveStatsSubRow}>
                <View style={styles.liveBadge}>
                  <Animated.View
                    style={[styles.liveBadgeDot, { opacity: pulseAnim }]}
                  />
                  <Text style={styles.liveBadgeText}>LIVE</Text>
                </View>

                <View style={styles.statPill}>
                  <Ionicons name="eye" size={13} color="#FFFFFF" />
                  <Text style={styles.statPillText}>
                    {Number(activeStream?.viewer_count || 0)}
                  </Text>
                </View>

                <View style={styles.statPill}>
                  <Ionicons name="heart" size={13} color="#F87171" />
                  <Text style={styles.statPillText}>{liveLikesCount}</Text>
                </View>

                <View style={styles.statPill}>
                  <Text style={styles.statPillText}>
                    {formatDurationClock(elapsedSec)}
                  </Text>
                </View>

                {salesSummary.soldCount > 0 && (
                  <View style={styles.soldStatPill}>
                    <Ionicons name="bag-check" size={12} color="#111827" />
                    <Text style={styles.soldStatPillText}>
                      {salesSummary.soldCount} sold
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <ModalOfflinePill label="Weak connection · Stream may pause" />

            {/* Accepted Co-Hosts Only — Stacked Bottom-Right Upward */}
            {activeCoHosts.length > 0 && (
              <View
                style={[
                  styles.rightRailHost,
                  {
                    bottom:
                      Math.max(insets.bottom, 14) + (pinnedListing ? 160 : 94),
                  },
                ]}
                pointerEvents="box-none"
              >
                <LiveCoHostRail
                  isHost={true}
                  showTopAction={false}
                  stackBottomUp={true}
                  activeGuests={activeCoHosts}
                  pendingRequestCount={pendingRequests.length}
                  remoteVideoTracks={remoteVideoTracks}
                  currentUserId={
                    currentSeller?.id ? String(currentSeller.id) : undefined
                  }
                  onPressTopAction={() => {
                    triggerHaptic();
                    setShowCoHostSheet(true);
                  }}
                  onPressGuestTile={() => {
                    triggerHaptic();
                    setShowCoHostSheet(true);
                  }}
                />
              </View>
            )}

            {/* Realtime Floating Hearts From Viewers */}
            <View
              style={[
                styles.hostHeartsLayer,
                { bottom: Math.max(insets.bottom, 14) + 84 },
              ]}
              pointerEvents="none"
            >
              {floatingHearts.map((heart) => (
                <Animated.View
                  key={heart.id}
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    right: 14,
                    opacity: heart.anim.interpolate({
                      inputRange: [0, 0.72, 1],
                      outputRange: [1, 0.9, 0],
                    }),
                    transform: [
                      {
                        translateY: heart.anim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -210],
                        }),
                      },
                      { translateX: heart.xOffset },
                      {
                        scale: heart.anim.interpolate({
                          inputRange: [0, 0.25, 1],
                          outputRange: [0.65, 1.2, 0.92],
                        }),
                      },
                    ],
                  }}
                >
                  <Ionicons name="heart" size={26} color="#F43F5E" />
                </Animated.View>
              ))}
            </View>

            {/* Bottom ~70% Tall Inverted Real-Time Feed, Pinned Product & Distributed 4-Icon Toolbar */}
            <View
              style={[
                styles.liveBottomContainer,
                { paddingBottom: Math.max(insets.bottom, 14) + 6 },
              ]}
              pointerEvents="box-none"
            >
              <View style={styles.commentsBox}>
                <FlatList
                  inverted
                  data={invertedStudioChatRows}
                  keyExtractor={(item) => item.id}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item, index }) => {
                    const fadeOpacity =
                      index <= 5
                        ? 1
                        : index === 6
                          ? 0.85
                          : index === 7
                            ? 0.62
                            : index === 8
                              ? 0.42
                              : 0.24;

                    if (item.kind === 'system') {
                      return (
                        <View style={[styles.systemRow, { opacity: fadeOpacity }]}>
                          <Image
                            source={NIA_APP_ICON}
                            style={styles.systemIcon}
                            contentFit="cover"
                          />
                          <Text style={styles.systemText}>{item.text}</Text>
                        </View>
                      );
                    }
                    const comment = item.data;
                    return (
                      <View style={[styles.commentRow, { opacity: fadeOpacity }]}>
                        {comment.kind === 'join' ? (
                          <Text style={styles.joinCommentText}>
                            <Text style={styles.commentAuthor}>
                              {comment.sender_name}
                            </Text>{' '}
                            joined
                          </Text>
                        ) : comment.kind === 'like' ? (
                          <View style={styles.likeCommentRow}>
                            <Ionicons name="heart" size={12} color="#F43F5E" />
                            <Text style={styles.joinCommentText}>
                              <Text style={styles.commentAuthor}>
                                {comment.sender_name}
                              </Text>{' '}
                              liked the LIVE
                            </Text>
                          </View>
                        ) : comment.kind === 'bid' ? (
                          <View style={styles.bidCommentPill}>
                            <Ionicons name="flash" size={12} color="#FFFFFF" />
                            <Text style={styles.bidCommentText}>
                              <Text style={styles.bidCommentAuthor}>
                                {comment.sender_name}{' '}
                              </Text>
                              {comment.message}
                            </Text>
                          </View>
                        ) : comment.kind === 'order' ? (
                          <View style={styles.orderCommentPill}>
                            <Ionicons name="trophy" size={12} color="#10B981" />
                            <Text style={styles.orderCommentText}>
                              <Text style={styles.orderCommentAuthor}>
                                {comment.sender_name}{' '}
                              </Text>
                              {comment.message}
                            </Text>
                          </View>
                        ) : (
                          <Text style={styles.commentText}>
                            <Text style={styles.commentAuthor}>
                              {comment.sender_name}{' '}
                            </Text>
                            {comment.message}
                          </Text>
                        )}
                      </View>
                    );
                  }}
                />
              </View>

              {activeAuction ? (
                <LiveAuctionStageCard
                  auction={activeAuction}
                  isHost={true}
                  currentUserId={currentSeller?.id ? String(currentSeller.id) : null}
                  remainingSec={auctionRemainingSec}
                  antiSnipeFlash={antiSnipeFlash}
                  onHostEndAuction={() => void handleHostEndAuctionNow()}
                  onHostCancel={() => void handleHostCancelAuction()}
                  onHostNextItem={() => {
                    triggerHaptic();
                    setShowPinPicker(true);
                  }}
                />
              ) : pinnedListing ? (
                <View style={styles.pinnedCard}>
                  {getListingThumb(pinnedListing) ? (
                    <Image
                      source={{ uri: getListingThumb(pinnedListing)! }}
                      style={styles.pinnedThumb}
                      contentFit="cover"
                    />
                  ) : (
                    <View style={styles.pinnedThumbPlaceholder}>
                      <Ionicons name="bag-handle" size={18} color="#0F172A" />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pinnedTitle} numberOfLines={1}>
                      {pinnedListing.title}
                    </Text>
                    <Text style={styles.pinnedPrice}>
                      {getListingPrice(pinnedListing)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.pinnedActionChip}
                    onPress={() => {
                      triggerHaptic();
                      setShowPinPicker(true);
                    }}
                  >
                    <Text style={styles.pinnedActionText}>Sell</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void handleSelectPinnedItem(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.emptySellStageBar}
                  onPress={() => {
                    triggerHaptic();
                    setShowPinPicker(true);
                  }}
                  activeOpacity={0.86}
                >
                  <View style={styles.emptySellStageLeft}>
                    <View style={styles.emptySellIconCircle}>
                      <Ionicons name="flash" size={17} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.emptySellTitle} numberOfLines={1}>
                        Ready to sell?
                      </Text>
                      <Text style={styles.emptySellSub} numberOfLines={1}>
                        Auction or Buy It Now
                      </Text>
                    </View>
                  </View>
                  <View style={styles.emptySellCtaPill}>
                    <Text style={styles.emptySellCtaText}>Sell Item</Text>
                  </View>
                </TouchableOpacity>
              )}

              {/* Distributed 4-Icon Host Action Bar (No Text Input) */}
              <View style={styles.hostControlsBar}>
                <TouchableOpacity
                  style={styles.hostToolCol}
                  onPress={() => {
                    triggerHaptic();
                    setShowCoHostSheet(true);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.toolIconBtn}>
                    <Ionicons name="people" size={20} color="#FFFFFF" />
                    {pendingRequests.length > 0 ? (
                      <View style={styles.toolCountBadge}>
                        <Text style={styles.toolCountBadgeText}>
                          {pendingRequests.length}
                        </Text>
                      </View>
                    ) : activeCoHosts.length > 0 ? (
                      <View
                        style={[
                          styles.toolCountBadge,
                          { backgroundColor: '#10B981' },
                        ]}
                      >
                        <Text style={styles.toolCountBadgeText}>
                          {activeCoHosts.length}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.toolIconLabel}>Co-Host</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.hostToolCol}
                  onPress={() => void handleToggleMic()}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.toolIconBtn,
                      isMicMuted && styles.toolIconBtnMuted,
                    ]}
                  >
                    <Ionicons
                      name={isMicMuted ? 'mic-off' : 'mic'}
                      size={20}
                      color="#FFFFFF"
                    />
                  </View>
                  <Text style={styles.toolIconLabel}>
                    {isMicMuted ? 'Muted' : 'Mic'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.hostToolCol}
                  onPress={() => void handleFlipCamera()}
                  activeOpacity={0.8}
                >
                  <View style={styles.toolIconBtn}>
                    <Ionicons
                      name="camera-reverse-outline"
                      size={21}
                      color="#FFFFFF"
                    />
                  </View>
                  <Text style={styles.toolIconLabel}>Flip</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.hostToolCol}
                  onPress={() => {
                    triggerHaptic();
                    setShowPinPicker(true);
                  }}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.toolIconBtn,
                      Boolean(activeAuction) && styles.toolIconBtnSelling,
                    ]}
                  >
                    <Ionicons
                      name={activeAuction?.mode === 'auction' ? 'flash' : 'bag-handle'}
                      size={20}
                      color="#FFFFFF"
                    />
                  </View>
                  <Text style={styles.toolIconLabel}>Sell</Text>
                </TouchableOpacity>
              </View>
            </View>
          </LinearGradient>
        </View>
      )}

      {/* CO-HOST MANAGER SHEET (MAX 5 CO-HOSTS) */}
      {showCoHostSheet && (
        <View style={styles.pickerOverlay}>
          <TouchableWithoutFeedback onPress={() => setShowCoHostSheet(false)}>
            <View style={styles.pickerBackdrop} />
          </TouchableWithoutFeedback>
          <View
            style={[
              styles.pickerSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.pickerHandle} />
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>
                Co-Hosts ({activeCoHosts.length}/{MAX_LIVE_COHOSTS})
              </Text>
              <TouchableOpacity onPress={() => setShowCoHostSheet(false)}>
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {Boolean(coHostActionError) && (
              <Text style={styles.coHostErrText}>{coHostActionError}</Text>
            )}

            <ScrollView
              style={{ maxHeight: 380 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {activeCoHosts.length > 0 && (
                <View style={styles.sheetSection}>
                  <Text style={styles.sheetSectionTitle}>Active Co-Hosts</Text>
                  {activeCoHosts.map((guest) => (
                    <View key={guest.id} style={styles.guestSheetRow}>
                      {guest.guest_avatar ? (
                        <Image
                          source={{ uri: guest.guest_avatar }}
                          style={styles.guestSheetAvatar}
                          contentFit="cover"
                        />
                      ) : (
                        <DefaultUserAvatar size={40} />
                      )}
                      <View style={styles.guestSheetMeta}>
                        <Text style={styles.guestSheetName} numberOfLines={1}>
                          {guest.guest_name}
                        </Text>
                        <Text style={styles.guestSheetSub}>
                          {guest.mic_enabled ? 'Mic on' : 'Muted'} ·{' '}
                          {guest.camera_enabled ? 'Camera on' : 'Camera off'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.removeGuestBtn}
                        onPress={() =>
                          void handleDeclineOrRemoveGuest(guest, 'removed')
                        }
                      >
                        <Text style={styles.removeGuestText}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              {pendingRequests.length > 0 && (
                <View style={styles.sheetSection}>
                  <Text style={styles.sheetSectionTitle}>Join Requests</Text>
                  {pendingRequests.map((guest) => (
                    <View key={guest.id} style={styles.guestSheetRow}>
                      {guest.guest_avatar ? (
                        <Image
                          source={{ uri: guest.guest_avatar }}
                          style={styles.guestSheetAvatar}
                          contentFit="cover"
                        />
                      ) : (
                        <DefaultUserAvatar size={40} />
                      )}
                      <View style={styles.guestSheetMeta}>
                        <Text style={styles.guestSheetName} numberOfLines={1}>
                          {guest.guest_name}
                        </Text>
                        <Text style={styles.guestSheetSub}>Wants to co-host</Text>
                      </View>
                      <View style={styles.requestBtnsRow}>
                        <TouchableOpacity
                          style={[
                            styles.acceptReqBtn,
                            activeCoHosts.length >= MAX_LIVE_COHOSTS && {
                              opacity: 0.4,
                            },
                          ]}
                          disabled={activeCoHosts.length >= MAX_LIVE_COHOSTS}
                          onPress={() => void handleAcceptRequest(guest)}
                        >
                          <Text style={styles.acceptReqText}>Accept</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.declineReqBtn}
                          onPress={() =>
                            void handleDeclineOrRemoveGuest(guest, 'declined')
                          }
                        >
                          <Text style={styles.declineReqText}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.sheetSection}>
                <Text style={styles.sheetSectionTitle}>Invite to Co-Host</Text>
                <View style={styles.inviteSearchBox}>
                  <Ionicons name="search" size={16} color="#94A3B8" />
                  <TextInput
                    style={styles.inviteSearchInput}
                    value={coHostSearch}
                    onChangeText={setCoHostSearch}
                    placeholder="Search people to invite..."
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                {invitableSellers.map((seller) => (
                  <View key={String(seller.id)} style={styles.guestSheetRow}>
                    {seller.avatar_url ? (
                      <Image
                        source={{ uri: seller.avatar_url }}
                        style={styles.guestSheetAvatar}
                        contentFit="cover"
                      />
                    ) : (
                      <DefaultUserAvatar size={40} />
                    )}
                    <View style={styles.guestSheetMeta}>
                      <Text style={styles.guestSheetName} numberOfLines={1}>
                        {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.inviteBtn,
                        activeCoHosts.length >= MAX_LIVE_COHOSTS && {
                          opacity: 0.4,
                        },
                      ]}
                      disabled={activeCoHosts.length >= MAX_LIVE_COHOSTS}
                      onPress={() => void handleInviteSeller(seller)}
                    >
                      <Text style={styles.inviteBtnText}>Invite</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        </View>
      )}

      {/* LIVE AUCTION & BUY IT NOW DRAWER (WORKS IN BOTH SETUP & LIVE) */}
      <HostAuctionDrawer
        visible={showPinPicker}
        isSetupMode={stage !== 'live'}
        myListings={myListings}
        salesSummary={salesSummary}
        submitting={isStartingAuction}
        onClose={() => setShowPinPicker(false)}
        onStartAuction={(payload) => {
          if (stage !== 'live') {
            setQueuedSetupItem({ mode: 'auction', ...payload });
            if (payload.listingId) {
              const found = myListings.find(
                (l) => String(l.id) === String(payload.listingId)
              );
              setPinnedListing(found || null);
            } else {
              setPinnedListing(null);
            }
            setShowPinPicker(false);
          } else {
            void handleHostStartAuction(payload);
          }
        }}
        onStartBuyNow={(payload) => {
          if (stage !== 'live') {
            setQueuedSetupItem({ mode: 'buy_now', ...payload });
            if (payload.listingId) {
              const found = myListings.find(
                (l) => String(l.id) === String(payload.listingId)
              );
              setPinnedListing(found || null);
            } else {
              setPinnedListing(null);
            }
            setShowPinPicker(false);
          } else {
            void handleHostStartBuyNow(payload);
          }
        }}
      />

      <CenteredConfirmDialog
        inline={true}
        visible={showEndConfirm}
        title="End live stream?"
        message="Viewers will be notified that your live shopping session has ended."
        iconName="radio"
        iconColor="#EF4444"
        cancelText="Keep Going"
        confirmText="End Live"
        isDestructive={true}
        onCancel={() => setShowEndConfirm(false)}
        onConfirm={() => void handleFinishLive()}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 420,
    elevation: 420,
    backgroundColor: '#000000',
  },
  cameraLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  darkBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
  },
  permissionBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  overlayLayer: {
    flex: 1,
  },
  gradientFill: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleGlassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  setupTagText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  setupBottom: {
    gap: 12,
  },
  titleInput: {
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '600',
  },
  pinSetupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: 16,
    padding: 12,
  },
  pinSetupThumb: {
    width: 42,
    height: 42,
    borderRadius: 10,
  },
  pinSetupIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinSetupTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  pinSetupPrice: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  goLiveBtn: {
    height: 52,
    borderRadius: 26,
    backgroundColor: '#EF4444',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  goLiveBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },

  /* 3 -> 2 -> 1 Countdown */
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  countdownCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownDigit: {
    color: '#FFFFFF',
    fontSize: 44,
    fontWeight: '800',
  },

  /* Live Studio */
  liveTopHeader: {
    width: '100%',
  },
  liveTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  hostIdentityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
    borderRadius: 999,
    paddingVertical: 3,
    paddingLeft: 3,
    paddingRight: 11,
    gap: 8,
    maxWidth: '72%',
  },
  hostHeaderAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: '#1E293B',
  },
  hostHeaderName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  hostHeaderVerifiedBadge: {
    width: 14,
    height: 14,
  },
  liveStatsSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  liveLeftBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EF4444',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  liveBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  liveBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
  },
  statPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  endLiveBtn: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 18,
  },
  endLiveBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  rightRailHost: {
    position: 'absolute',
    right: 12,
    zIndex: 18,
  },
  hostHeartsLayer: {
    position: 'absolute',
    right: 14,
    width: 90,
    height: 240,
    zIndex: 16,
  },
  liveBottomContainer: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: 10,
  },
  commentsBox: {
    maxHeight: Math.round(SCREEN_HEIGHT * 0.62),
    maxWidth: '76%',
  },
  likeCommentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  pinSetupIconBoxGold: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldStatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  soldStatPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#111827',
  },
  emptySellStageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  emptySellStageLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptySellIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySellTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  emptySellSub: {
    fontSize: 11.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 1,
  },
  emptySellCtaPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySellCtaText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#111827',
  },
  toolIconBtnSelling: {
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  bidCommentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bidCommentAuthor: {
    fontWeight: '800',
    color: '#FFFFFF',
  },
  bidCommentText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  orderCommentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16, 185, 129, 0.24)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(52, 211, 153, 0.65)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  orderCommentAuthor: {
    fontWeight: '800',
    color: '#6EE7B7',
  },
  orderCommentText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  systemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 10,
  },
  systemIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    marginTop: 1,
  },
  systemText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  commentRow: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    marginBottom: 6,
  },
  commentAuthor: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  commentText: {
    color: 'rgba(255,255,255,0.94)',
    fontSize: 13,
    lineHeight: 18,
  },
  joinCommentText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12.5,
  },
  pinnedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 14,
    padding: 10,
  },
  pinnedThumb: {
    width: 42,
    height: 42,
    borderRadius: 10,
  },
  pinnedThumbPlaceholder: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinnedTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  pinnedPrice: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#059669',
    marginTop: 1,
  },
  pinnedActionChip: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  pinnedActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  hostControlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingHorizontal: 6,
  },
  hostToolCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  toolIconBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(15, 23, 42, 0.64)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  toolIconLabel: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 11,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  toolIconBtnMuted: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  toolCountBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#0F172A',
  },
  toolCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  toolBadgeDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#0F172A',
  },

  /* Sheets (Co-Host Manager & Product Pin Picker) */
  pickerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    justifyContent: 'flex-end',
  },
  pickerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  pickerSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 18,
  },
  pickerHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  pickerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  coHostErrText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#DC2626',
    marginBottom: 10,
  },
  sheetSection: {
    marginBottom: 18,
  },
  sheetSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  guestSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  guestSheetAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  guestSheetMeta: {
    flex: 1,
  },
  guestSheetName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  guestSheetSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  requestBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  acceptReqBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  acceptReqText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  declineReqBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  declineReqText: {
    color: '#0F172A',
    fontSize: 12.5,
    fontWeight: '700',
  },
  removeGuestBtn: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  removeGuestText: {
    color: '#DC2626',
    fontSize: 12.5,
    fontWeight: '700',
  },
  inviteSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 8,
  },
  inviteSearchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#0F172A',
  },
  inviteBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
  },
  inviteBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  pickerEmpty: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  pickerEmptyText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B',
  },
  pickerItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 14,
    marginBottom: 6,
  },
  pickerItemRowActive: {
    backgroundColor: '#F1F5F9',
  },
  pickerThumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
    marginRight: 12,
  },
  pickerThumbPlaceholder: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  pickerItemTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  pickerItemPrice: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#059669',
    marginTop: 2,
  },
  pickerPinLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
});
