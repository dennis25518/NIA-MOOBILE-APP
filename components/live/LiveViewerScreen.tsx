import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Dimensions,
  FlatList,
  GestureResponderEvent,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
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
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
} from 'expo-camera';
import { SellerProfile } from '../../types/marketplace';
import { blockSeller } from '../../lib/auth/blockService';
import { supabase } from '../../lib/core/supabase';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';
import {
  adjustLiveViewerCount,
  createLiveReactionChannel,
  fetchLiveComments,
  fetchLiveGuests,
  fetchLiveKitStreamToken,
  LiveCommentRecord,
  LiveGuestRecord,
  LiveStreamRecord,
  recordLiveViewerJoin,
  recordLiveViewerLeave,
  requestToJoinLive,
  sendLiveComment,
  sendLiveLike,
  subscribeToLiveGuests,
  subscribeToLiveStreamSession,
  updateLiveGuestStatus,
} from '../../lib/live/liveStreamService';
import {
  getNativeLiveKitVideoView,
  liveVideoEngine,
} from '../../lib/live/liveVideoEngine';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { LiveCoHostRail } from './LiveCoHostRail';
import { ModalOfflinePill } from '../common/ModalOfflinePill';
import { LiveAuctionStageCard } from './LiveAuctionStageCard';
import {
  LiveInlineOrderSheet,
  LiveInlineSheetMode,
} from './LiveInlineOrderSheet';
import {
  computeRemainingSeconds,
  confirmLiveWinnerFulfillment,
  fetchActiveStreamAuction,
  finalizeLiveAuction,
  formatLiveTzs,
  LiveAuctionRecord,
  placeLiveBid,
  purchaseLiveBuyNow,
  subscribeToStreamAuctions,
} from '../../lib/live/liveAuctionService';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const LIVE_REPORT_REASONS = [
  'Spam or scam',
  'Inappropriate or adult content',
  'Harassment or hate speech',
  'Counterfeit or illegal goods',
  'Child safety concern',
  'Other',
];

interface LiveViewerScreenProps {
  stream: LiveStreamRecord | null;
  currentSeller: SellerProfile | null;
  followedSellerIds: string[];
  allListings: any[];
  onClose: () => void;
  onToggleFollow: (sellerId: string, sellerName?: string) => void;
  onOpenSellerProfile: (seller: any) => void;
  onOpenListingDetail: (listing: any) => void;
}

interface FloatingHeart {
  id: string;
  anim: Animated.Value;
  xOffset: number;
}

interface TapHeart {
  id: string;
  anim: Animated.Value;
  x: number;
  y: number;
  tiltDeg: string;
}

export const LiveViewerScreen: React.FC<LiveViewerScreenProps> = ({
  stream: initialStream,
  currentSeller,
  followedSellerIds,
  allListings,
  onClose,
  onToggleFollow,
  onOpenSellerProfile,
  onOpenListingDetail,
}) => {
  const insets = useSafeAreaInsets();
  const [camPermission, requestCamPermission] = useCameraPermissions();
  const [, requestMicPermission] = useMicrophonePermissions();

  const [liveStream, setLiveStream] = useState<LiveStreamRecord | null>(
    initialStream
  );
  const [comments, setComments] = useState<LiveCommentRecord[]>([]);
  const [guests, setGuests] = useState<LiveGuestRecord[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [remoteVideoTrack, setRemoteVideoTrack] = useState<any | null>(null);
  const [remoteVideoTracks, setRemoteVideoTracks] = useState<Record<string, any>>({});
  const [localVideoTrack, setLocalVideoTrack] = useState<any | null>(null);
  const [engineMode, setEngineMode] = useState<'livekit' | 'preview'>('preview');
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [tapHearts, setTapHearts] = useState<TapHeart[]>([]);
  const [liveLikesCount, setLiveLikesCount] = useState<number>(
    Number(initialStream?.likes_count || 0)
  );
  const [openingPinned, setOpeningPinned] = useState(false);
  const [activeAuction, setActiveAuction] = useState<LiveAuctionRecord | null>(null);
  const [auctionRemainingSec, setAuctionRemainingSec] = useState<number>(0);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [antiSnipeFlash, setAntiSnipeFlash] = useState(false);
  const [isPlacingBid, setIsPlacingBid] = useState(false);
  const [isSubmittingInline, setIsSubmittingInline] = useState(false);
  const [inlineSheetMode, setInlineSheetMode] = useState<LiveInlineSheetMode>(null);
  const [pendingBidAmount, setPendingBidAmount] = useState<number | null>(null);
  const [buyerPhoneOverride, setBuyerPhoneOverride] = useState<string>('');
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const liveToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const antiSnipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevEndsAtRef = useRef<{ id: string; endsAtMs: number; bids: number } | null>(null);
  const finalizedAuctionIdRef = useRef<string | null>(null);
  const promptedWinnerIdsRef = useRef<Set<string>>(new Set());

  const [myMicOn, setMyMicOn] = useState(true);
  const [myCamOn, setMyCamOn] = useState(true);
  const [dismissedInvitePrompt, setDismissedInvitePrompt] = useState(false);

  const [showSafetyMenu, setShowSafetyMenu] = useState(false);
  const [showReportLiveModal, setShowReportLiveModal] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [isBlockingHost, setIsBlockingHost] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const connectedKeyRef = useRef<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isKeyboardOpenRef = useRef(false);
  const joinedAtMsRef = useRef<number>(Date.now());
  const sessionLikesSentRef = useRef<number>(0);
  const pendingLikesRef = useRef<number>(0);
  const likeFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSentLikeChatRef = useRef<boolean>(false);
  const reactionChannelRef = useRef<ReturnType<typeof createLiveReactionChannel> | null>(
    null
  );

  const NativeVideoView = useMemo(() => getNativeLiveKitVideoView(), []);

  const triggerHaptic = (
    style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light
  ) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    setLiveStream(initialStream);
    setLiveLikesCount(Number(initialStream?.likes_count || 0));
    setComments([]);
    setGuests([]);
    setRemoteVideoTrack(null);
    setRemoteVideoTracks({});
    setLocalVideoTrack(null);
    setChatInput('');
    setMyMicOn(true);
    setMyCamOn(true);
    setDismissedInvitePrompt(false);
    setShowSafetyMenu(false);
    setShowReportLiveModal(false);
    setSelectedReportReason('');
    setReportDetails('');
    setIsSubmittingReport(false);
    setShowBlockConfirm(false);
    setIsBlockingHost(false);
    setTapHearts([]);
    setFloatingHearts([]);
    connectedKeyRef.current = null;
    joinedAtMsRef.current = Date.now();
    sessionLikesSentRef.current = 0;
    pendingLikesRef.current = 0;
    hasSentLikeChatRef.current = false;
  }, [initialStream?.id]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      isKeyboardOpenRef.current = true;
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      isKeyboardOpenRef.current = false;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!initialStream) return;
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
  }, [initialStream?.id, pulseAnim]);

  useEffect(() => {
    if (!initialStream) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [initialStream]);

  const myGuestRecord = useMemo(() => {
    const myId = currentSeller?.id ? String(currentSeller.id) : '';
    if (!myId) return null;
    return guests.find((g) => String(g.guest_seller_id) === myId) || null;
  }, [guests, currentSeller?.id]);

  const isCoHostActive = myGuestRecord?.status === 'active';
  const activeCoHosts = useMemo(
    () => guests.filter((g) => g.status === 'active').slice(0, 5),
    [guests]
  );

  // Join live room, increment viewer count, track watch time, subscribe to comments, stream & co-hosts
  useEffect(() => {
    if (!initialStream?.id) return;
    const streamId = initialStream.id;
    let active = true;
    joinedAtMsRef.current = Date.now();
    const viewerId = currentSeller?.id ? String(currentSeller.id) : '';
    const isHostUser =
      Boolean(viewerId) && viewerId === String(initialStream.host_seller_id);

    void adjustLiveViewerCount(streamId, 1);
    if (viewerId && !isHostUser) {
      void recordLiveViewerJoin({ streamId, viewer: currentSeller });
    }

    void fetchLiveComments(streamId, 45).then((rows) => {
      if (active) setComments(rows);
    });
    void fetchLiveGuests(streamId).then((rows) => {
      if (active) setGuests(rows);
    });

    if (currentSeller?.id) {
      void sendLiveComment({
        streamId,
        sender: currentSeller,
        message: 'joined',
        kind: 'join',
      });
    }

    const reactionChannel = createLiveReactionChannel(streamId, (payload) => {
      if (!active) return;
      if (payload.senderId && viewerId && payload.senderId === viewerId) return;
      setLiveLikesCount((prev) => prev + Math.max(1, Number(payload.count || 1)));
    });
    reactionChannelRef.current = reactionChannel;

    const unsubSession = subscribeToLiveStreamSession(streamId, {
      onStreamUpdate: (updated) => {
        if (!active) return;
        setLiveStream(updated);
        const dbLikes = Number(updated.likes_count || 0);
        setLiveLikesCount((prev) => Math.max(prev, dbLikes));
      },
      onNewComment: (comment) => {
        if (!active) return;
        setComments((prev) => {
          if (prev.some((c) => c.id === comment.id)) return prev;
          return [...prev.slice(-59), comment];
        });
      },
    });

    const unsubGuests = subscribeToLiveGuests(streamId, () => {
      void fetchLiveGuests(streamId).then((rows) => {
        if (active) setGuests(rows);
      });
    });

    return () => {
      active = false;
      if (likeFlushTimerRef.current) {
        clearTimeout(likeFlushTimerRef.current);
        likeFlushTimerRef.current = null;
      }
      if (pendingLikesRef.current > 0) {
        const remaining = pendingLikesRef.current;
        pendingLikesRef.current = 0;
        void sendLiveLike(streamId, remaining);
      }
      reactionChannel.cleanup();
      reactionChannelRef.current = null;
      unsubSession();
      unsubGuests();
      void adjustLiveViewerCount(streamId, -1);
      if (viewerId && !isHostUser) {
        const watchSeconds = Math.max(
          1,
          Math.round((Date.now() - joinedAtMsRef.current) / 1000)
        );
        void recordLiveViewerLeave({
          streamId,
          viewerSellerId: viewerId,
          watchSeconds,
          likesSent: sessionLikesSentRef.current,
        });
      }
      if (currentSeller?.id && connectedKeyRef.current?.endsWith(':cohost')) {
        void updateLiveGuestStatus(streamId, String(currentSeller.id), 'left');
      }
      connectedKeyRef.current = null;
      void liveVideoEngine.disconnect();
    };
  }, [initialStream?.id]);

  const isStreamEnded = (liveStream ?? initialStream)?.status === 'ended';

  // Connect or switch LiveKit role seamlessly when promoted to Co-Host or stepped down to Viewer
  useEffect(() => {
    if (!initialStream?.id || !initialStream?.room_name || isStreamEnded) {
      return;
    }
    const desiredRole: 'viewer' | 'cohost' = isCoHostActive ? 'cohost' : 'viewer';
    const targetKey = `${initialStream.id}:${desiredRole}`;
    if (connectedKeyRef.current === targetKey) return;
    connectedKeyRef.current = targetKey;

    let active = true;
    void (async () => {
      const participantId = String(
        currentSeller?.id || `viewer-${Date.now()}`
      ).trim();
      const participantName = sanitizeDisplayName(
        currentSeller?.full_name,
        'Nia Shopper'
      );

      const tokenRes = await fetchLiveKitStreamToken({
        roomName: initialStream.room_name,
        participantId,
        participantName,
        role: desiredRole === 'cohost' ? 'host' : 'viewer',
      });
      if (!active) return;

      if (!tokenRes.ok || !tokenRes.url || !tokenRes.token) {
        if (connectedKeyRef.current === targetKey) {
          connectedKeyRef.current = null;
        }
        return;
      }

      if (desiredRole === 'cohost') {
        const conn = await liveVideoEngine.connectAsCoHost({
          url: tokenRes.url,
          token: tokenRes.token,
          hostSellerId: String(initialStream.host_seller_id),
          micEnabled: myMicOn,
          cameraEnabled: myCamOn,
          facing: 'front',
          onLocalVideoTrack: (track) => {
            if (active) setLocalVideoTrack(track);
          },
          onRemoteVideoTrack: (track) => {
            if (active) setRemoteVideoTrack(track);
          },
          onRemoteVideoTracks: (tracks) => {
            if (active) setRemoteVideoTracks(tracks);
          },
        });
        if (active) setEngineMode(conn.mode);
      } else {
        setLocalVideoTrack(null);
        const conn = await liveVideoEngine.connectAsViewer({
          url: tokenRes.url,
          token: tokenRes.token,
          hostSellerId: String(initialStream.host_seller_id),
          onRemoteVideoTrack: (track) => {
            if (active) setRemoteVideoTrack(track);
          },
          onRemoteVideoTracks: (tracks) => {
            if (active) setRemoteVideoTracks(tracks);
          },
        });
        if (active) setEngineMode(conn.mode);
      }
    })();

    return () => {
      active = false;
      if (connectedKeyRef.current === targetKey) {
        connectedKeyRef.current = null;
      }
    };
  }, [
    initialStream?.id,
    initialStream?.room_name,
    initialStream?.host_seller_id,
    isCoHostActive,
    isStreamEnded,
  ]);

  useEffect(() => {
    if (myGuestRecord?.status === 'invited') {
      setDismissedInvitePrompt(false);
    }
  }, [myGuestRecord?.status]);

  const invertedComments = useMemo(() => [...comments].reverse(), [comments]);

  const showLiveToast = useCallback((msg: string) => {
    if (liveToastTimerRef.current) clearTimeout(liveToastTimerRef.current);
    setLiveToast(msg);
    liveToastTimerRef.current = setTimeout(() => setLiveToast(null), 2800);
  }, []);

  useEffect(() => {
    const sid = initialStream?.id;
    if (!sid) {
      setActiveAuction(null);
      setInlineSheetMode(null);
      return;
    }
    let active = true;
    void fetchActiveStreamAuction(sid).then((found) => {
      if (!active) return;
      setActiveAuction(found);
      if (found?.ends_at) {
        setAuctionRemainingSec(computeRemainingSeconds(found.ends_at));
        prevEndsAtRef.current = {
          id: String(found.id),
          endsAtMs: new Date(found.ends_at).getTime(),
          bids: found.bids_count,
        };
      }
    });

    const unsub = subscribeToStreamAuctions(sid, (record) => {
      if (!active) return;
      if (record.status === 'cancelled') {
        setActiveAuction((prev) =>
          prev && String(prev.id) === String(record.id) ? null : prev
        );
        return;
      }

      if (record.mode === 'auction' && record.status === 'active' && record.ends_at) {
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

      if (
        record.mode === 'auction' &&
        record.status === 'sold' &&
        currentSeller?.id &&
        String(record.highest_bidder_id || '') === String(currentSeller.id) &&
        !promptedWinnerIdsRef.current.has(String(record.id))
      ) {
        promptedWinnerIdsRef.current.add(String(record.id));
        try {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {}
        setInlineSheetMode('winner_confirm');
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
      if (liveToastTimerRef.current) clearTimeout(liveToastTimerRef.current);
      if (antiSnipeTimerRef.current) clearTimeout(antiSnipeTimerRef.current);
    };
  }, [initialStream?.id, currentSeller?.id]);

  useEffect(() => {
    if (!activeAuction || activeAuction.mode !== 'auction' || activeAuction.status !== 'active') {
      setAuctionRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = computeRemainingSeconds(
        activeAuction.ends_at,
        Date.now() + serverOffsetMs
      );
      setAuctionRemainingSec(rem);
      if (rem <= 0 && finalizedAuctionIdRef.current !== String(activeAuction.id)) {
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
  }, [activeAuction, serverOffsetMs, currentSeller?.id]);

  if (!liveStream) return null;

  const isHostOwn =
    Boolean(currentSeller?.id) &&
    String(currentSeller?.id) === String(liveStream.host_seller_id);
  const isFollowingHost = followedSellerIds.includes(
    String(liveStream.host_seller_id)
  );
  const hasEnded = liveStream.status === 'ended';

  const flushPendingLikes = (streamId: string) => {
    if (pendingLikesRef.current <= 0) return;
    const count = pendingLikesRef.current;
    pendingLikesRef.current = 0;
    void sendLiveLike(streamId, count);
  };

  const handleTriggerLike = (tapCoords?: { x: number; y: number }) => {
    if (hasEnded) return;
    triggerHaptic();

    const id = `heart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const anim = new Animated.Value(0);
    const xOffset = Math.round((Math.random() - 0.5) * 38);

    setFloatingHearts((prev) => [...prev.slice(-9), { id, anim, xOffset }]);
    Animated.timing(anim, {
      toValue: 1,
      duration: 1200,
      useNativeDriver: true,
    }).start(() => {
      setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
    });

    if (tapCoords) {
      const tapId = `tap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const tapAnim = new Animated.Value(0);
      const tiltDeg = `${Math.round((Math.random() - 0.5) * 28)}deg`;
      setTapHearts((prev) => [
        ...prev.slice(-11),
        { id: tapId, anim: tapAnim, x: tapCoords.x, y: tapCoords.y, tiltDeg },
      ]);
      Animated.timing(tapAnim, {
        toValue: 1,
        duration: 820,
        useNativeDriver: true,
      }).start(() => {
        setTapHearts((prev) => prev.filter((h) => h.id !== tapId));
      });
    }

    sessionLikesSentRef.current += 1;
    pendingLikesRef.current += 1;
    setLiveLikesCount((prev) => prev + 1);

    reactionChannelRef.current?.sendBurst({
      count: 1,
      senderId: currentSeller?.id ? String(currentSeller.id) : undefined,
      senderName: currentSeller?.full_name || undefined,
    });

    const sid = liveStream.id;
    if (!likeFlushTimerRef.current) {
      likeFlushTimerRef.current = setTimeout(() => {
        likeFlushTimerRef.current = null;
        flushPendingLikes(sid);
      }, 450);
    }

    if (!hasSentLikeChatRef.current && currentSeller?.id) {
      hasSentLikeChatRef.current = true;
      void sendLiveComment({
        streamId: sid,
        sender: currentSeller,
        message: 'liked the LIVE',
        kind: 'like',
      });
    }
  };

  const handleScreenTapLike = (e: GestureResponderEvent) => {
    if (hasEnded) return;
    if (isKeyboardOpenRef.current) {
      Keyboard.dismiss();
      return;
    }
    const { pageX, pageY } = e.nativeEvent;
    handleTriggerLike({ x: pageX, y: pageY });
  };

  const handleSendChat = async () => {
    const msg = chatInput.trim();
    if (!msg || hasEnded) return;
    triggerHaptic();
    Keyboard.dismiss();
    setChatInput('');
    const inserted = await sendLiveComment({
      streamId: liveStream.id,
      sender: currentSeller,
      message: msg,
      kind: 'chat',
    });
    if (inserted) {
      setComments((prev) =>
        prev.some((c) => c.id === inserted.id) ? prev : [...prev.slice(-49), inserted]
      );
    }
  };

  const resolvedBuyerPhone = String(
    buyerPhoneOverride || currentSeller?.phone || currentSeller?.whatsapp_phone || ''
  ).trim();

  const executeLiveBid = async (amountTzs: number, phoneOverride?: string) => {
    if (!activeAuction) return;
    if (!currentSeller?.id) {
      Alert.alert('Sign In Required', 'Please sign in to bid in live auctions.');
      return;
    }
    const phoneToUse = String(phoneOverride || resolvedBuyerPhone).trim();
    if (!phoneToUse) {
      setPendingBidAmount(amountTzs);
      setInlineSheetMode('phone_gate');
      return;
    }

    setIsPlacingBid(true);
    const res = await placeLiveBid({
      auctionId: activeAuction.id,
      amountTzs,
      bidderName: sanitizeDisplayName(currentSeller.full_name, 'Nia Buyer'),
      bidderAvatar: currentSeller.avatar_url || null,
      bidderPhone: phoneToUse,
    });
    setIsPlacingBid(false);

    if (typeof res.serverOffsetMs === 'number') {
      setServerOffsetMs(res.serverOffsetMs);
    }

    if (!res.ok) {
      showLiveToast(res.error || 'Could not place bid.');
      return;
    }

    if (res.extended) {
      setAntiSnipeFlash(true);
      if (antiSnipeTimerRef.current) clearTimeout(antiSnipeTimerRef.current);
      antiSnipeTimerRef.current = setTimeout(() => setAntiSnipeFlash(false), 1800);
      showLiveToast(`Bid placed! +5s added (${formatLiveTzs(res.amountTzs)})`);
    } else {
      showLiveToast(`You're leading · ${formatLiveTzs(res.amountTzs)}`);
    }
    if (inlineSheetMode === 'custom_bid') {
      setInlineSheetMode(null);
    }
  };

  const handleSubmitPhoneGate = async (phone: string) => {
    setBuyerPhoneOverride(phone);
    if (currentSeller?.id) {
      try {
        await supabase
          .from('sellers')
          .update({ phone })
          .eq('id', currentSeller.id);
      } catch {}
    }
    setInlineSheetMode(null);
    if (pendingBidAmount) {
      const nextAmt = pendingBidAmount;
      setPendingBidAmount(null);
      await executeLiveBid(nextAmt, phone);
    }
  };

  const handleSubmitBuyNow = async (payload: {
    quantity: number;
    fulfillment: 'pickup' | 'delivery';
    buyerName: string;
    buyerPhone: string;
    location: string;
    notes: string;
  }) => {
    if (!activeAuction) return;
    setIsSubmittingInline(true);
    const res = await purchaseLiveBuyNow({
      auction: activeAuction,
      quantity: payload.quantity,
      fulfillment: payload.fulfillment,
      buyerId: currentSeller?.id ? String(currentSeller.id) : null,
      buyerName: payload.buyerName,
      buyerPhone: payload.buyerPhone,
      buyerAvatar: currentSeller?.avatar_url || null,
      location: payload.location,
      notes: payload.notes,
    });
    setIsSubmittingInline(false);
    if (!res.ok) {
      showLiveToast(res.error || 'Could not complete order.');
      return;
    }
    setBuyerPhoneOverride(payload.buyerPhone);
    setInlineSheetMode(null);
    try {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {}
    showLiveToast(`Order sent! ${formatLiveTzs(res.totalTzs)}`);
  };

  const handleSubmitWinnerConfirm = async (payload: {
    fulfillment: 'pickup' | 'delivery';
    buyerPhone: string;
    location: string;
    notes: string;
  }) => {
    setBuyerPhoneOverride(payload.buyerPhone);
    if (!activeAuction?.winning_order_id) {
      setInlineSheetMode(null);
      showLiveToast('Details saved! Seller will reach out.');
      return;
    }
    setIsSubmittingInline(true);
    const res = await confirmLiveWinnerFulfillment({
      orderId: activeAuction.winning_order_id,
      fulfillment: payload.fulfillment,
      location: payload.location,
      buyerPhone: payload.buyerPhone,
      notes: payload.notes,
    });
    setIsSubmittingInline(false);
    if (!res.ok) {
      showLiveToast(res.error || 'Could not save delivery details.');
      return;
    }
    setInlineSheetMode(null);
    showLiveToast('Pickup / Delivery confirmed!');
  };

  const handleOpenPinnedProduct = async () => {
    const lid = liveStream.pinned_listing_id
      ? String(liveStream.pinned_listing_id)
      : '';
    if (!lid || openingPinned) return;
    triggerHaptic();

    const localMatch = allListings.find((l) => String(l.id) === lid);
    if (localMatch) {
      onOpenListingDetail(localMatch);
      return;
    }

    setOpeningPinned(true);
    try {
      const { data } = await supabase
        .from('listings')
        .select(
          '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
        )
        .eq('id', lid)
        .maybeSingle();
      if (data) {
        onOpenListingDetail(data);
      }
    } finally {
      setOpeningPinned(false);
    }
  };

  const handleRailTopAction = async () => {
    if (!currentSeller?.id || hasEnded) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);

    if (myGuestRecord?.status === 'invited') {
      setDismissedInvitePrompt(false);
      return;
    }
    if (myGuestRecord?.status === 'requested') {
      await updateLiveGuestStatus(
        liveStream.id,
        String(currentSeller.id),
        'left'
      );
      const fresh = await fetchLiveGuests(liveStream.id);
      setGuests(fresh);
      return;
    }
    await requestToJoinLive({
      streamId: liveStream.id,
      guestSeller: currentSeller,
    });
    const fresh = await fetchLiveGuests(liveStream.id);
    setGuests(fresh);
  };

  const handleAcceptCoHostInvite = async (withCamera: boolean) => {
    if (!currentSeller?.id) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    if (withCamera && !camPermission?.granted) {
      await requestCamPermission();
    }
    await requestMicPermission();
    setMyCamOn(withCamera);
    setMyMicOn(true);
    setDismissedInvitePrompt(true);

    const res = await updateLiveGuestStatus(
      liveStream.id,
      String(currentSeller.id),
      'active',
      { mic_enabled: true, camera_enabled: withCamera }
    );
    if (res.ok) {
      const fresh = await fetchLiveGuests(liveStream.id);
      setGuests(fresh);
    }
  };

  const handleDeclineInvite = async () => {
    if (!currentSeller?.id) return;
    triggerHaptic();
    setDismissedInvitePrompt(true);
    await updateLiveGuestStatus(
      liveStream.id,
      String(currentSeller.id),
      'declined'
    );
    const fresh = await fetchLiveGuests(liveStream.id);
    setGuests(fresh);
  };

  const handleToggleMyMic = async () => {
    if (!currentSeller?.id || !isCoHostActive) return;
    triggerHaptic();
    const nextMic = !myMicOn;
    setMyMicOn(nextMic);
    if (engineMode === 'livekit') {
      await liveVideoEngine.setMicMuted(!nextMic);
    }
    await updateLiveGuestStatus(
      liveStream.id,
      String(currentSeller.id),
      'active',
      { mic_enabled: nextMic, camera_enabled: myCamOn }
    );
  };

  const handleToggleMyCam = async () => {
    if (!currentSeller?.id || !isCoHostActive) return;
    triggerHaptic();
    const nextCam = !myCamOn;
    if (nextCam && !camPermission?.granted) {
      await requestCamPermission();
    }
    setMyCamOn(nextCam);
    if (engineMode === 'livekit') {
      await liveVideoEngine.setCameraEnabled(nextCam);
    }
    await updateLiveGuestStatus(
      liveStream.id,
      String(currentSeller.id),
      'active',
      { mic_enabled: myMicOn, camera_enabled: nextCam }
    );
  };

  const handleLeaveCoHost = async () => {
    if (!currentSeller?.id) return;
    triggerHaptic();
    await updateLiveGuestStatus(
      liveStream.id,
      String(currentSeller.id),
      'left'
    );
    const fresh = await fetchLiveGuests(liveStream.id);
    setGuests(fresh);
  };

  const handleSubmitLiveReport = async () => {
    if (!selectedReportReason || isSubmittingReport) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingReport(true);
    try {
      const { error } = await supabase.from('live_stream_reports').insert({
        stream_id: liveStream.id,
        host_seller_id: liveStream.host_seller_id,
        reporter_id: currentSeller?.id || null,
        reason: selectedReportReason,
        details: reportDetails.trim() || null,
      });
      if (error) throw error;
      setShowReportLiveModal(false);
      setSelectedReportReason('');
      setReportDetails('');
      Alert.alert(
        'Report Received',
        'Thank you. Our Trust & Safety team will review this live stream.'
      );
    } catch (err: any) {
      Alert.alert(
        'Report Failed',
        err?.message || 'Could not submit report. Please try again.'
      );
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleConfirmBlockHost = async () => {
    if (!currentSeller?.id || !liveStream?.host_seller_id || isBlockingHost) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsBlockingHost(true);
    const res = await blockSeller(
      String(currentSeller.id),
      String(liveStream.host_seller_id)
    );
    setIsBlockingHost(false);
    if (!res.ok) {
      Alert.alert(
        'Block Failed',
        res.error || 'Could not block this account. Please try again.'
      );
      return;
    }
    setShowBlockConfirm(false);
    onClose();
  };

  const backdropUri =
    liveStream.pinned_listing_image ||
    liveStream.cover_image ||
    liveStream.host_avatar ||
    null;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* MAIN STAGE: HOST'S FULL-SCREEN LIVE VIDEO (OR PREVIEW IN EXPO GO) */}
      {engineMode === 'livekit' && remoteVideoTrack && NativeVideoView ? (
        <NativeVideoView
          style={styles.videoLayer}
          videoTrack={remoteVideoTrack}
          objectFit="cover"
          zOrder={0}
        />
      ) : (
        <View style={styles.previewBackdrop}>
          {backdropUri && (
            <Image
              source={{ uri: backdropUri }}
              style={styles.previewBackdropImage}
              contentFit="cover"
              blurRadius={18}
            />
          )}
          <View style={styles.previewDarkTint} />
          <View style={styles.previewCenterStage}>
            <View style={styles.previewAvatarRing}>
              {liveStream.host_avatar ? (
                <Image
                  source={{ uri: liveStream.host_avatar }}
                  style={styles.previewAvatarImg}
                  contentFit="cover"
                />
              ) : (
                <DefaultUserAvatar size={84} />
              )}
            </View>
            <Text style={styles.previewHostTitle} numberOfLines={2}>
              {liveStream.title ||
                `${sanitizeDisplayName(liveStream.host_name, 'Nia Seller')} Live`}
            </Text>
          </View>
        </View>
      )}

      {/* INTERACTIVE OVERLAY */}
      <KeyboardAvoidingView behavior="padding" style={styles.overlayLayer}>
        <LinearGradient
          colors={['rgba(0,0,0,0.58)', 'transparent', 'rgba(0,0,0,0.8)']}
          style={styles.gradientFill}
          pointerEvents="box-none"
        >
          {/* Tap Anywhere On Live Screen to Send Hearts */}
          <Pressable
            style={styles.tapToLikeBackdrop}
            onPress={handleScreenTapLike}
            disabled={hasEnded}
          />

          {/* Top Bar */}
          <View
            style={[
              styles.topBar,
              { paddingTop: Math.max(insets.top, 14) + 4 },
            ]}
          >
            <View style={styles.hostPill}>
              <TouchableOpacity
                style={styles.hostIdentityTap}
                activeOpacity={0.8}
                onPress={() => {
                  triggerHaptic();
                  onOpenSellerProfile({
                    id: liveStream.host_seller_id,
                    full_name: liveStream.host_name || 'Nia Seller',
                    avatar_url: liveStream.host_avatar || null,
                    is_verified: Boolean(liveStream.host_verified),
                    location: liveStream.host_location || '',
                  });
                }}
              >
                {liveStream.host_avatar ? (
                  <Image
                    source={{ uri: liveStream.host_avatar }}
                    style={styles.hostAvatar}
                    contentFit="cover"
                  />
                ) : (
                  <DefaultUserAvatar size={32} />
                )}
                <View style={styles.hostNameBlock}>
                  <View style={styles.hostNameRow}>
                    <Text style={styles.hostName} numberOfLines={1}>
                      {sanitizeDisplayName(liveStream.host_name, 'Nia Seller')}
                    </Text>
                    {Boolean(liveStream.host_verified) && (
                      <Image
                        source={require('../../assets/black-badge.png')}
                        style={styles.verifiedBadge}
                        contentFit="contain"
                        tintColor="#FFFFFF"
                      />
                    )}
                  </View>
                </View>
              </TouchableOpacity>

              {!isHostOwn && !isFollowingHost && (
                <TouchableOpacity
                  style={styles.followBtn}
                  onPress={() => {
                    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                    onToggleFollow(
                      String(liveStream.host_seller_id),
                      liveStream.host_name || ''
                    );
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={styles.followBtnText}>Follow</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.topRightRow}>
              <View style={styles.liveBadge}>
                <Animated.View
                  style={[styles.liveBadgeDot, { opacity: pulseAnim }]}
                />
                <Text style={styles.liveBadgeText}>LIVE</Text>
              </View>

              <View style={styles.viewerCountPill}>
                <Ionicons name="eye" size={13} color="#FFFFFF" />
                <Text style={styles.viewerCountText}>
                  {Number(liveStream.viewer_count || 0)}
                </Text>
              </View>

              <View style={styles.viewerCountPill}>
                <Ionicons name="heart" size={12} color="#F43F5E" />
                <Text style={styles.viewerCountText}>{liveLikesCount}</Text>
              </View>

              {!isHostOwn && (
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => {
                    triggerHaptic();
                    setShowSafetyMenu(true);
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="ellipsis-vertical" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => {
                  triggerHaptic();
                  onClose();
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={21} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          <ModalOfflinePill label="Connection lost · Trying to reconnect..." />

          {/* Right-Edge Co-Host Rail — Anchored Bottom-Right Above Like Button */}
          {!isHostOwn && !hasEnded && (
            <View
              style={[
                styles.rightRailHost,
                {
                  bottom:
                    Math.max(insets.bottom, 14) +
                    (activeAuction
                      ? activeAuction.mode === 'auction' && activeAuction.status === 'active'
                        ? 210
                        : 152
                      : liveStream.pinned_listing_id
                        ? 142
                        : 70) +
                    (isCoHostActive ? 46 : 0),
                },
              ]}
              pointerEvents="box-none"
            >
              <LiveCoHostRail
                isHost={false}
                showTopAction={true}
                stackBottomUp={true}
                activeGuests={activeCoHosts}
                myGuestStatus={myGuestRecord?.status || null}
                remoteVideoTracks={remoteVideoTracks}
                localVideoTrack={localVideoTrack}
                currentUserId={
                  currentSeller?.id ? String(currentSeller.id) : undefined
                }
                onPressTopAction={() => void handleRailTopAction()}
              />
            </View>
          )}

          {/* Expo Go local co-host mini camera preview when active co-host without LiveKit */}
          {isCoHostActive &&
            myCamOn &&
            camPermission?.granted &&
            engineMode === 'preview' && (
              <View style={styles.localCoHostPreviewBox} pointerEvents="none">
                <CameraView style={styles.localCoHostPreviewCam} facing="front" />
              </View>
            )}

          {/* Bottom Comments, Co-Host Controls, Pinned Product & Chat Input */}
          <View
            style={[
              styles.bottomContainer,
              { paddingBottom: Math.max(insets.bottom, 14) + 4 },
            ]}
            pointerEvents="box-none"
          >
            <View style={styles.heartsLayer} pointerEvents="none">
              {floatingHearts.map((heart) => (
                <Animated.View
                  key={heart.id}
                  style={{
                    position: 'absolute',
                    bottom: 8,
                    right: 14,
                    opacity: heart.anim.interpolate({
                      inputRange: [0, 0.75, 1],
                      outputRange: [1, 0.9, 0],
                    }),
                    transform: [
                      {
                        translateY: heart.anim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -170],
                        }),
                      },
                      { translateX: heart.xOffset },
                      {
                        scale: heart.anim.interpolate({
                          inputRange: [0, 0.25, 1],
                          outputRange: [0.6, 1.15, 0.95],
                        }),
                      },
                    ],
                  }}
                >
                  <Ionicons name="heart" size={26} color="#EF4444" />
                </Animated.View>
              ))}
            </View>

            <View style={styles.commentsBox}>
              <FlatList
                inverted
                data={invertedComments}
                keyExtractor={(item) => item.id}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item, index }) => {
                  const fadeOpacity =
                    index <= 4
                      ? 1
                      : index === 5
                        ? 0.85
                        : index === 6
                          ? 0.62
                          : index === 7
                            ? 0.42
                            : 0.24;
                  return (
                    <View style={[styles.commentRow, { opacity: fadeOpacity }]}>
                      {item.kind === 'join' ? (
                        <Text style={styles.joinCommentText}>
                          <Text style={styles.commentAuthor}>{item.sender_name}</Text>{' '}
                          joined
                        </Text>
                      ) : item.kind === 'like' ? (
                        <View style={styles.likeCommentRow}>
                          <Ionicons name="heart" size={12} color="#F43F5E" />
                          <Text style={styles.joinCommentText}>
                            <Text style={styles.commentAuthor}>{item.sender_name}</Text>{' '}
                            liked the LIVE
                          </Text>
                        </View>
                      ) : item.kind === 'bid' ? (
                        <View style={styles.bidCommentPill}>
                          <Ionicons name="flash" size={12} color="#FFFFFF" />
                          <Text style={styles.bidCommentText}>
                            <Text style={styles.bidCommentAuthor}>
                              {item.sender_name}{' '}
                            </Text>
                            {item.message}
                          </Text>
                        </View>
                      ) : item.kind === 'order' ? (
                        <View style={styles.orderCommentPill}>
                          <Ionicons name="trophy" size={12} color="#10B981" />
                          <Text style={styles.orderCommentText}>
                            <Text style={styles.orderCommentAuthor}>
                              {item.sender_name}{' '}
                            </Text>
                            {item.message}
                          </Text>
                        </View>
                      ) : (
                        <Text style={styles.commentText}>
                          <Text style={styles.commentAuthor}>{item.sender_name} </Text>
                          {item.message}
                        </Text>
                      )}
                    </View>
                  );
                }}
              />
            </View>

            {/* Active Co-Host Controls Bar (Mic, Cam, Leave) */}
            {isCoHostActive && (
              <View style={styles.coHostBar}>
                <TouchableOpacity
                  style={[
                    styles.coHostCtrlBtn,
                    !myMicOn && styles.coHostCtrlBtnOff,
                  ]}
                  onPress={() => void handleToggleMyMic()}
                >
                  <Ionicons
                    name={myMicOn ? 'mic' : 'mic-off'}
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.coHostCtrlText}>
                    {myMicOn ? 'Mic on' : 'Muted'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.coHostCtrlBtn,
                    !myCamOn && styles.coHostCtrlBtnOff,
                  ]}
                  onPress={() => void handleToggleMyCam()}
                >
                  <Ionicons
                    name={myCamOn ? 'videocam' : 'videocam-off'}
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.coHostCtrlText}>
                    {myCamOn ? 'Cam on' : 'Cam off'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.coHostLeaveBtn}
                  onPress={() => void handleLeaveCoHost()}
                >
                  <Text style={styles.coHostLeaveText}>Leave</Text>
                </TouchableOpacity>
              </View>
            )}

            {Boolean(liveToast) && (
              <View style={styles.liveToastPill}>
                <Text style={styles.liveToastText} numberOfLines={1}>
                  {liveToast}
                </Text>
              </View>
            )}

            {/* Live Auction / Buy It Now Stage Card (or legacy pinned card) */}
            {activeAuction ? (
              <LiveAuctionStageCard
                auction={activeAuction}
                isHost={false}
                currentUserId={currentSeller?.id ? String(currentSeller.id) : null}
                remainingSec={auctionRemainingSec}
                antiSnipeFlash={antiSnipeFlash}
                submittingBid={isPlacingBid}
                onConfirmBid={(amount) => void executeLiveBid(amount)}
                onPressCustomBid={() => setInlineSheetMode('custom_bid')}
                onPressBuyNow={() => setInlineSheetMode('buy_now')}
                onPressConfirmWinner={() => setInlineSheetMode('winner_confirm')}
              />
            ) : Boolean(liveStream.pinned_listing_id) ? (
              <TouchableOpacity
                style={styles.pinnedCard}
                onPress={() => void handleOpenPinnedProduct()}
                activeOpacity={0.9}
              >
                {liveStream.pinned_listing_image ? (
                  <Image
                    source={{ uri: liveStream.pinned_listing_image }}
                    style={styles.pinnedThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.pinnedThumbPlaceholder}>
                    <Ionicons name="bag-handle" size={18} color="#0F172A" />
                  </View>
                )}
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.pinnedTitle} numberOfLines={1}>
                    {sanitizeListingTitle(liveStream.pinned_listing_title, 'Featured Item')}
                  </Text>
                  {Boolean(liveStream.pinned_listing_price_tzs) && (
                    <Text style={styles.pinnedPrice}>
                      {formatLiveTzs(Number(liveStream.pinned_listing_price_tzs))}
                    </Text>
                  )}
                </View>
                <View style={styles.pinnedViewBtn}>
                  <Text style={styles.pinnedViewBtnText}>View</Text>
                </View>
              </TouchableOpacity>
            ) : !hasEnded ? (
              <View style={styles.waitingShoppingPill}>
                <Ionicons name="flash" size={13} color="#FFFFFF" />
                <Text style={styles.waitingShoppingText} numberOfLines={1}>
                  Live Shopping · Auctions &amp; deals appear here
                </Text>
              </View>
            ) : null}

            {/* Chat Input + Heart */}
            <View style={styles.actionBarRow}>
              <View style={styles.chatInputWrap}>
                <TextInput
                  style={styles.chatInput}
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder="Say something..."
                  placeholderTextColor="rgba(255,255,255,0.65)"
                  returnKeyType="send"
                  editable={!hasEnded}
                  onSubmitEditing={() => void handleSendChat()}
                />
                {chatInput.trim().length > 0 && (
                  <TouchableOpacity
                    style={styles.sendBtn}
                    onPress={() => void handleSendChat()}
                  >
                    <Ionicons name="send" size={15} color="#0F172A" />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                style={styles.heartBtn}
                onPress={() => handleTriggerLike()}
                disabled={hasEnded}
                activeOpacity={0.8}
              >
                <Ionicons name="heart" size={22} color="#EF4444" />
              </TouchableOpacity>
            </View>
          </View>
        </LinearGradient>
      </KeyboardAvoidingView>

      {/* SCREEN-TAP POP HEARTS OVERLAY */}
      {tapHearts.length > 0 && (
        <View style={styles.tapHeartsOverlay} pointerEvents="none">
          {tapHearts.map((heart) => (
            <Animated.View
              key={heart.id}
              style={{
                position: 'absolute',
                left: heart.x - 18,
                top: heart.y - 18,
                opacity: heart.anim.interpolate({
                  inputRange: [0, 0.7, 1],
                  outputRange: [1, 0.92, 0],
                }),
                transform: [
                  { rotate: heart.tiltDeg },
                  {
                    translateY: heart.anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -110],
                    }),
                  },
                  {
                    scale: heart.anim.interpolate({
                      inputRange: [0, 0.2, 1],
                      outputRange: [0.45, 1.28, 0.96],
                    }),
                  },
                ],
              }}
            >
              <Ionicons name="heart" size={36} color="#F43F5E" />
            </Animated.View>
          ))}
        </View>
      )}

      {/* CO-HOST INVITATION PROMPT */}
      {myGuestRecord?.status === 'invited' && !dismissedInvitePrompt && !hasEnded && (
        <View style={styles.modalOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.promptIconCircle}>
              <Ionicons name="videocam" size={26} color="#0F172A" />
            </View>
            <Text style={styles.promptTitle}>Co-Host Invitation</Text>
            <Text style={styles.promptSub}>
              {sanitizeDisplayName(liveStream.host_name, 'This seller')} invited you to join their live stream.
            </Text>
            <TouchableOpacity
              style={styles.promptPrimaryBtn}
              onPress={() => void handleAcceptCoHostInvite(true)}
            >
              <Text style={styles.promptPrimaryText}>Join with Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.promptSecondaryBtn}
              onPress={() => void handleAcceptCoHostInvite(false)}
            >
              <Text style={styles.promptSecondaryText}>Audio Only</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.promptDismissBtn}
              onPress={() => void handleDeclineInvite()}
            >
              <Text style={styles.promptDismissText}>Decline</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* SAFETY OPTIONS MENU (REPORT / BLOCK) */}
      {showSafetyMenu && !hasEnded && (
        <View style={styles.modalOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Live Options</Text>
            <Text style={styles.promptSub}>
              Keep NIA safe by reporting abusive broadcasts or blocking this host.
            </Text>
            <TouchableOpacity
              style={styles.promptPrimaryBtn}
              onPress={() => {
                triggerHaptic();
                setShowSafetyMenu(false);
                setSelectedReportReason('');
                setReportDetails('');
                setShowReportLiveModal(true);
              }}
              activeOpacity={0.86}
            >
              <Text style={styles.promptPrimaryText}>Report Live</Text>
            </TouchableOpacity>
            {Boolean(currentSeller?.id) && (
              <TouchableOpacity
                style={[styles.promptSecondaryBtn, { borderColor: '#DC2626' }]}
                onPress={() => {
                  triggerHaptic();
                  setShowSafetyMenu(false);
                  setShowBlockConfirm(true);
                }}
                activeOpacity={0.86}
              >
                <Text style={[styles.promptSecondaryText, { color: '#DC2626' }]}>
                  Block {sanitizeDisplayName(liveStream.host_name, 'Host')}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.promptDismissBtn}
              onPress={() => setShowSafetyMenu(false)}
            >
              <Text style={styles.promptDismissText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* REPORT LIVE MODAL */}
      {showReportLiveModal && (
        <View style={styles.modalOverlay}>
          <View style={[styles.promptCard, { maxWidth: 340, alignItems: 'stretch' }]}>
            <Text style={styles.promptTitle}>Report Live Stream</Text>
            <Text style={[styles.promptSub, { marginBottom: 12 }]}>
              Select a reason why you are reporting this broadcast:
            </Text>
            <ScrollView style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
              {LIVE_REPORT_REASONS.map((reason) => {
                const selected = selectedReportReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    style={[
                      styles.reportReasonRow,
                      selected && styles.reportReasonRowActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedReportReason(reason);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.reportReasonText,
                        selected && styles.reportReasonTextActive,
                      ]}
                    >
                      {reason}
                    </Text>
                    {selected && (
                      <Ionicons name="checkmark-circle" size={18} color="#0F172A" />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput
              style={styles.reportDetailsInput}
              placeholder="Optional details (what happened?)"
              placeholderTextColor="#94A3B8"
              value={reportDetails}
              onChangeText={setReportDetails}
              multiline
              maxLength={300}
            />
            <TouchableOpacity
              style={[
                styles.promptPrimaryBtn,
                (!selectedReportReason || isSubmittingReport) && { opacity: 0.45 },
              ]}
              onPress={() => void handleSubmitLiveReport()}
              disabled={!selectedReportReason || isSubmittingReport}
              activeOpacity={0.86}
            >
              <Text style={styles.promptPrimaryText}>
                {isSubmittingReport ? 'Submitting...' : 'Submit Report'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.promptDismissBtn}
              onPress={() => {
                if (!isSubmittingReport) setShowReportLiveModal(false);
              }}
            >
              <Text style={styles.promptDismissText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* BLOCK HOST CONFIRMATION */}
      {showBlockConfirm && (
        <View style={styles.modalOverlay}>
          <View style={styles.promptCard}>
            <View style={[styles.promptIconCircle, { backgroundColor: '#FEE2E2' }]}>
              <Ionicons name="ban" size={26} color="#DC2626" />
            </View>
            <Text style={styles.promptTitle}>
              Block {sanitizeDisplayName(liveStream.host_name, 'this seller')}?
            </Text>
            <Text style={styles.promptSub}>
              You will leave this live stream and will no longer see their listings, stories, or live broadcasts.
            </Text>
            <TouchableOpacity
              style={[
                styles.promptPrimaryBtn,
                { backgroundColor: '#DC2626' },
                isBlockingHost && { opacity: 0.6 },
              ]}
              onPress={() => void handleConfirmBlockHost()}
              disabled={isBlockingHost}
              activeOpacity={0.86}
            >
              <Text style={styles.promptPrimaryText}>
                {isBlockingHost ? 'Blocking...' : 'Block'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.promptDismissBtn}
              onPress={() => {
                if (!isBlockingHost) setShowBlockConfirm(false);
              }}
            >
              <Text style={styles.promptDismissText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* INLINE LIVE CHECKOUT, WINNER CONFIRM, PHONE GATE & CUSTOM BID */}
      <LiveInlineOrderSheet
        mode={inlineSheetMode}
        auction={activeAuction}
        defaultName={sanitizeDisplayName(currentSeller?.full_name, '')}
        defaultPhone={resolvedBuyerPhone}
        defaultLocation={currentSeller?.location || ''}
        submitting={isSubmittingInline || isPlacingBid}
        onClose={() => setInlineSheetMode(null)}
        onSubmitBuyNow={(payload) => void handleSubmitBuyNow(payload)}
        onSubmitWinnerConfirm={(payload) => void handleSubmitWinnerConfirm(payload)}
        onSubmitPhoneGate={(phone) => void handleSubmitPhoneGate(phone)}
        onSubmitCustomBid={(amount) => void executeLiveBid(amount)}
      />

      {/* ENDED STREAM OVERLAY */}
      {hasEnded && (
        <View style={styles.modalOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Live Stream Ended</Text>
            <Text style={styles.promptSub}>
              {sanitizeDisplayName(liveStream.host_name, 'This seller')} has finished their live shopping session.
            </Text>
            <TouchableOpacity
              style={styles.promptPrimaryBtn}
              onPress={() => {
                triggerHaptic();
                onClose();
              }}
              activeOpacity={0.86}
            >
              <Text style={styles.promptPrimaryText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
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
    zIndex: 255,
    elevation: 255,
    backgroundColor: '#000000',
  },
  videoLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  previewBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBackdropImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.5,
  },
  previewDarkTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  previewCenterStage: {
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  previewAvatarRing: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 2.5,
    borderColor: '#EF4444',
    padding: 3,
    marginBottom: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewAvatarImg: {
    width: 82,
    height: 82,
    borderRadius: 41,
  },
  previewHostTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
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
    gap: 8,
    zIndex: 12,
  },
  hostPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderRadius: 22,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 6,
    maxWidth: '60%',
  },
  hostIdentityTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hostAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  hostNameBlock: {
    flex: 1,
  },
  hostNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  hostName: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  verifiedBadge: {
    width: 13,
    height: 13,
  },
  followBtn: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    marginLeft: 6,
  },
  followBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EF4444',
    paddingHorizontal: 9,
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
    fontSize: 11,
    fontWeight: '800',
  },
  viewerCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
  },
  viewerCountText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightRailHost: {
    position: 'absolute',
    right: 12,
    zIndex: 18,
  },
  tapToLikeBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  tapHeartsOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 35,
  },
  likeCommentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  liveToastPill: {
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    marginBottom: 8,
  },
  liveToastText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  waitingShoppingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 8,
  },
  waitingShoppingText: {
    fontSize: 12,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.92)',
  },
  localCoHostPreviewBox: {
    position: 'absolute',
    right: 12,
    bottom: 240,
    width: 66,
    height: 86,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    zIndex: 14,
  },
  localCoHostPreviewCam: {
    width: 66,
    height: 86,
  },
  bottomContainer: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: 10,
    zIndex: 12,
  },
  heartsLayer: {
    position: 'absolute',
    right: 0,
    bottom: 56,
    width: 80,
    height: 200,
  },
  commentsBox: {
    maxHeight: Math.round(SCREEN_HEIGHT * 0.44),
    maxWidth: '76%',
  },
  commentRow: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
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
    color: 'rgba(255,255,255,0.92)',
    fontSize: 13,
    lineHeight: 18,
  },
  joinCommentText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12.5,
  },
  coHostBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  coHostCtrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  coHostCtrlBtnOff: {
    backgroundColor: 'rgba(220, 38, 38, 0.82)',
    borderColor: '#EF4444',
  },
  coHostCtrlText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  coHostLeaveBtn: {
    marginLeft: 'auto',
    backgroundColor: '#EF4444',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  coHostLeaveText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  pinnedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 14,
    padding: 10,
  },
  pinnedThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    marginRight: 10,
  },
  pinnedThumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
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
    marginTop: 2,
  },
  pinnedViewBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
  },
  pinnedViewBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  chatInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 14,
    height: 44,
  },
  chatInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
  },
  sendBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  heartBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    zIndex: 40,
  },
  promptCard: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 22,
    alignItems: 'center',
  },
  promptIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  promptTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 6,
    textAlign: 'center',
  },
  promptSub: {
    fontSize: 13.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 18,
  },
  promptPrimaryBtn: {
    width: '100%',
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  promptPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  promptSecondaryBtn: {
    width: '100%',
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  promptSecondaryText: {
    color: '#0F172A',
    fontSize: 14.5,
    fontWeight: '700',
  },
  promptDismissBtn: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptDismissText: {
    color: '#64748B',
    fontSize: 13.5,
    fontWeight: '600',
  },
  reportReasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  reportReasonRowActive: {
    borderColor: '#0F172A',
    backgroundColor: '#F1F5F9',
  },
  reportReasonText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#334155',
    flex: 1,
    marginRight: 8,
  },
  reportReasonTextActive: {
    color: '#0F172A',
    fontWeight: '700',
  },
  reportDetailsInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
    minHeight: 56,
    maxHeight: 90,
    textAlignVertical: 'top',
    marginTop: 4,
    marginBottom: 14,
  },
});
