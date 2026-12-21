import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Pressable,
  ScrollView,
  TextInput,
  Dimensions,
  Platform,
  Alert,
  Share,
  Linking,
  ActivityIndicator,
  Animated,
  Easing,
  BackHandler,
  PanResponder,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import * as MediaLibrary from "expo-media-library";
import * as ImageManipulator from "expo-image-manipulator";
import { supabase } from "../../lib/core/supabase";
import { trackListingEvent } from "../../lib/commerce/analyticsService";
import {
  getBuyerOrderStatus,
  hydrateBuyerOrders,
  OrderStatus,
  setLocalBuyerOrderStatus,
  subscribeBuyerOrderStatuses,
} from "../../lib/commerce/orderStatusStore";
import { sendPushNotification } from "../../lib/notifications/pushService";
import { SkeletonImage } from "../common/SkeletonImage";
import { CenteredConfirmDialog } from "../common/CenteredConfirmDialog";
import { CenteredSuccessHud } from "../common/CenteredSuccessHud";
import { StoryVideoLayer } from "../feed/StoryVideoLayer";
import { DefaultUserAvatar } from "../common/DefaultUserAvatar";
import { ListingDetailSkeleton } from "../skeletons/ListingDetailSkeleton";
import { MusicTrack } from "../../lib/media/musicService";
import { useAudioPlayer } from "../../hooks/useAudioPlayer";
import { EditListingModal, EditListingPayload } from "./EditListingModal";
import { CreateStoryModal } from "../feed/CreateStoryModal";
import { StoryItem } from "../feed/StoryViewerModal";
import { PublicProfileModal } from "../profile/PublicProfileModal";
import { useTheme, ThemeColors } from "../../lib/core/themeContext";
import { sanitizeDisplayName, sanitizeListingTitle, sanitizeListingText } from "../../lib/core/textNormalize";
import { POST_TYPOGRAPHY } from "../../lib/core/typography";
import { useVoiceCall, VoiceCallModalPortal } from "../../lib/calls/voiceCallContext";
import { CallOptionsSheet } from "../calls/CallOptionsSheet";
import { OnlineDot } from "../common/OnlineDot";
import { useUserPresence } from "../../lib/presence/presenceContext";
import {
  MEDIA_MAX_VIDEO_RATIO,
  clampMediaRatio,
  getCachedMediaRatio,
  setCachedMediaRatio,
  getListingStoredMediaRatio,
  getListingPrimaryMediaKey,
  backfillListingMediaRatio,
} from "../../lib/media/mediaRatioCache";
import {
  REPORT_REASONS,
  RATING_TAG_OPTIONS,
  RATING_LABELS,
  SellerProfile,
} from "../../types/marketplace";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");
const DETAIL_MAX_PHOTO_HEIGHT = Math.round(SCREEN_HEIGHT * 0.60);
const DETAIL_MAX_VIDEO_HEIGHT = Math.round(SCREEN_HEIGHT * 0.64);
const listingReviewsCache = new Map<string, any[]>();

const normalizePhoneKey = (phone?: string | null): string => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
};

const RATING_TAG_SET = new Set(
  RATING_TAG_OPTIONS.map((t) => String(t).toLowerCase().trim())
);

const parseReviewTagsAndBody = (
  rawComment?: string | null,
  existingTags?: any
): { tags: string[]; body: string } => {
  if (Array.isArray(existingTags) && existingTags.length > 0) {
    return {
      tags: existingTags.map((t) => String(t).trim()).filter(Boolean),
      body: String(rawComment || "").trim(),
    };
  }
  const text = String(rawComment || "").trim();
  if (!text) return { tags: [], body: "" };

  const lines = text.split("\n");
  const firstLineParts = lines[0]
    .split("·")
    .map((p) => p.trim())
    .filter(Boolean);

  if (
    firstLineParts.length > 0 &&
    firstLineParts.every((p) => RATING_TAG_SET.has(p.toLowerCase()))
  ) {
    return {
      tags: firstLineParts,
      body: lines.slice(1).join("\n").trim(),
    };
  }

  return { tags: [], body: text };
};

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => Haptics.impactAsync(style);

const formatTzs = (amount: number | string | undefined | null) => {
  if (amount === undefined || amount === null) return "TZS 0";
  const num = typeof amount === "number" ? amount : parseInt(String(amount).replace(/[^0-9]/g, ""), 10);
  if (isNaN(num)) return "TZS 0";
  return `TZS ${num.toLocaleString("en-US")}`;
};

const formatLocation = (loc: string | null | undefined) => {
  if (!loc) return "Dar es Salaam, Tanzania";
  const parts = loc.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length > 2) {
    return parts.slice(0, 2).join(", ");
  }
  return loc;
};

const ORDER_PICKUP_QUICK_NOTES = [
  "Need today",
  "Call before coming",
  "Pay on pickup",
] as const;

const ORDER_DELIVERY_QUICK_NOTES = [
  "Need today",
  "Call before coming",
  "Cash on delivery",
] as const;

interface ListingDetailModalProps {
  visible: boolean;
  listing: any | null;
  onClose: () => void;
  currentSeller: SellerProfile | null;
  isListingBoostActive?: (listing: any) => boolean;
  onEditPress?: (listing: any) => void;
  savedListingIds?: string[];
  onToggleSave?: (listingId: string) => void;
  followedSellerIds?: string[];
  onToggleFollow?: (sellerId: string, sellerName?: string) => void;
  inline?: boolean;
  // In-flow overlay support (keeps ListingDetailModal open underneath with zero flicker)
  isSavingEdit?: boolean;
  onSaveEdit?: (listing: any, payload: EditListingPayload) => Promise<boolean> | void;
  onDeleteListing?: (listing: any) => Promise<void> | void;
  onChangeStatus?: (listing: any, status: 'active' | 'sold') => Promise<boolean> | void;
  onSellerPress?: (seller: any) => void;
  onPublishStory?: (story: StoryItem) => void;
  myListings?: any[];
  allListings?: any[];
}

export const ListingDetailModal: React.FC<ListingDetailModalProps> = ({
  visible,
  listing: activeDetailListing,
  onClose,
  currentSeller,
  isListingBoostActive = (l) => Boolean(l?.is_boosted),
  onEditPress,
  savedListingIds = [],
  onToggleSave,
  followedSellerIds = [],
  onToggleFollow,
  inline = false,
  isSavingEdit = false,
  onSaveEdit,
  onDeleteListing,
  onChangeStatus,
  onSellerPress,
  onPublishStory,
  myListings = [],
  allListings = [],
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // In-flow stacked overlays: never cut off & reopen — always layer smoothly on top
  const [showInlineEdit, setShowInlineEdit] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showDeletePostConfirm, setShowDeletePostConfirm] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isDeletingPost, setIsDeletingPost] = useState(false);
  const [localStatusOverride, setLocalStatusOverride] = useState<'active' | 'sold' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isDownloadingImage, setIsDownloadingImage] = useState(false);
  const [downloadedImage, setDownloadedImage] = useState(false);
  const [showInlineAddToStory, setShowInlineAddToStory] = useState(false);
  const [inlineSellerProfile, setInlineSellerProfile] = useState<any | null>(null);
  const [stackedDetailListing, setStackedDetailListing] = useState<any | null>(null);
  const detailScrollRef = useRef<any>(null);

  // Internal state
  const [detailActiveImageIndex, setDetailActiveImageIndex] = useState(0);
  const [isTaxonomyExpanded, setIsTaxonomyExpanded] = useState(false);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [detailActiveTab, setDetailActiveTab] = useState<"details" | "reviews">("details");
  const [isScrolledPastHero, setIsScrolledPastHero] = useState(false);
  const [isDetailVideoPaused, setIsDetailVideoPaused] = useState(false);
  const [isDetailVideoScrolledOut, setIsDetailVideoScrolledOut] = useState(false);
  const [isFullscreenVideoOpen, setIsFullscreenVideoOpen] = useState(false);

  const detailIsVideo = Boolean(
    activeDetailListing?.media_type === 'video' && activeDetailListing?.video_url
  );
  const detailPrimaryMediaKey = getListingPrimaryMediaKey(activeDetailListing);
  const detailStoredDbRatio = getListingStoredMediaRatio(activeDetailListing);
  const detailCachedRatio = getCachedMediaRatio(detailPrimaryMediaKey);

  const [resolvedDetailRatio, setResolvedDetailRatio] = useState<{ key: string; ratio: number } | null>(null);
  const activeResolvedDetailRatio =
    resolvedDetailRatio && resolvedDetailRatio.key === detailPrimaryMediaKey
      ? resolvedDetailRatio.ratio
      : null;

  const detailMediaRatio =
    detailStoredDbRatio ??
    detailCachedRatio ??
    activeResolvedDetailRatio ??
    (detailIsVideo ? MEDIA_MAX_VIDEO_RATIO : 1.0);

  const handleDetailMediaDimensions = useCallback(
    (w: number, h: number) => {
      const clamped = clampMediaRatio(w, h, detailIsVideo);
      if (clamped == null) return;
      if (detailPrimaryMediaKey) {
        setCachedMediaRatio(detailPrimaryMediaKey, clamped);
        setResolvedDetailRatio((prev) =>
          prev && prev.key === detailPrimaryMediaKey && Math.abs(prev.ratio - clamped) <= 0.015
            ? prev
            : { key: detailPrimaryMediaKey, ratio: clamped }
        );
      }
      if (detailStoredDbRatio == null && activeDetailListing?.id) {
        backfillListingMediaRatio(activeDetailListing.id, clamped);
      }
    },
    [detailPrimaryMediaKey, detailIsVideo, detailStoredDbRatio, activeDetailListing?.id]
  );

  // Reviews state
  const [sellerReviews, setSellerReviews] = useState<any[]>([]);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [hasReportedThisListing, setHasReportedThisListing] = useState(false);
  const allListingsRef = useRef<any[]>(allListings);
  allListingsRef.current = allListings;

  // Point 4: Screen Continuity - Shared Global Audio Controller
  const { trackId: playingTrackId, isPlaying, isMuted, toggleMute, setActivePost } = useAudioPlayer();

  const isDetailMusicPlaying = Boolean(
    !isMuted &&
    isPlaying &&
    activeDetailListing &&
    (playingTrackId === String(activeDetailListing.id) || playingTrackId === `feed_${activeDetailListing.id}`)
  );

  useEffect(() => {
    if (!visible || !activeDetailListing) {
      return;
    }
    const track =
      activeDetailListing.music_track ||
      activeDetailListing.attributes?.music_track ||
      (activeDetailListing.music_url
        ? {
            id: String(activeDetailListing.id),
            title: activeDetailListing.music_title || 'Soundtrack',
            artist: activeDetailListing.music_artist || 'Artist',
            previewUrl: activeDetailListing.music_url,
            artwork: activeDetailListing.music_cover || '',
            startTimeSec: activeDetailListing.music_start_time || 0,
          }
        : null);

    if (track?.previewUrl) {
      setActivePost({
        id: String(activeDetailListing.id),
        url: track.previewUrl,
        startTimeSec: track.startTimeSec || 0,
        title: track.title,
        artist: track.artist,
      });
    } else if (activeDetailListing.media_type === 'video' && activeDetailListing.video_url) {
      setActivePost(null);
    }
  }, [visible, activeDetailListing?.id, setActivePost]);

  const handleToggleDetailSpeaker = () => {
    triggerHaptic();
    toggleMute();
  };

  // Report modal state
  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  // Rating modal state
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [selectedRating, setSelectedRating] = useState(0);
  const [selectedRatingTags, setSelectedRatingTags] = useState<string[]>([]);
  const [ratingReview, setRatingReview] = useState("");
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  const { activeCall, startInAppCall } = useVoiceCall();
  const sellerPresence = useUserPresence(
    visible && activeDetailListing
      ? String(activeDetailListing.seller_id || activeDetailListing.sellers?.id || '')
      : null,
    {
      lastSeenAt: activeDetailListing?.sellers?.last_seen_at,
      showOnlineStatus: activeDetailListing?.sellers?.show_online_status,
    }
  );
  const [showCallSheet, setShowCallSheet] = useState(false);

  // Order full-page checkout & button reaction state
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [isOrderSheetMounted, setIsOrderSheetMounted] = useState(false);
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [orderFulfillment, setOrderFulfillment] = useState<'delivery' | 'pickup'>('pickup');
  const [isEditingOrderContact, setIsEditingOrderContact] = useState(false);
  const [selectedOrderQuickNotes, setSelectedOrderQuickNotes] = useState<string[]>([]);
  const [orderedVersion, setOrderedVersion] = useState(0);
  const [orderBuyerName, setOrderBuyerName] = useState("");
  const [orderBuyerPhone, setOrderBuyerPhone] = useState("");
  const [orderLocation, setOrderLocation] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const isSubmittingOrderRef = useRef(false);
  isSubmittingOrderRef.current = isSubmittingOrder;
  const orderSheetAnim = useRef(new Animated.Value(0)).current;
  const orderBtnScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    return subscribeBuyerOrderStatuses(() => {
      setOrderedVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    if (visible && currentSeller?.id) {
      void hydrateBuyerOrders(String(currentSeller.id));
    }
  }, [visible, currentSeller?.id]);

  const currentOrderStatus: OrderStatus | null = useMemo(
    () => getBuyerOrderStatus(currentSeller?.id, activeDetailListing?.id),
    [currentSeller?.id, activeDetailListing?.id, orderedVersion]
  );
  const isOrderPending = currentOrderStatus === "pending";
  const isOrderConfirmed = currentOrderStatus === "confirmed";
  const hasActiveOrderBadge = isOrderPending || isOrderConfirmed;

  const rawOrderPrice = activeDetailListing?.price_tzs ?? activeDetailListing?.price ?? 0;
  const orderUnitPriceNum =
    typeof rawOrderPrice === "number"
      ? rawOrderPrice
      : parseInt(String(rawOrderPrice).replace(/[^0-9]/g, ""), 10) || 0;
  const orderTotalPriceNum = orderUnitPriceNum > 0 ? orderUnitPriceNum * orderQuantity : 0;

  // Centered auto-dismissing success HUD state
  const [successHud, setSuccessHud] = useState<{
    title: string;
    subtitle: string;
    iconName: keyof typeof Ionicons.glyphMap;
    iconColor: string;
    iconBgColor: string;
  } | null>(null);
  const successHudDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSuccessHud = useCallback(
    (payload: {
      title: string;
      subtitle: string;
      iconName: keyof typeof Ionicons.glyphMap;
      iconColor: string;
      iconBgColor: string;
    }) => {
      if (successHudDelayRef.current) {
        clearTimeout(successHudDelayRef.current);
      }
      successHudDelayRef.current = setTimeout(() => {
        successHudDelayRef.current = null;
        setSuccessHud(payload);
      }, 180);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (successHudDelayRef.current) {
        clearTimeout(successHudDelayRef.current);
        successHudDelayRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (activeDetailListing) {
      setDetailActiveImageIndex(0);
      setIsTaxonomyExpanded(false);
      setIsDescriptionExpanded(false);
      setDetailActiveTab("details");
      setShowAllReviews(false);
      setHasReportedThisListing(false);
      setIsDetailVideoPaused(false);
      setIsDetailVideoScrolledOut(false);
      setIsScrolledPastHero(false);
      setIsFullscreenVideoOpen(false);
      setShowMoreSheet(false);
      setShowDeletePostConfirm(false);
      setLocalStatusOverride(null);
      setIsUpdatingStatus(false);
      setIsDeletingPost(false);
      setShowOrderModal(false);
      setIsOrderSheetMounted(false);
      setShowCallSheet(false);
      orderSheetAnim.stopAnimation();
      orderSheetAnim.setValue(0);
      if (successHudDelayRef.current) {
        clearTimeout(successHudDelayRef.current);
        successHudDelayRef.current = null;
      }
      setSuccessHud(null);
    }
  }, [activeDetailListing?.id, visible]);

  // Fetch public reviews for this listing from public.seller_reviews & resolve reviewer avatars
  useEffect(() => {
    if (!visible || !activeDetailListing?.id) return;
    let isMounted = true;
    const listingKey = String(activeDetailListing.id);
    setSellerReviews(listingReviewsCache.get(listingKey) || []);

    const loadReviews = async () => {
      try {
        const { data, error } = await supabase
          .from("seller_reviews")
          .select("*")
          .eq("listing_id", listingKey)
          .order("created_at", { ascending: false })
          .limit(30);

        if (error || !Array.isArray(data)) return;

        // Build local avatar map by phone key & normalized name
        const avatarByPhone = new Map<string, string>();
        const addSellerToMap = (s: any) => {
          if (!s?.avatar_url) return;
          const p1 = normalizePhoneKey(s.phone);
          const p2 = normalizePhoneKey(s.whatsapp_phone);
          if (p1) avatarByPhone.set(p1, s.avatar_url);
          if (p2) avatarByPhone.set(p2, s.avatar_url);
        };
        if (currentSeller) addSellerToMap(currentSeller);
        allListingsRef.current.forEach((l) => addSellerToMap(l?.sellers));

        // Fetch any missing reviewer avatars by last-9 phone digits
        const unresolvedKeys = Array.from(
          new Set(
            data
              .map((r: any) => normalizePhoneKey(r.reviewer_phone))
              .filter((k: string) => k.length >= 9 && !avatarByPhone.has(k))
          )
        ).slice(0, 15);

        if (unresolvedKeys.length > 0) {
          try {
            const orFilter = unresolvedKeys
              .map((k) => `phone.ilike.%${k}%,whatsapp_phone.ilike.%${k}%`)
              .join(",");
            const { data: matchedSellers } = await supabase
              .from("sellers")
              .select("avatar_url, phone, whatsapp_phone")
              .or(orFilter)
              .limit(30);
            if (Array.isArray(matchedSellers)) {
              matchedSellers.forEach(addSellerToMap);
            }
          } catch {}
        }

        const enriched = data.map((r: any) => {
          const pKey = normalizePhoneKey(r.reviewer_phone);
          const resolvedAvatar =
            r.reviewer_avatar || (pKey ? avatarByPhone.get(pKey) : null) || null;
          return {
            ...r,
            _avatarUrl: resolvedAvatar,
          };
        });

        if (isMounted) {
          listingReviewsCache.set(listingKey, enriched);
          setSellerReviews(enriched);
        }
      } catch {}
    };

    loadReviews();
    return () => {
      isMounted = false;
    };
  }, [visible, activeDetailListing?.id, currentSeller?.id, currentSeller?.avatar_url]);

  const handleDetailImageScroll = (e: any) => {
    const contentOffsetX = e.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffsetX / SCREEN_WIDTH);
    if (index !== detailActiveImageIndex && index >= 0) {
      setDetailActiveImageIndex(index);
    }
  };

  const handleToggleSaveListing = () => {
    if (!activeDetailListing) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    onToggleSave?.(String(activeDetailListing.id));
  };

  const handleDetailCall = () => {
    if (!activeDetailListing) return;
    triggerHaptic();
    setShowCallSheet(true);
  };

  const handleDirectPhoneCall = () => {
    if (!activeDetailListing) return;
    const seller = activeDetailListing.sellers || {};
    const phone = seller.phone || seller.whatsapp_phone;
    if (!phone) {
      Alert.alert("Contact Seller", "Phone number not available for this seller.");
      return;
    }
    triggerHaptic();
    try {
      supabase
        .from("listings")
        .update({ calls_count: (activeDetailListing.calls_count || 0) + 1 })
        .eq("id", activeDetailListing.id)
        .then(() => {});
    } catch {}
    Linking.openURL(`tel:${phone}`);
  };

  const handleOpenOrderModal = () => {
    if (!activeDetailListing) return;
    triggerHaptic();
    const prefilledPhone = currentSeller?.phone || currentSeller?.whatsapp_phone || "";
    setOrderBuyerName(currentSeller?.full_name || "");
    setOrderBuyerPhone(prefilledPhone);
    setOrderLocation(currentSeller?.location || "");
    setOrderQuantity(1);
    setOrderFulfillment("pickup");
    setSelectedOrderQuickNotes([]);
    setOrderNotes("");
    setIsEditingOrderContact(!prefilledPhone.trim());
    setIsOrderSheetMounted(true);
    setShowOrderModal(true);
    orderSheetAnim.stopAnimation();
    orderSheetAnim.setValue(0);
    Animated.timing(orderSheetAnim, {
      toValue: 1,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const handleCloseOrderModal = useCallback(
    (skipHaptic = false) => {
      if (isSubmittingOrder) return;
      if (!skipHaptic) triggerHaptic();
      orderSheetAnim.stopAnimation();
      Animated.timing(orderSheetAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setShowOrderModal(false);
          setIsOrderSheetMounted(false);
        }
      });
    },
    [isSubmittingOrder, orderSheetAnim]
  );

  const handleSelectOrderFulfillment = (mode: "pickup" | "delivery") => {
    if (mode === orderFulfillment) return;
    triggerHaptic();
    setOrderFulfillment(mode);
    setSelectedOrderQuickNotes((prev) =>
      prev.filter((chip) =>
        mode === "pickup" ? chip !== "Cash on delivery" : chip !== "Pay on pickup"
      )
    );
  };

  const orderEdgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !isSubmittingOrderRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(0, Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH));
        orderSheetAnim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          triggerHaptic();
          Animated.timing(orderSheetAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setShowOrderModal(false);
              setIsOrderSheetMounted(false);
            }
          });
        } else {
          Animated.timing(orderSheetAnim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(orderSheetAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  useEffect(() => {
    if (!visible) {
      setShowOrderModal(false);
      setIsOrderSheetMounted(false);
      setShowCallSheet(false);
      orderSheetAnim.stopAnimation();
      orderSheetAnim.setValue(0);
    }
  }, [visible, orderSheetAnim]);

  useEffect(() => {
    if (!showOrderModal) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleCloseOrderModal();
      return true;
    });
    return () => sub.remove();
  }, [showOrderModal, handleCloseOrderModal]);

  const handleToggleOrderQuickNote = (chip: string) => {
    triggerHaptic();
    setSelectedOrderQuickNotes((prev) =>
      prev.includes(chip) ? prev.filter((item) => item !== chip) : [...prev, chip]
    );
  };

  const handleAdjustOrderQuantity = (delta: number) => {
    setOrderQuantity((prev) => {
      const next = Math.max(1, Math.min(99, prev + delta));
      if (next !== prev) triggerHaptic();
      return next;
    });
  };

  const handleOrderBtnPressIn = () => {
    Animated.spring(orderBtnScale, {
      toValue: 0.96,
      useNativeDriver: true,
      speed: 50,
      bounciness: 4,
    }).start();
  };

  const handleOrderBtnPressOut = () => {
    Animated.spring(orderBtnScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 35,
      bounciness: 6,
    }).start();
  };

  const handleSubmitOrder = async () => {
    if (!orderBuyerPhone.trim()) {
      setIsEditingOrderContact(true);
      Alert.alert("Phone Required", "Please enter your contact phone number so the seller can confirm your order.");
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingOrder(true);

    try {
      const listing = activeDetailListing;
      const targetSeller = listing.sellers || {};
      const targetSellerId = listing.seller_id || targetSeller.id;
      const totalPriceNum = orderUnitPriceNum > 0 ? orderUnitPriceNum * orderQuantity : null;
      const fulfillmentLabel =
        orderFulfillment === "pickup" ? "Pickup" : "Delivery";
      const resolvedLocation =
        orderFulfillment === "pickup"
          ? targetSeller.location
            ? `Pickup (${formatLocation(targetSeller.location)})`
            : "Pickup"
          : orderLocation.trim() || "Dar es Salaam";

      const cleanListingTitle = sanitizeListingTitle(listing.title, "Product Item");
      const orderPayload: any = {
        buyer_id: currentSeller?.id ? String(currentSeller.id) : null,
        buyer_phone: orderBuyerPhone.trim(),
        item_requested: cleanListingTitle,
        category: listing.category || "general",
        budget_tzs: totalPriceNum,
        location: resolvedLocation,
        status: "direct_order",
        order_status: "pending",
        source: "app-order",
        seller_id: targetSellerId || null,
        matched_listing_id: listing.id,
        matched_at: new Date().toISOString(),
        claimed_count: 1,
        max_claims: 1,
        claimed_seller_ids: targetSellerId ? [targetSellerId] : [],
        notes: [
          `Qty: ${orderQuantity}`,
          `Fulfillment: ${fulfillmentLabel}`,
          orderBuyerName.trim() ? `Buyer: ${orderBuyerName.trim()}` : "",
          selectedOrderQuickNotes.length > 0
            ? `Tags: ${selectedOrderQuickNotes.join(", ")}`
            : "",
          orderNotes.trim() ? `Notes: ${orderNotes.trim()}` : "",
        ].filter(Boolean).join(" | ") || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_at: new Date().toISOString(),
      };

      const { data: insertedOrder, error } = await supabase
        .from("buyer_leads")
        .insert([orderPayload])
        .select("id")
        .maybeSingle();
      if (error) throw error;

      const createdOrderId = insertedOrder?.id ? String(insertedOrder.id) : undefined;

      try {
        await supabase
          .from("listings")
          .update({ texts_count: (listing.texts_count || 0) + 1 })
          .eq("id", listing.id);
      } catch {}

      setLocalBuyerOrderStatus(
        currentSeller?.id,
        String(listing.id),
        "pending",
        createdOrderId
      );
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setOrderNotes("");
      setSelectedOrderQuickNotes([]);
      orderSheetAnim.stopAnimation();
      Animated.timing(orderSheetAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setShowOrderModal(false);
          setIsOrderSheetMounted(false);
        }
      });

      const sellerDisplayName = sanitizeDisplayName(targetSeller.full_name, "the seller");
      const qtySummary = orderQuantity > 1 ? `${orderQuantity}× ` : "";
      showSuccessHud({
        title: "Order Sent",
        subtitle:
          orderFulfillment === "pickup"
            ? `${qtySummary}Pickup order sent to ${sellerDisplayName}. They will contact you shortly.`
            : `${qtySummary}Delivery order sent to ${sellerDisplayName}. They will contact you shortly to confirm.`,
        iconName: "bag-check",
        iconColor: "#059669",
        iconBgColor: "rgba(5, 150, 105, 0.14)",
      });

      if (targetSellerId) {
        const buyerLabel = orderBuyerName.trim() || orderBuyerPhone.trim();
        const priceLabel = totalPriceNum ? `${totalPriceNum.toLocaleString()} TZS` : '';
        const coverImg =
          listing.thumbnail_url ||
          (Array.isArray(listing.images) && listing.images[0] ? listing.images[0] : listing.image_url) ||
          null;
        void sendPushNotification({
          recipientSellerId: String(targetSellerId),
          actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
          type: 'order',
          channelId: 'orders',
          title: 'New Direct Order!',
          body: `${buyerLabel} ordered ${orderQuantity > 1 ? `${orderQuantity}× ` : ''}"${sanitizeListingTitle(listing.title, 'your product')}"${priceLabel ? ` (${priceLabel})` : ''}.`,
          data: {
            route: 'notifications',
            orderId: createdOrderId,
            listingId: String(listing.id),
            listingTitle: sanitizeListingTitle(listing.title, 'Product Item'),
            listingImage: coverImg,
            actorAvatar: currentSeller?.avatar_url || null,
            buyerName: orderBuyerName.trim() || null,
            buyerPhone: orderBuyerPhone.trim() || null,
            priceTzs: totalPriceNum,
          },
        });
      }
    } catch (err: any) {
      console.error("Order submission error:", err);
      Alert.alert("Order Failed", err?.message || "Could not place order. Please try again or call the seller directly.");
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleDetailWhatsApp = () => {
    if (!activeDetailListing) return;
    const seller = activeDetailListing.sellers || {};
    const phone = seller.whatsapp_phone || seller.phone;
    if (!phone) {
      Alert.alert("WhatsApp Unavailable", "Seller has not connected a WhatsApp phone number.");
      return;
    }
    triggerHaptic();
    const cleanPhone = phone.replace(/[^0-9]/g, "");
    const sellerLabel = sanitizeDisplayName(seller.full_name, "");
    const titleLabel = sanitizeListingTitle(activeDetailListing.title, "Product Item");
    const message = `Habari ${sellerLabel}, nimeona tangazo lako la "${titleLabel}" (${formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)}) kwenye Nia.`;
    const whatsappUrl = `whatsapp://send?phone=${cleanPhone}&text=${encodeURIComponent(message)}`;
    Linking.openURL(whatsappUrl).catch(() => {
      Linking.openURL(`tel:${cleanPhone}`);
    });
  };

  const handleShareDetail = async () => {
    if (!activeDetailListing) return;
    triggerHaptic();
    const titleLabel = sanitizeListingTitle(activeDetailListing.title, "Product Item");
    try {
      await Share.share({
        message: `Check out ${titleLabel} for ${formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)} on Nia!\nhttps://nia.co.tz/p/${activeDetailListing.id}`,
      });
    } catch (e) {}
  };

  const handleOpenReportModal = () => {
    triggerHaptic();
    setSelectedReportReason("");
    setReportDetails("");
    setShowReportModal(true);
  };

  const handleCloseReportModal = () => {
    triggerHaptic();
    setShowReportModal(false);
    setSelectedReportReason("");
    setReportDetails("");
  };

  const handleSubmitReport = async () => {
    if (!selectedReportReason) {
      Alert.alert("Select Reason", "Please select a reason for reporting this product.");
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingReport(true);
    try {
      const listingId = activeDetailListing.id;
      const newReportsCount = (activeDetailListing.reports_count || 0) + 1;

      try {
        await supabase
          .from("listings")
          .update({
            reports_count: newReportsCount,
            updated_at: new Date().toISOString(),
          })
          .eq("id", listingId);
      } catch (err) {
        console.warn("Could not update reports_count:", err);
      }

      try {
        await supabase.from("listing_reports").insert({
          listing_id: listingId,
          seller_id: activeDetailListing.seller_id,
          reporter_id: currentSeller?.id || null,
          reason: selectedReportReason,
          details: reportDetails.trim() || null,
          created_at: new Date().toISOString(),
        });
      } catch {
        try {
          await supabase.from("reports").insert({
            listing_id: listingId,
            seller_id: activeDetailListing.seller_id,
            reason: selectedReportReason,
            details: reportDetails.trim() || null,
            created_at: new Date().toISOString(),
          });
        } catch {}
      }

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setHasReportedThisListing(true);
      setShowReportModal(false);
      setSelectedReportReason("");
      setReportDetails("");
      showSuccessHud({
        title: "Report Received",
        subtitle: "Thanks for helping keep Nia safe. Our team will review this listing shortly.",
        iconName: "shield-checkmark",
        iconColor: "#059669",
        iconBgColor: "rgba(5, 150, 105, 0.14)",
      });
    } catch (err: any) {
      Alert.alert("Submission Error", err?.message || "Could not submit report. Please try again.");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleOpenRatingModal = () => {
    triggerHaptic();
    setSelectedRating(0);
    setSelectedRatingTags([]);
    setRatingReview("");
    setShowRatingModal(true);
  };

  const handleCloseRatingModal = () => {
    triggerHaptic();
    setShowRatingModal(false);
    setSelectedRating(0);
    setSelectedRatingTags([]);
    setRatingReview("");
  };

  const handleToggleRatingTag = (tag: string) => {
    triggerHaptic();
    setSelectedRatingTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmitRating = async () => {
    if (!selectedRating) {
      Alert.alert("Select Rating", "Please tap on a star to select a rating score.");
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingRating(true);
    try {
      const sellerId = activeDetailListing.seller_id || activeDetailListing.sellers?.id;
      const listingId = String(activeDetailListing.id);
      if (!sellerId) {
        throw new Error("Missing seller information for this listing.");
      }

      const tagText = selectedRatingTags.length > 0 ? selectedRatingTags.join(" · ") : "";
      const noteText = ratingReview.trim();
      const combinedComment =
        tagText && noteText
          ? `${tagText}\n${noteText}`
          : noteText || tagText || null;

      const reviewerDisplayName = sanitizeDisplayName(
        currentSeller?.full_name,
        "Verified Buyer"
      );

      const insertPayload = {
        seller_id: sellerId,
        listing_id: listingId,
        rating: selectedRating,
        comment: combinedComment,
        reviewer_phone: currentSeller?.phone || currentSeller?.whatsapp_phone || null,
        reviewer_name: reviewerDisplayName,
      };

      const { data: savedRow, error: insertError } = await supabase
        .from("seller_reviews")
        .insert(insertPayload)
        .select("*")
        .maybeSingle();

      if (insertError) throw insertError;

      const newReviewObj = {
        ...(savedRow || {
          id: `review-${Date.now()}`,
          ...insertPayload,
          created_at: new Date().toISOString(),
        }),
        _avatarUrl: currentSeller?.avatar_url || null,
      };

      setSellerReviews((prev) => {
        const next = [newReviewObj, ...prev];
        listingReviewsCache.set(listingId, next);
        return next;
      });

      const submittedRating = selectedRating;
      const submittedNote = ratingReview.trim();
      const targetSellerName = sanitizeDisplayName(
        activeDetailListing.sellers?.full_name,
        "this seller"
      );

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setShowRatingModal(false);
      setSelectedRating(0);
      setSelectedRatingTags([]);
      setRatingReview("");
      showSuccessHud({
        title: "Review Posted",
        subtitle: `Thanks for rating ${targetSellerName}. Your review is now live.`,
        iconName: "star",
        iconColor: "#F59E0B",
        iconBgColor: "rgba(245, 158, 11, 0.14)",
      });

      if (sellerId) {
        const reviewerName = currentSeller?.full_name || 'A buyer';
        const coverImg =
          activeDetailListing.thumbnail_url ||
          (Array.isArray(activeDetailListing.images) && activeDetailListing.images[0]
            ? activeDetailListing.images[0]
            : activeDetailListing.image_url) ||
          null;
        void sendPushNotification({
          recipientSellerId: String(sellerId),
          actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
          type: 'review',
          channelId: 'social',
          title: `New ${submittedRating}★ Store Review`,
          body: submittedNote
            ? `${reviewerName}: "${submittedNote.slice(0, 90)}"`
            : tagText
            ? `${reviewerName}: "${tagText.slice(0, 90)}"`
            : `${reviewerName} rated your store ${submittedRating} stars.`,
          data: {
            route: 'listing',
            listingId: String(listingId),
            reviewId: savedRow?.id ? String(savedRow.id) : undefined,
            reviewComment: combinedComment,
            actorName: reviewerName,
            actorAvatar: currentSeller?.avatar_url || null,
            actorPhone: currentSeller?.phone || currentSeller?.whatsapp_phone || null,
            listingTitle: activeDetailListing.title || null,
            listingImage: coverImg,
            rating: submittedRating,
          },
        });
      }
    } catch (err: any) {
      Alert.alert("Rating Error", err?.message || "Could not submit rating. Please try again.");
    } finally {
      setIsSubmittingRating(false);
    }
  };

  if (!visible || !activeDetailListing) return null;

  const modalContent = activeDetailListing ? (() => {
          const seller = activeDetailListing.sellers || {
            id: activeDetailListing.seller_id,
            full_name: 'Nia Seller',
            avatar_url: null,
            is_verified: false,
            phone: '+255',
          };
          const isMyPost = seller.id === currentSeller?.id;
          const sellerLocation = formatLocation(seller.location || activeDetailListing.location);

          // Extract category taxonomy fields (brand, model, color, condition, storage, etc.)
          const getListingTaxonomyFields = (item: any) => {
            if (!item) return [];
            const fields: { label: string; value: string }[] = [];
            const addedKeys = new Set<string>();

            const addField = (label: string, val: any) => {
              if (val === null || val === undefined) return;
              const str = String(val).trim();
              if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return;
              const key = label.toLowerCase();
              if (addedKeys.has(key)) return;
              addedKeys.add(key);
              const formatted = /^[a-z]/.test(str)
                ? str.charAt(0).toUpperCase() + str.slice(1)
                : str;
              fields.push({ label, value: formatted });
            };

            // 1. Check raw JSON attributes or metadata if provided (skip internal & boolean flags)
            const HIDDEN_ATTR_KEYS = new Set([
              'music_track',
              'media_aspect_ratio',
              'media_width',
              'media_height',
              'is_negotiable',
              'price_type',
              'negotiable',
              'location',
              'condition',
              'category',
              'subcategory',
              'thumbnail_url',
              'video_url',
              'media_type',
            ]);
            const rawAttrs = item.attributes || item.metadata || item.details || {};
            if (typeof rawAttrs === 'object' && rawAttrs !== null && !Array.isArray(rawAttrs)) {
              Object.entries(rawAttrs).forEach(([k, v]) => {
                const lowerKey = k.toLowerCase();
                if (HIDDEN_ATTR_KEYS.has(lowerKey) || typeof v === 'object' || typeof v === 'boolean') {
                  return;
                }
                const strVal = String(v ?? '').trim().toLowerCase();
                if (strVal === 'true' || strVal === 'false') return;
                const formattedKey = k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                addField(formattedKey, v);
              });
            }

            // 2. Direct database columns
            if (item.brand) addField('Brand', item.brand);
            if (item.model) addField('Model', item.model);
            if (item.color) addField('Color', item.color);
            if (item.storage) addField('Storage', item.storage);
            if (item.ram) addField('RAM', item.ram);
            if (item.size) addField('Size', item.size);
            if (item.year) addField('Year', item.year);
            if (item.transmission) addField('Gearbox', item.transmission);

            return fields;
          };

          const taxonomyFields = getListingTaxonomyFields(activeDetailListing);
          const visibleTaxonomy = isTaxonomyExpanded ? taxonomyFields : taxonomyFields.slice(0, 6);
          const images: string[] =
            Array.isArray(activeDetailListing.images) && activeDetailListing.images.length > 0
              ? activeDetailListing.images
              : activeDetailListing.image_url
              ? [activeDetailListing.image_url]
              : [
                  'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp',
                ];

          const isSaved = savedListingIds.map(String).includes(String(activeDetailListing.id));
          const effectiveStatus: 'active' | 'sold' =
            localStatusOverride || (activeDetailListing.status === 'sold' ? 'sold' : 'active');
          const handleQuickAvailabilityChange = async (nextStatus: 'active' | 'sold') => {
            if (isUpdatingStatus || effectiveStatus === nextStatus) return;
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            setIsUpdatingStatus(true);
            setLocalStatusOverride(nextStatus);
            try {
              if (onChangeStatus) {
                const ok = await onChangeStatus(activeDetailListing, nextStatus);
                if (ok === false) {
                  setLocalStatusOverride(null);
                }
              } else {
                const { error } = await supabase
                  .from('listings')
                  .update({ status: nextStatus, updated_at: new Date().toISOString() })
                  .eq('id', activeDetailListing.id);
                if (error) throw error;
              }
            } catch (err: any) {
              setLocalStatusOverride(null);
              Alert.alert('Update Failed', err?.message || 'Could not update listing availability.');
            } finally {
              setIsUpdatingStatus(false);
            }
          };
          const isVideoListing = Boolean(
            activeDetailListing?.media_type === 'video' && activeDetailListing?.video_url
          );
          const maxDetailHeroHeight = isVideoListing
            ? DETAIL_MAX_VIDEO_HEIGHT
            : DETAIL_MAX_PHOTO_HEIGHT;
          const mediaHeroHeight = Math.min(
            Math.round(SCREEN_WIDTH * detailMediaRatio),
            maxDetailHeroHeight
          );
          const shouldPauseDetailVideo =
            !visible ||
            isDetailVideoPaused ||
            isDetailVideoScrolledOut ||
            showInlineEdit ||
            showInlineAddToStory ||
            Boolean(inlineSellerProfile) ||
            Boolean(stackedDetailListing);
          const shouldPauseFullscreenVideo =
            !visible ||
            isDetailVideoPaused ||
            showInlineEdit ||
            showInlineAddToStory ||
            Boolean(inlineSellerProfile) ||
            Boolean(stackedDetailListing);

          const musicTrack: MusicTrack | null =
            activeDetailListing.music_track ||
            activeDetailListing.attributes?.music_track ||
            (activeDetailListing.music_url
              ? {
                  id: `detail_track_${activeDetailListing.id}`,
                  title: activeDetailListing.music_title || 'Soundtrack',
                  artist: activeDetailListing.music_artist || 'Artist',
                  previewUrl: activeDetailListing.music_url,
                  artwork: activeDetailListing.music_cover || images[0],
                }
              : null);

          return (
            <View style={styles.detailContainer}>
              <StatusBar
                style={
                  isScrolledPastHero
                    ? colors.statusBar
                    : isVideoListing || isFullscreenVideoOpen
                    ? 'light'
                    : colors.statusBar
                }
              />

              {/* FIXED TOP BAR: transparent floating back button over hero, solid sticky header after scroll */}
              {isScrolledPastHero ? (
                <View
                  style={[
                    styles.detailStickyHeader,
                    {
                      paddingTop: insets.top,
                      height: insets.top + 50,
                    },
                  ]}
                >
                  <TouchableOpacity
                    style={styles.detailStickyBackBtn}
                    onPress={() => {
                      triggerHaptic();
                      onClose();
                    }}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Go back"
                  >
                    <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <View style={styles.detailStickyMeta}>
                    <Text style={styles.detailStickyTitle} numberOfLines={1}>
                      {sanitizeListingTitle(activeDetailListing.title, 'Product Item')}
                    </Text>
                  </View>
                  {!isMyPost && onToggleSave ? (
                    <TouchableOpacity
                      style={styles.detailStickyBackBtn}
                      onPress={handleToggleSaveListing}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel={isSaved ? 'Remove from saved' : 'Save listing'}
                    >
                      <Ionicons
                        name={isSaved ? 'bookmark' : 'bookmark-outline'}
                        size={21}
                        color={colors.textPrimary}
                      />
                    </TouchableOpacity>
                  ) : (
                    <View style={{ width: 36 }} />
                  )}
                </View>
              ) : (
                <View
                  style={[
                    styles.detailTopFloatingNav,
                    { top: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48) },
                  ]}
                  pointerEvents="box-none"
                >
                  <TouchableOpacity
                    style={styles.detailFloatingBtn}
                    onPress={() => {
                      triggerHaptic();
                      onClose();
                    }}
                    activeOpacity={0.8}
                    accessibilityLabel="Go back"
                  >
                    <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
                  </TouchableOpacity>
                  {!isMyPost && onToggleSave && (
                    <TouchableOpacity
                      style={styles.detailFloatingBtn}
                      onPress={handleToggleSaveListing}
                      activeOpacity={0.8}
                      accessibilityLabel={isSaved ? 'Remove from saved' : 'Save listing'}
                    >
                      <Ionicons
                        name={isSaved ? 'bookmark' : 'bookmark-outline'}
                        size={20}
                        color="#FFFFFF"
                      />
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* MAIN SCROLLABLE CONTENT */}
              <ScrollView
                ref={detailScrollRef}
                style={styles.detailScroll}
                contentContainerStyle={{ paddingBottom: 168 + insets.bottom }}
                showsVerticalScrollIndicator={false}
                bounces={true}
                scrollEventThrottle={16}
                onScroll={(e) => {
                  const y = e.nativeEvent.contentOffset.y;
                  const passedHero = y > Math.max(40, mediaHeroHeight - (insets.top + 52));
                  setIsScrolledPastHero((prev) => (prev !== passedHero ? passedHero : prev));
                  if (isVideoListing) {
                    const scrolledPast = y > mediaHeroHeight * 0.72;
                    setIsDetailVideoScrolledOut((prev) => (prev !== scrolledPast ? scrolledPast : prev));
                  }
                }}
              >
                {/* 1. TOP IMAGE / VIDEO PLAYER */}
                <View style={[styles.detailImageWrapper, { height: mediaHeroHeight }]}>
                  {isVideoListing ? (
                    <Pressable
                      style={{ width: SCREEN_WIDTH, height: mediaHeroHeight }}
                      onPress={() => {
                        triggerHaptic();
                        setIsDetailVideoPaused((p) => !p);
                      }}
                    >
                      {isFullscreenVideoOpen ? (
                        <Image
                          source={{ uri: activeDetailListing.thumbnail_url || images[0] }}
                          style={{ width: SCREEN_WIDTH, height: mediaHeroHeight, backgroundColor: '#000000' }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <StoryVideoLayer
                          uri={activeDetailListing.video_url}
                          posterUri={activeDetailListing.thumbnail_url || images[0]}
                          style={{ width: SCREEN_WIDTH, height: mediaHeroHeight }}
                          contentFit="cover"
                          surfaceType="textureView"
                          paused={shouldPauseDetailVideo}
                          muted={isMuted || Boolean(musicTrack?.previewUrl)}
                          loop={true}
                          onMediaDimensions={handleDetailMediaDimensions}
                        />
                      )}
                      {isDetailVideoPaused && (
                        <View style={styles.detailVideoPlayOverlay} pointerEvents="none">
                          <View style={styles.detailVideoPlayCircle}>
                            <Ionicons name="play" size={26} color="#FFFFFF" style={{ marginLeft: 3 }} />
                          </View>
                        </View>
                      )}
                    </Pressable>
                  ) : (
                    <ScrollView
                      horizontal
                      pagingEnabled
                      showsHorizontalScrollIndicator={false}
                      onScroll={handleDetailImageScroll}
                      scrollEventThrottle={16}
                      bounces={false}
                      style={{ width: SCREEN_WIDTH, height: mediaHeroHeight }}
                    >
                      {images.map((imgUri: string, idx: number) => (
                        <SkeletonImage
                          key={idx}
                          source={{ uri: imgUri }}
                          style={{ width: SCREEN_WIDTH, height: mediaHeroHeight }}
                          contentFit="cover"
                          onLoad={
                            idx === 0
                              ? (event) => {
                                  const w = event?.source?.width;
                                  const h = event?.source?.height;
                                  if (w && h) handleDetailMediaDimensions(w, h);
                                }
                              : undefined
                          }
                        />
                      ))}
                    </ScrollView>
                  )}

                  {/* Instagram-Style Image Counter (e.g. 1/3) scrolling with hero */}
                  {!isVideoListing && images.length > 1 && (
                    <View
                      style={[
                        styles.detailImageCounterBadge,
                        styles.detailImageCounterPos,
                        musicTrack ? { right: 58 } : null,
                      ]}
                    >
                      <Text style={styles.detailImageCounterText}>
                        {detailActiveImageIndex + 1}/{images.length}
                      </Text>
                    </View>
                  )}

                  {/* Bottom Left Expand + Bottom Right Mute for Video, or Bottom Right Speaker for Photo Music */}
                  {isVideoListing ? (
                    <>
                      <TouchableOpacity
                        style={[styles.detailVideoControlBtn, styles.detailVideoExpandPos]}
                        onPress={() => {
                          triggerHaptic();
                          setIsFullscreenVideoOpen(true);
                        }}
                        activeOpacity={0.8}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="expand-outline" size={16} color="#FFFFFF" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.detailVideoControlBtn, styles.detailVideoMutePos]}
                        onPress={handleToggleDetailSpeaker}
                        activeOpacity={0.8}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={isMuted ? 'volume-mute' : 'volume-high'}
                          size={16}
                          color="#FFFFFF"
                        />
                      </TouchableOpacity>
                    </>
                  ) : (
                    Boolean(musicTrack) && (
                      <TouchableOpacity
                        style={styles.detailFloatingSpeakerBtn}
                        onPress={handleToggleDetailSpeaker}
                        activeOpacity={0.8}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={isDetailMusicPlaying ? 'volume-high' : 'volume-mute'}
                          size={16}
                          color="#FFFFFF"
                        />
                      </TouchableOpacity>
                    )
                  )}
                </View>

                {/* 2. OVERLAPPING PRODUCT CARD SHEET */}
                <View style={styles.detailContentSheet}>
                  {/* Row 1: Clean Product Title */}
                  <View style={styles.detailTitleRow}>
                    <Text style={styles.detailProductTitle}>
                      {sanitizeListingTitle(activeDetailListing.title, 'Product Item')}
                    </Text>
                  </View>

                  {/* Row 2: Product Description (Directly beneath Title) */}
                  {(() => {
                    const cleanTitle = sanitizeListingTitle(activeDetailListing.title, 'Product Item');
                    const cleanDesc = sanitizeListingText(activeDetailListing.description);
                    const displayedDesc =
                      cleanDesc ||
                      `${cleanTitle}. Available now on Nia Rails marketplace. Contact seller directly for quick pickup and inspection.`;
                    const showMoreAvailable = (cleanDesc || cleanTitle).length > 95;
                    return (
                      <View style={styles.detailDescriptionRow}>
                        <Text
                          style={styles.detailDescriptionText}
                          numberOfLines={isDescriptionExpanded ? undefined : 3}
                        >
                          {displayedDesc}
                        </Text>
                        {showMoreAvailable && (
                          <TouchableOpacity
                            onPress={() => {
                              triggerHaptic();
                              setIsDescriptionExpanded((prev) => !prev);
                            }}
                            activeOpacity={0.7}
                            style={styles.detailShowMoreBtn}
                          >
                            <Text style={styles.detailShowMoreText}>
                              {isDescriptionExpanded ? 'Show less' : 'Show more'}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })()}

                  {/* Row 3: Unified Borderless 2-Column Specs (Value over Label) */}
                  {taxonomyFields.length > 0 && (
                    <View style={styles.detailDetailsSection}>
                      <View style={styles.detailTaxonomyGrid}>
                        {visibleTaxonomy.map((f, idx) => (
                          <View key={idx} style={styles.detailTaxonomyItem}>
                            <Text style={styles.detailTaxonomyValue} numberOfLines={2}>
                              {f.value}
                            </Text>
                            <Text style={styles.detailTaxonomyLabel} numberOfLines={1}>
                              {f.label}
                            </Text>
                          </View>
                        ))}
                      </View>

                      {taxonomyFields.length > 6 && (
                        <TouchableOpacity
                          style={styles.detailTaxonomyToggleBtn}
                          onPress={() => {
                            triggerHaptic();
                            setIsTaxonomyExpanded((prev) => !prev);
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.detailTaxonomyToggleText}>
                            {isTaxonomyExpanded ? 'Hide' : 'Show more'}
                          </Text>
                          <Ionicons
                            name={isTaxonomyExpanded ? 'chevron-up' : 'chevron-down'}
                            size={14}
                            color={colors.textSecondary}
                            style={{ marginLeft: 4 }}
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  {/* Activity Stats Bar (Own Listing Only — avoids discouraging buyers on new listings) */}
                  {isMyPost && (
                    <View style={styles.detailActivityBar}>
                      <View style={styles.detailStatItem}>
                        <Ionicons name="eye-outline" size={15} color={colors.textPrimary} style={{ marginRight: 6 }} />
                        <Text style={styles.detailStatText}>{activeDetailListing.views_count || 0} Views</Text>
                      </View>
                      <View style={styles.detailStatDivider} />
                      <View style={styles.detailStatItem}>
                        <Ionicons name="call-outline" size={14} color={colors.textPrimary} style={{ marginRight: 6 }} />
                        <Text style={styles.detailStatText}>{activeDetailListing.calls_count || 0} Calls</Text>
                      </View>
                      <View style={styles.detailStatDivider} />
                      <View style={styles.detailStatItem}>
                        <Ionicons name="bag-handle-outline" size={14} color={colors.textPrimary} style={{ marginRight: 6 }} />
                        <Text style={styles.detailStatText}>{activeDetailListing.orders_count || activeDetailListing.texts_count || 0} Orders</Text>
                      </View>
                    </View>
                  )}

                  {/* 5. SELLER PROFILE CARD (Opens Seller Profile smoothly ON TOP — no cut-off) */}
                  <View style={styles.detailSellerCard}>
                    <TouchableOpacity
                      style={styles.detailSellerCardMainTouch}
                      onPress={() => {
                        triggerHaptic();
                        setInlineSellerProfile(seller);
                      }}
                      activeOpacity={0.72}
                    >
                      <View style={styles.detailSellerCardAvatarWrap}>
                        {seller.avatar_url ? (
                          <Image source={{ uri: seller.avatar_url }} style={styles.detailSellerCardAvatar} />
                        ) : (
                          <DefaultUserAvatar size={46} />
                        )}
                        {!isMyPost && sellerPresence.isOnline && (
                          <OnlineDot size={12} borderColor={colors.surface} />
                        )}
                      </View>
                      <View style={styles.detailSellerCardInfo}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={styles.detailSellerCardName} numberOfLines={1}>
                            {seller.full_name || 'Nia Seller'}
                          </Text>
                          {Boolean(seller.is_verified) && (
                            <Image
                              source={require('../../assets/black-badge.png')}
                              style={styles.detailVerifiedBadge}
                              contentFit="contain"
                              tintColor={colors.logoTint}
                            />
                          )}
                        </View>
                        {sellerLocation ? (
                          <Text style={styles.detailSellerCardSub} numberOfLines={1}>
                            {sellerLocation}
                          </Text>
                        ) : null}
                      </View>
                      {isMyPost && (
                        <Ionicons name="chevron-forward" size={18} color="#94A3B8" style={{ marginLeft: 4 }} />
                      )}
                    </TouchableOpacity>

                    {!isMyPost && (
                      <TouchableOpacity
                        style={[
                          styles.detailFollowSellerBtn,
                          followedSellerIds.includes(seller.id) && styles.detailFollowSellerBtnActive,
                        ]}
                        onPress={() => onToggleFollow?.(seller.id, seller.full_name)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.detailFollowSellerBtnText,
                            followedSellerIds.includes(seller.id) && styles.detailFollowSellerBtnTextActive,
                          ]}
                        >
                          {followedSellerIds.includes(seller.id) ? 'Following' : 'Follow'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Rating & Report Buttons Row (Hidden on own listings so sellers can't self-rate/report) */}
                  {!isMyPost && (
                    <View style={styles.detailAuxButtonsRow}>
                      <TouchableOpacity
                        style={styles.detailRatingBtn}
                        onPress={handleOpenRatingModal}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="star" size={15} color="#EAB308" style={{ marginRight: 6 }} />
                        <Text style={styles.detailRatingBtnText}>Ratings</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.detailReportBtn}
                        onPress={handleOpenReportModal}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="flag-outline" size={14} color="#DC2626" style={{ marginRight: 6 }} />
                        <Text style={styles.detailReportBtnText}>Report</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Private Reporter Confirmation Notice (Only visible to the user who reported) */}
                  {hasReportedThisListing && (
                    <View style={styles.detailPrivateReportNotice}>
                      <Ionicons name="shield-checkmark-outline" size={15} color="#64748B" style={{ marginRight: 7 }} />
                      <Text style={styles.detailPrivateReportNoticeText}>
                        You reported this listing · Under review
                      </Text>
                    </View>
                  )}

                  {/* Public Buyer Reviews (Style A: Soft Surface Cards, Gold Stars, Real Avatars) */}
                  {sellerReviews.length > 0 && (() => {
                    const visibleReviews = showAllReviews ? sellerReviews : sellerReviews.slice(0, 3);
                    const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

                    const formatReviewTime = (iso?: string) => {
                      if (!iso) return 'Recently';
                      const d = new Date(iso);
                      const diffMs = Date.now() - d.getTime();
                      const mins = Math.floor(diffMs / 60000);
                      if (mins < 1) return 'Just now';
                      if (mins < 60) return `${mins}m ago`;
                      const hrs = Math.floor(mins / 60);
                      if (hrs < 24) return `${hrs}h ago`;
                      const days = Math.floor(hrs / 24);
                      if (days < 7) return `${days}d ago`;
                      return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()] || ''}`;
                    };

                    return (
                      <View style={styles.detailReviewsSection}>
                        <View style={styles.detailReviewsHeader}>
                          <Text style={styles.detailReviewsTitle}>Reviews</Text>
                        </View>

                        {visibleReviews.map((rev, idx) => {
                          const reviewerName = sanitizeDisplayName(
                            rev.reviewer_name,
                            'Verified Buyer'
                          );
                          const ratingVal = Math.max(1, Math.min(5, Math.round(Number(rev.rating) || 5)));
                          const { tags: reviewTags, body: reviewBody } = parseReviewTagsAndBody(
                            rev.comment || rev.review,
                            rev.tags
                          );
                          const reviewerAvatar = rev._avatarUrl || rev.reviewer_avatar || null;

                          return (
                            <View key={rev.id || idx} style={styles.detailReviewCard}>
                              <View style={styles.detailReviewTopRow}>
                                <View style={styles.detailReviewAuthorLeft}>
                                  {reviewerAvatar ? (
                                    <Image
                                      source={{ uri: reviewerAvatar }}
                                      style={styles.detailReviewAvatarImg}
                                      contentFit="cover"
                                      cachePolicy="memory-disk"
                                    />
                                  ) : (
                                    <DefaultUserAvatar size={36} style={{ marginRight: 10 }} />
                                  )}
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.detailReviewAuthorName} numberOfLines={1}>
                                      {reviewerName}
                                    </Text>
                                    <Text style={styles.detailReviewTime}>
                                      {formatReviewTime(rev.created_at)}
                                    </Text>
                                  </View>
                                </View>

                                <View style={styles.detailReviewStarsRow}>
                                  {[1, 2, 3, 4, 5].map((s) => (
                                    <Ionicons
                                      key={s}
                                      name={s <= ratingVal ? 'star' : 'star-outline'}
                                      size={13}
                                      color={s <= ratingVal ? '#F59E0B' : colors.border}
                                      style={{ marginLeft: 2 }}
                                    />
                                  ))}
                                </View>
                              </View>

                              {reviewTags.length > 0 && (
                                <View style={styles.detailReviewTagsWrap}>
                                  {reviewTags.map((tag, tIdx) => (
                                    <View key={`${tag}-${tIdx}`} style={styles.detailReviewTagPill}>
                                      <Text style={styles.detailReviewTagText}>{tag}</Text>
                                    </View>
                                  ))}
                                </View>
                              )}

                              {Boolean(reviewBody) && (
                                <Text style={styles.detailReviewBodyText}>{reviewBody}</Text>
                              )}
                            </View>
                          );
                        })}

                        {sellerReviews.length > 3 && (
                          <TouchableOpacity
                            style={styles.detailReviewsToggleBtn}
                            onPress={() => {
                              triggerHaptic();
                              setShowAllReviews((prev) => !prev);
                            }}
                            activeOpacity={0.75}
                          >
                            <Text style={styles.detailReviewsToggleText}>
                              {showAllReviews
                                ? 'Show fewer reviews'
                                : `Show all ${sellerReviews.length} reviews`}
                            </Text>
                            <Ionicons
                              name={showAllReviews ? 'chevron-up' : 'chevron-down'}
                              size={14}
                              color={colors.textPrimary}
                              style={{ marginLeft: 4 }}
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })()}

                  {/* MORE FROM THIS SELLER (Keeps buyers shopping if sold or comparing) */}
                  {(() => {
                    const sellerOtherListings = allListings
                      .filter(
                        (item) =>
                          item &&
                          String(item.id) !== String(activeDetailListing.id) &&
                          String(item.seller_id || item.sellers?.id) === String(seller.id || activeDetailListing.seller_id) &&
                          item.status !== 'sold'
                      )
                      .slice(0, 6);

                    if (sellerOtherListings.length === 0) return null;

                    return (
                      <View style={{ marginTop: 22 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: 12,
                          }}
                        >
                          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.textPrimary }}>
                            More from {seller.full_name || 'this seller'}
                          </Text>
                          <TouchableOpacity
                            onPress={() => {
                              triggerHaptic();
                              setInlineSellerProfile(seller);
                            }}
                            activeOpacity={0.75}
                          >
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textSecondary }}>
                              See all
                            </Text>
                          </TouchableOpacity>
                        </View>

                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 12, paddingRight: 8 }}
                        >
                          {sellerOtherListings.map((rel) => {
                            const isRelVideo = rel.media_type === 'video' || Boolean(rel.video_url);
                            const thumb =
                              rel.thumbnail_url ||
                              (Array.isArray(rel.images) && rel.images[0]
                                ? rel.images[0]
                                : rel.image_url ||
                                  'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp');
                            return (
                              <TouchableOpacity
                                key={rel.id}
                                style={styles.moreFromCard}
                                onPress={() => {
                                  triggerHaptic();
                                  setStackedDetailListing(rel);
                                }}
                                activeOpacity={0.85}
                              >
                                <View style={styles.moreFromImageWrap}>
                                  <Image
                                    source={{ uri: thumb }}
                                    style={styles.moreFromImage}
                                    contentFit="cover"
                                  />
                                  {isRelVideo && (
                                    <View style={styles.moreFromVideoBadge}>
                                      <Ionicons name="play" size={10} color="#FFFFFF" style={{ marginLeft: 1 }} />
                                    </View>
                                  )}
                                  <View style={styles.moreFromPricePill}>
                                    <Text style={styles.moreFromPriceText} numberOfLines={1}>
                                      {formatTzs(rel.price_tzs || rel.price)}
                                    </Text>
                                  </View>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    );
                  })()}
                </View>
              </ScrollView>

              {/* 8. STICKY BOTTOM ACTION BAR (Price Strip + Action Buttons) */}
              <View style={[styles.detailBottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                <View style={styles.detailBottomPriceRow}>
                  <View style={styles.detailBottomPriceLeft}>
                    <Text style={styles.detailBottomPriceLabel}>Price</Text>
                    {effectiveStatus === 'sold' && (
                      <View style={styles.detailSoldPill}>
                        <Text style={styles.detailSoldPillText}>SOLD</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.detailBottomPriceText} numberOfLines={1}>
                    {formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)}
                  </Text>
                </View>

                {isMyPost ? (
                  <View style={styles.detailBottomActionsRow}>
                    {/* Left: Black Primary Edit Button */}
                    <TouchableOpacity
                      style={[styles.detailPrimaryActionBtn, { flex: 1 }]}
                      onPress={() => {
                        const targetListing = activeDetailListing;
                        if (onSaveEdit) {
                          setShowInlineEdit(true);
                        } else {
                          onClose();
                          onEditPress?.(targetListing);
                        }
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="create-outline" size={17} color={colors.primaryText} style={{ marginRight: 6 }} />
                      <Text style={styles.detailPrimaryActionText}>Edit</Text>
                    </TouchableOpacity>

                    {/* Right: White Outlined Mark as Sold / Mark Available Button */}
                    <TouchableOpacity
                      style={[
                        styles.detailSecondaryActionBtn,
                        { flex: 1 },
                        isUpdatingStatus && { opacity: 0.6 },
                      ]}
                      onPress={() =>
                        void handleQuickAvailabilityChange(
                          effectiveStatus === 'sold' ? 'active' : 'sold'
                        )
                      }
                      disabled={isUpdatingStatus}
                      activeOpacity={0.85}
                    >
                      {isUpdatingStatus ? (
                        <ActivityIndicator size="small" color={colors.secondaryText} />
                      ) : (
                        <>
                          <Ionicons
                            name={
                              effectiveStatus === 'sold'
                                ? 'refresh-outline'
                                : 'checkmark-done'
                            }
                            size={18}
                            color={colors.secondaryText}
                            style={{ marginRight: 6 }}
                          />
                          <Text style={styles.detailSecondaryActionText}>
                            {effectiveStatus === 'sold' ? 'Mark Available' : 'Mark as Sold'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : effectiveStatus === 'sold' ? (
                  <View style={styles.detailBottomActionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.detailCallActionBtn,
                        { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border },
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        setInlineSellerProfile(seller);
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="storefront-outline" size={16} color={colors.textPrimary} style={{ marginRight: 8 }} />
                      <Text style={[styles.detailCallActionText, { color: colors.textPrimary }]}>
                        Item Sold · View Seller&apos;s Shop
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.detailBottomActionsRow}>
                    {/* Left: Call Button */}
                    <TouchableOpacity
                      style={styles.detailCallActionBtn}
                      onPress={handleDetailCall}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="call" size={16} color={colors.primaryText} style={{ marginRight: 8 }} />
                      <Text style={styles.detailCallActionText}>Call</Text>
                    </TouchableOpacity>

                    {/* Right: Order Button */}
                    <Animated.View style={{ flex: 1, transform: [{ scale: orderBtnScale }] }}>
                      <Pressable
                        style={[
                          styles.detailOrderActionBtn,
                          isOrderPending && styles.detailOrderActionBtnSent,
                          isOrderConfirmed && styles.detailOrderActionBtnConfirmed,
                        ]}
                        onPressIn={handleOrderBtnPressIn}
                        onPressOut={handleOrderBtnPressOut}
                        onPress={handleOpenOrderModal}
                      >
                        <Ionicons
                          name={
                            isOrderConfirmed
                              ? "checkmark-done-circle"
                              : isOrderPending
                              ? "checkmark-circle"
                              : "bag-handle-outline"
                          }
                          size={17}
                          color={hasActiveOrderBadge ? "#059669" : colors.secondaryText}
                          style={{ marginRight: 8 }}
                        />
                        <Text
                          style={[
                            styles.detailOrderActionText,
                            hasActiveOrderBadge && styles.detailOrderActionTextSent,
                          ]}
                        >
                          {isOrderConfirmed
                            ? "Order Confirmed"
                            : isOrderPending
                            ? "Order Sent"
                            : "Order"}
                        </Text>
                      </Pressable>
                    </Animated.View>
                  </View>
                )}
              </View>

              {/* DEDICATED FULL-SCREEN REPORT MODAL */}
              <Modal
                visible={showReportModal}
                animationType="slide"
                presentationStyle="fullScreen"
                onRequestClose={handleCloseReportModal}
              >
                <View style={styles.reportPageContainer}>
                  <StatusBar style={colors.statusBar} />

                  {/* Top Navigation Bar with Back Chevron */}
                  <View
                    style={[
                      styles.reportPageHeader,
                      { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48) },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.reportPageBackBtn}
                      onPress={handleCloseReportModal}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      disabled={isSubmittingReport}
                    >
                      <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={styles.reportPageTitle}>Report a Product</Text>
                    <View style={{ width: 40 }} />
                  </View>

                  <KeyboardAvoidingView
                    behavior="padding"
                    style={{ flex: 1 }}
                  >
                    <ScrollView
                      style={{ flex: 1 }}
                      showsVerticalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={[
                        styles.reportPageScroll,
                        { paddingBottom: Math.max(insets.bottom, 24) + 20 },
                      ]}
                    >
                        {/* Subtext */}
                        <Text style={styles.reportSubTitle}>
                          Select a reason to report this Product
                        </Text>

                        {/* Product Preview Card */}
                        <View style={styles.reportListingPreview}>
                          <Image
                            source={{
                              uri:
                                Array.isArray(activeDetailListing.images) && activeDetailListing.images[0]
                                  ? activeDetailListing.images[0]
                                  : activeDetailListing.image_url ||
                                    'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp',
                            }}
                            style={styles.reportListingThumb}
                            contentFit="cover"
                          />
                          <View style={styles.reportListingInfo}>
                            <Text style={styles.reportListingTitle} numberOfLines={1}>
                              {sanitizeListingTitle(activeDetailListing.title, 'Product Item')}
                            </Text>
                            <Text style={styles.reportListingPrice}>
                              {formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1 }}>
                              <Text style={styles.reportListingSeller} numberOfLines={1}>
                                Seller: {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
                              </Text>
                              {Boolean(seller.is_verified) && (
                                <Image
                                  source={require('../../assets/black-badge.png')}
                                  style={[styles.detailVerifiedBadge, { width: 14, height: 14, marginLeft: 4 }]}
                                  contentFit="contain"
                                  tintColor={colors.logoTint}
                                />
                              )}
                            </View>
                          </View>
                        </View>

                        {/* Reason Selector */}
                        <Text style={styles.reportSectionLabel}>WHAT IS THE ISSUE?</Text>
                        <View style={styles.reportReasonsList}>
                          {REPORT_REASONS.map((reason) => {
                            const isSelected = selectedReportReason === reason.label;
                            return (
                              <TouchableOpacity
                                key={reason.id}
                                style={[
                                  styles.reportReasonItem,
                                  isSelected && styles.reportReasonItemSelected,
                                ]}
                                onPress={() => {
                                  triggerHaptic();
                                  setSelectedReportReason(reason.label);
                                }}
                                activeOpacity={0.75}
                              >
                                <View style={styles.reportReasonLeft}>
                                  <Ionicons
                                    name={reason.icon as any}
                                    size={18}
                                    color={isSelected ? '#DC2626' : '#64748B'}
                                    style={{ marginRight: 10 }}
                                  />
                                  <Text
                                    style={[
                                      styles.reportReasonLabel,
                                      isSelected && styles.reportReasonLabelSelected,
                                    ]}
                                  >
                                    {reason.label}
                                  </Text>
                                </View>
                                <View
                                  style={[
                                    styles.reportRadioCircle,
                                    isSelected && styles.reportRadioCircleSelected,
                                  ]}
                                >
                                  {isSelected && <View style={styles.reportRadioDot} />}
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        {/* Additional Context Note */}
                        <Text style={styles.reportSectionLabel}>ADDITIONAL DETAILS (OPTIONAL)</Text>
                        <TextInput
                          style={styles.reportTextInput}
                          placeholder="Explain the problem or provide context to help us review..."
                          placeholderTextColor="#94A3B8"
                          value={reportDetails}
                          onChangeText={setReportDetails}
                          multiline
                          numberOfLines={3}
                          maxLength={300}
                        />
                        <Text style={styles.reportCharCount}>{reportDetails.length}/300</Text>

                        {/* Actions */}
                        <View style={styles.reportActionsRow}>
                          <TouchableOpacity
                            style={styles.reportCancelButton}
                            onPress={handleCloseReportModal}
                            activeOpacity={0.8}
                            disabled={isSubmittingReport}
                          >
                            <Text style={styles.reportCancelButtonText}>Cancel</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={[
                              styles.reportSubmitButton,
                              (!selectedReportReason || isSubmittingReport) && styles.reportSubmitButtonDisabled,
                            ]}
                            onPress={handleSubmitReport}
                            disabled={!selectedReportReason || isSubmittingReport}
                            activeOpacity={0.88}
                          >
                            {isSubmittingReport ? (
                              <ActivityIndicator color="#FFFFFF" size="small" />
                            ) : (
                              <Text style={styles.reportSubmitButtonText}>Submit</Text>
                            )}
                          </TouchableOpacity>
                        </View>
                      </ScrollView>
                  </KeyboardAvoidingView>
                </View>
              </Modal>

              {/* DEDICATED FULL-SCREEN REVIEW MODAL */}
              <Modal
                visible={showRatingModal}
                animationType="slide"
                presentationStyle="fullScreen"
                onRequestClose={handleCloseRatingModal}
              >
                <View style={styles.ratingPageContainer}>
                  <StatusBar style={colors.statusBar} />

                  {/* Top Navigation Bar with Back Chevron */}
                  <View
                    style={[
                      styles.ratingPageHeader,
                      { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48) },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.ratingPageBackBtn}
                      onPress={handleCloseRatingModal}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      disabled={isSubmittingRating}
                    >
                      <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={styles.ratingPageTitle}>Review a Product</Text>
                    <View style={{ width: 40 }} />
                  </View>

                  <KeyboardAvoidingView
                    behavior="padding"
                    style={{ flex: 1 }}
                  >
                    <ScrollView
                      style={{ flex: 1 }}
                      showsVerticalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={[
                        styles.ratingPageScroll,
                        { paddingBottom: Math.max(insets.bottom, 24) + 20 },
                      ]}
                    >
                        {/* Subtitle */}
                        <Text style={styles.ratingSubTitle}>
                          Share your feedback on {seller.full_name || 'this seller'}
                        </Text>

                        {/* Product & Seller Preview Card */}
                        <View style={styles.reportListingPreview}>
                          <Image
                            source={{
                              uri:
                                Array.isArray(activeDetailListing.images) && activeDetailListing.images[0]
                                  ? activeDetailListing.images[0]
                                  : activeDetailListing.image_url ||
                                    'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp',
                            }}
                            style={styles.reportListingThumb}
                            contentFit="cover"
                          />
                          <View style={styles.reportListingInfo}>
                            <Text style={styles.reportListingTitle} numberOfLines={1}>
                              {sanitizeListingTitle(activeDetailListing.title, 'Product Item')}
                            </Text>
                            <Text style={styles.reportListingPrice}>
                              {formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1 }}>
                              <Text style={styles.reportListingSeller} numberOfLines={1}>
                                Seller: {sanitizeDisplayName(seller.full_name, 'Nia Seller')}
                              </Text>
                              {Boolean(seller.is_verified) && (
                                <Image
                                  source={require('../../assets/black-badge.png')}
                                  style={[styles.detailVerifiedBadge, { width: 14, height: 14, marginLeft: 4 }]}
                                  contentFit="contain"
                                  tintColor={colors.logoTint}
                                />
                              )}
                            </View>
                          </View>
                          <View style={[styles.ratingScorePill, { marginLeft: 8 }]}>
                            <Ionicons name="star" size={13} color="#EAB308" style={{ marginRight: 3 }} />
                            <Text style={styles.ratingScorePillText}>
                              {seller.rating_score ? Number(seller.rating_score).toFixed(1) : '0.0'}
                            </Text>
                          </View>
                        </View>

                        {/* Star Rating Section */}
                        <View style={styles.ratingStarsContainer}>
                          <Text style={styles.ratingStarsTitle}>HOW WAS YOUR EXPERIENCE?</Text>
                          <View style={styles.ratingStarsRow}>
                            {[1, 2, 3, 4, 5].map((starVal) => {
                              const isFilled = selectedRating > 0 && starVal <= selectedRating;
                              return (
                                <TouchableOpacity
                                  key={starVal}
                                  onPress={() => {
                                    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                                    setSelectedRating(starVal);
                                  }}
                                  activeOpacity={0.7}
                                  style={styles.ratingStarTouch}
                                >
                                  <Ionicons
                                    name={isFilled ? 'star' : 'star-outline'}
                                    size={38}
                                    color={isFilled ? '#EAB308' : '#CBD5E1'}
                                  />
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          <Text style={styles.ratingQualityLabel}>
                            {selectedRating > 0 ? (RATING_LABELS[selectedRating] || '') : 'Tap a star to rate'}
                          </Text>
                        </View>

                        {/* Quick Experience Tags */}
                        <Text style={styles.ratingSectionLabel}>HIGHLIGHTS (SELECT ALL THAT APPLY)</Text>
                        <View style={styles.ratingTagsWrap}>
                          {RATING_TAG_OPTIONS.map((tag) => {
                            const isSelected = selectedRatingTags.includes(tag);
                            return (
                              <TouchableOpacity
                                key={tag}
                                onPress={() => handleToggleRatingTag(tag)}
                                style={[
                                  styles.ratingTagPill,
                                  isSelected && styles.ratingTagPillSelected,
                                ]}
                                activeOpacity={0.75}
                              >
                                <Text
                                  style={[
                                    styles.ratingTagText,
                                    isSelected && styles.ratingTagTextSelected,
                                  ]}
                                >
                                  {tag}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        {/* Written Review Input */}
                        <Text style={styles.ratingSectionLabel}>WRITE A REVIEW (OPTIONAL)</Text>
                        <TextInput
                          style={styles.ratingTextInput}
                          placeholder="Tell other buyers about product condition, communication, delivery..."
                          placeholderTextColor="#94A3B8"
                          value={ratingReview}
                          onChangeText={setRatingReview}
                          multiline
                          numberOfLines={3}
                          maxLength={300}
                        />
                        <Text style={styles.ratingCharCount}>{ratingReview.length}/300</Text>

                        {/* Action Buttons */}
                        <View style={styles.ratingActionsRow}>
                          <TouchableOpacity
                            style={styles.ratingCancelButton}
                            onPress={handleCloseRatingModal}
                            activeOpacity={0.8}
                            disabled={isSubmittingRating}
                          >
                            <Text style={styles.ratingCancelButtonText}>Cancel</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={[
                              styles.ratingSubmitButton,
                              (!selectedRating || selectedRating === 0 || isSubmittingRating) && styles.ratingSubmitButtonDisabled,
                            ]}
                            onPress={handleSubmitRating}
                            disabled={!selectedRating || selectedRating === 0 || isSubmittingRating}
                            activeOpacity={0.88}
                          >
                            {isSubmittingRating ? (
                              <ActivityIndicator color="#FFFFFF" size="small" />
                            ) : (
                              <Text style={styles.ratingSubmitButtonText}>Submit</Text>
                            )}
                          </TouchableOpacity>
                        </View>
                      </ScrollView>
                  </KeyboardAvoidingView>
                </View>
              </Modal>

              {/* IN-TREE FULL-PAGE RIGHT-TO-LEFT CHECKOUT SCREEN */}
              {isOrderSheetMounted && (
                <View style={styles.checkoutInlineRoot}>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.checkoutBackdrop,
                      { opacity: orderSheetAnim },
                    ]}
                  />

                  <Animated.View
                    {...orderEdgeSwipeResponder.panHandlers}
                    style={[
                      styles.checkoutPageContainer,
                      {
                        transform: [
                          {
                            translateX: orderSheetAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [SCREEN_WIDTH, 0],
                            }),
                          },
                        ],
                      },
                    ]}
                  >
                    <StatusBar style={colors.statusBar} />

                    {/* Top Navigation Bar */}
                    <View
                      style={[
                        styles.checkoutHeader,
                        {
                          paddingTop: Math.max(
                            insets.top,
                            Platform.OS === "android" ? 36 : 48
                          ),
                        },
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.checkoutBackBtn}
                        onPress={() => handleCloseOrderModal()}
                        disabled={isSubmittingOrder}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name="chevron-back"
                          size={26}
                          color={colors.textPrimary}
                        />
                      </TouchableOpacity>
                      <Text style={styles.checkoutHeaderTitle}>Checkout</Text>
                      <View style={{ width: 40 }} />
                    </View>

                    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
                      <ScrollView
                        style={{ flex: 1 }}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.checkoutScrollContent}
                      >
                        {/* 1. Prominent Product Header (Larger Left Image, Right Title & Seller, No Price) */}
                        <View style={styles.checkoutProductRow}>
                          <Image
                            source={{
                              uri:
                                activeDetailListing.thumbnail_url ||
                                (Array.isArray(activeDetailListing.images) &&
                                activeDetailListing.images[0]
                                  ? activeDetailListing.images[0]
                                  : activeDetailListing.image_url ||
                                    "https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp"),
                            }}
                            style={styles.checkoutProductImage}
                            contentFit="cover"
                          />
                          <View style={styles.checkoutProductInfo}>
                            <Text
                              style={styles.checkoutProductTitle}
                              numberOfLines={2}
                            >
                              {sanitizeListingTitle(activeDetailListing.title, "Product Item")}
                            </Text>
                            <View style={styles.checkoutSellerRow}>
                              <Text
                                style={styles.checkoutSellerName}
                                numberOfLines={1}
                              >
                                {sanitizeDisplayName(
                                  seller.full_name,
                                  "Nia Seller"
                                )}
                              </Text>
                              {Boolean(seller.is_verified) && (
                                <Image
                                  source={require("../../assets/black-badge.png")}
                                  style={[
                                    styles.detailVerifiedBadge,
                                    { width: 14, height: 14, marginLeft: 5 },
                                  ]}
                                  contentFit="contain"
                                  tintColor={colors.logoTint}
                                />
                              )}
                            </View>
                          </View>
                        </View>

                        {/* 2. Dedicated Price & Stepper Row */}
                        <View style={styles.checkoutPriceQtyRow}>
                          <Text style={styles.checkoutLivePrice}>
                            {orderTotalPriceNum > 0
                              ? formatTzs(orderTotalPriceNum)
                              : "Price on request"}
                          </Text>

                          <View style={styles.checkoutStepper}>
                            <TouchableOpacity
                              style={[
                                styles.checkoutStepperBtn,
                                orderQuantity <= 1 &&
                                  styles.checkoutStepperBtnDisabled,
                              ]}
                              onPress={() => handleAdjustOrderQuantity(-1)}
                              disabled={orderQuantity <= 1 || isSubmittingOrder}
                              activeOpacity={0.75}
                            >
                              <Ionicons
                                name="remove"
                                size={17}
                                color={
                                  orderQuantity <= 1
                                    ? colors.textMuted
                                    : colors.textPrimary
                                }
                              />
                            </TouchableOpacity>
                            <Text style={styles.checkoutStepperVal}>
                              {orderQuantity}
                            </Text>
                            <TouchableOpacity
                              style={styles.checkoutStepperBtn}
                              onPress={() => handleAdjustOrderQuantity(1)}
                              disabled={orderQuantity >= 99 || isSubmittingOrder}
                              activeOpacity={0.75}
                            >
                              <Ionicons
                                name="add"
                                size={17}
                                color={colors.textPrimary}
                              />
                            </TouchableOpacity>
                          </View>
                        </View>

                        <View style={styles.checkoutDivider} />

                        {/* 3. Fulfillment Section (Pickup Left & Default, Delivery Right) */}
                        <View style={styles.checkoutSection}>
                          <View style={styles.checkoutFulfillmentWrap}>
                            <TouchableOpacity
                              style={[
                                styles.checkoutFulfillmentBtn,
                                orderFulfillment === "pickup" &&
                                  styles.checkoutFulfillmentBtnActive,
                              ]}
                              onPress={() => handleSelectOrderFulfillment("pickup")}
                              disabled={isSubmittingOrder}
                              activeOpacity={0.85}
                            >
                              <Ionicons
                                name="storefront-outline"
                                size={16}
                                color={
                                  orderFulfillment === "pickup"
                                    ? colors.primaryText
                                    : colors.textSecondary
                                }
                                style={{ marginRight: 6 }}
                              />
                              <Text
                                style={[
                                  styles.checkoutFulfillmentText,
                                  orderFulfillment === "pickup" &&
                                    styles.checkoutFulfillmentTextActive,
                                ]}
                              >
                                Pickup
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[
                                styles.checkoutFulfillmentBtn,
                                orderFulfillment === "delivery" &&
                                  styles.checkoutFulfillmentBtnActive,
                              ]}
                              onPress={() => handleSelectOrderFulfillment("delivery")}
                              disabled={isSubmittingOrder}
                              activeOpacity={0.85}
                            >
                              <Ionicons
                                name="bicycle-outline"
                                size={17}
                                color={
                                  orderFulfillment === "delivery"
                                    ? colors.primaryText
                                    : colors.textSecondary
                                }
                                style={{ marginRight: 6 }}
                              />
                              <Text
                                style={[
                                  styles.checkoutFulfillmentText,
                                  orderFulfillment === "delivery" &&
                                    styles.checkoutFulfillmentTextActive,
                                ]}
                              >
                                Delivery
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {orderFulfillment === "pickup" ? (
                            <View style={styles.checkoutPickupInfoRow}>
                              <Ionicons
                                name="location-outline"
                                size={16}
                                color={colors.textSecondary}
                                style={{ marginRight: 8 }}
                              />
                              <Text
                                style={styles.checkoutPickupInfoLabel}
                                numberOfLines={1}
                              >
                                Pickup area:{" "}
                                <Text style={styles.checkoutPickupInfoValue}>
                                  {formatLocation(seller.location)}
                                </Text>
                              </Text>
                            </View>
                          ) : (
                            <View style={{ marginTop: 12 }}>
                              <Text style={styles.checkoutInputLabel}>
                                Delivery address
                              </Text>
                              <TextInput
                                style={styles.checkoutInput}
                                placeholder="Enter delivery area or street (e.g. Kariakoo)"
                                placeholderTextColor={colors.textMuted}
                                value={orderLocation}
                                onChangeText={setOrderLocation}
                              />
                            </View>
                          )}
                        </View>

                        <View style={styles.checkoutDivider} />

                        {/* 4. Contact Details Section */}
                        <View style={styles.checkoutSection}>
                          <View style={styles.checkoutSectionHeaderRow}>
                            <Text style={styles.checkoutSectionLabel}>
                              CONTACT DETAILS
                            </Text>
                            {!isEditingOrderContact ? (
                              <TouchableOpacity
                                onPress={() => {
                                  triggerHaptic();
                                  setIsEditingOrderContact(true);
                                }}
                                disabled={isSubmittingOrder}
                                activeOpacity={0.7}
                                hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                              >
                                <Text style={styles.checkoutInlineAction}>
                                  Edit
                                </Text>
                              </TouchableOpacity>
                            ) : Boolean(orderBuyerPhone.trim()) ? (
                              <TouchableOpacity
                                onPress={() => {
                                  triggerHaptic();
                                  setIsEditingOrderContact(false);
                                }}
                                disabled={isSubmittingOrder}
                                activeOpacity={0.7}
                                hitSlop={{ top: 8, bottom: 8, left: 10, right: 6 }}
                              >
                                <Text style={styles.checkoutInlineAction}>
                                  Done
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>

                          {!isEditingOrderContact ? (
                            <View style={{ marginTop: 6 }}>
                              <Text
                                style={styles.checkoutContactName}
                                numberOfLines={1}
                              >
                                {orderBuyerName.trim() || "Buyer"}
                              </Text>
                              <Text
                                style={styles.checkoutContactPhone}
                                numberOfLines={1}
                              >
                                {orderBuyerPhone.trim()}
                              </Text>
                            </View>
                          ) : (
                            <View style={{ marginTop: 10, gap: 10 }}>
                              <View>
                                <Text style={styles.checkoutInputLabel}>
                                  Full name (optional)
                                </Text>
                                <TextInput
                                  style={styles.checkoutInput}
                                  placeholder="e.g. Juma Hamisi"
                                  placeholderTextColor={colors.textMuted}
                                  value={orderBuyerName}
                                  onChangeText={setOrderBuyerName}
                                  autoCapitalize="words"
                                />
                              </View>
                              <View>
                                <Text style={styles.checkoutInputLabel}>
                                  Phone number <Text style={{ color: "#DC2626" }}>*</Text>
                                </Text>
                                <TextInput
                                  style={styles.checkoutInput}
                                  placeholder="e.g. 0712 345 678"
                                  placeholderTextColor={colors.textMuted}
                                  value={orderBuyerPhone}
                                  onChangeText={setOrderBuyerPhone}
                                  keyboardType="phone-pad"
                                />
                              </View>
                            </View>
                          )}
                        </View>

                        <View style={styles.checkoutDivider} />

                        {/* 5. Note to Seller Section */}
                        <View style={styles.checkoutSection}>
                          <Text style={styles.checkoutSectionLabel}>
                            NOTE TO SELLER (OPTIONAL)
                          </Text>

                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={styles.checkoutChipsRow}
                          >
                            {(orderFulfillment === "pickup"
                              ? ORDER_PICKUP_QUICK_NOTES
                              : ORDER_DELIVERY_QUICK_NOTES
                            ).map((chip) => {
                              const selected =
                                selectedOrderQuickNotes.includes(chip);
                              return (
                                <TouchableOpacity
                                  key={chip}
                                  style={[
                                    styles.checkoutChip,
                                    selected && styles.checkoutChipSelected,
                                  ]}
                                  onPress={() =>
                                    handleToggleOrderQuickNote(chip)
                                  }
                                  disabled={isSubmittingOrder}
                                  activeOpacity={0.78}
                                >
                                  <Text
                                    style={[
                                      styles.checkoutChipText,
                                      selected &&
                                        styles.checkoutChipTextSelected,
                                    ]}
                                  >
                                    {chip}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>

                          <TextInput
                            style={styles.checkoutInput}
                            placeholder="Add a short note for the seller..."
                            placeholderTextColor={colors.textMuted}
                            value={orderNotes}
                            onChangeText={setOrderNotes}
                            maxLength={200}
                          />
                        </View>

                        <View style={styles.checkoutDivider} />

                        {/* 6. Order Summary Section */}
                        <View style={styles.checkoutSection}>
                          <Text style={styles.checkoutSectionLabel}>
                            ORDER SUMMARY
                          </Text>

                          <View style={styles.checkoutSummaryRow}>
                            <Text style={styles.checkoutSummaryLabel}>
                              Item price ({orderQuantity} ×{" "}
                              {orderUnitPriceNum > 0
                                ? formatTzs(orderUnitPriceNum)
                                : "TBD"}
                              )
                            </Text>
                            <Text style={styles.checkoutSummaryValue}>
                              {orderTotalPriceNum > 0
                                ? formatTzs(orderTotalPriceNum)
                                : "Price on request"}
                            </Text>
                          </View>

                          <View style={styles.checkoutSummaryRow}>
                            <Text style={styles.checkoutSummaryLabel}>
                              Method
                            </Text>
                            <Text style={styles.checkoutSummaryValue}>
                              {orderFulfillment === "pickup"
                                ? "Pickup"
                                : "Delivery"}
                            </Text>
                          </View>

                          <View style={styles.checkoutSummaryDivider} />

                          <View style={styles.checkoutSummaryTotalRow}>
                            <Text style={styles.checkoutTotalLabel}>Total</Text>
                            <Text style={styles.checkoutTotalValue}>
                              {orderTotalPriceNum > 0
                                ? formatTzs(orderTotalPriceNum)
                                : "Price on request"}
                            </Text>
                          </View>
                        </View>
                      </ScrollView>

                      {/* Sticky Clean Bottom CTA (No Icon, No Price) */}
                      <View
                        style={[
                          styles.checkoutFooter,
                          { paddingBottom: Math.max(insets.bottom, 16) + 4 },
                        ]}
                      >
                        <TouchableOpacity
                          style={[
                            styles.checkoutConfirmBtn,
                            (!orderBuyerPhone.trim() || isSubmittingOrder) &&
                              styles.checkoutConfirmBtnDisabled,
                          ]}
                          onPress={handleSubmitOrder}
                          disabled={!orderBuyerPhone.trim() || isSubmittingOrder}
                          activeOpacity={0.88}
                        >
                          {isSubmittingOrder ? (
                            <>
                              <ActivityIndicator
                                color={colors.primaryText}
                                size="small"
                                style={{ marginRight: 8 }}
                              />
                              <Text style={styles.checkoutConfirmText}>
                                Sending...
                              </Text>
                            </>
                          ) : (
                            <Text style={styles.checkoutConfirmText}>
                              Confirm Order
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </KeyboardAvoidingView>
                  </Animated.View>
                </View>
              )}

              {/* IN-FLOW OVERLAY: Edit Ad opens directly on top of Listing Details */}
              {showInlineEdit && onSaveEdit && (
                <EditListingModal
                  inline={true}
                  visible={showInlineEdit}
                  listing={activeDetailListing}
                  onClose={() => setShowInlineEdit(false)}
                  isSaving={isSavingEdit}
                  onSave={(payload) => onSaveEdit(activeDetailListing, payload)}
                  onDelete={
                    onDeleteListing
                      ? (target) => {
                          setShowInlineEdit(false);
                          onDeleteListing(target);
                          onClose();
                        }
                      : undefined
                  }
                />
              )}

              {/* MORE ACTIONS POPUP SHEET (Add to Story, Copy Link, Download + Owner Availability & Delete) */}
              {(() => {
                const listingThumb =
                  activeDetailListing.thumbnail_url ||
                  (Array.isArray(activeDetailListing.images) && activeDetailListing.images[0]
                    ? activeDetailListing.images[0]
                    : activeDetailListing.image_url ||
                      'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp');
                const listingUrl = `https://nia.co.tz/p/${activeDetailListing.id}`;

                const handleConfirmDeletePost = async () => {
                  if (isDeletingPost) return;
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
                  setIsDeletingPost(true);
                  try {
                    if (onDeleteListing) {
                      await onDeleteListing(activeDetailListing);
                    } else {
                      const { error } = await supabase
                        .from('listings')
                        .delete()
                        .eq('id', activeDetailListing.id);
                      if (error) throw error;
                    }
                    setShowDeletePostConfirm(false);
                    setShowMoreSheet(false);
                    onClose();
                  } catch (err: any) {
                    Alert.alert('Delete Failed', err?.message || 'Could not delete this post.');
                  } finally {
                    setIsDeletingPost(false);
                  }
                };

                const handleCopyListingLink = async () => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  try {
                    await Clipboard.setStringAsync(listingUrl);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2200);
                  } catch {}
                };

                const handleDownloadListingImage = async () => {
                  if (isDownloadingImage) return;
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setIsDownloadingImage(true);
                  try {
                    const { status } = await MediaLibrary.requestPermissionsAsync();
                    if (status !== 'granted') {
                      Alert.alert(
                        'Permission Required',
                        'Please allow photo library access to save listing images.'
                      );
                      return;
                    }
                    const manipulated = await ImageManipulator.manipulateAsync(
                      listingThumb,
                      [],
                      { compress: 0.95, format: ImageManipulator.SaveFormat.JPEG }
                    );
                    await MediaLibrary.saveToLibraryAsync(manipulated.uri);
                    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
                    setDownloadedImage(true);
                    setTimeout(() => setDownloadedImage(false), 2400);
                  } catch {
                    Alert.alert('Download Failed', 'Could not save the image. Please try again.');
                  } finally {
                    setIsDownloadingImage(false);
                  }
                };

                return (
                  <>
                    {showMoreSheet && (
                      <View style={styles.moreSheetInlineRoot}>
                        <TouchableWithoutFeedback onPress={() => setShowMoreSheet(false)}>
                          <View style={styles.moreSheetBackdrop}>
                            <TouchableWithoutFeedback>
                              <View
                                style={[
                                  styles.moreSheetCard,
                                  { paddingBottom: Math.max(insets.bottom, 22) + 6 },
                                ]}
                              >
                                {/* Drag Handle */}
                                <View style={styles.moreSheetHandle} />

                                {/* Compact Product Header Strip */}
                                <View style={styles.moreSheetProductRow}>
                                  <Image
                                    source={{ uri: listingThumb }}
                                    style={styles.moreSheetThumb}
                                    contentFit="cover"
                                  />
                                  <View style={{ flex: 1, marginLeft: 12 }}>
                                    <Text style={styles.moreSheetProductTitle} numberOfLines={1}>
                                      {sanitizeListingTitle(activeDetailListing.title, 'Listing')}
                                    </Text>
                                    <Text style={styles.moreSheetProductPrice}>
                                      {formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)}
                                    </Text>
                                  </View>
                                  <TouchableOpacity
                                    style={styles.moreSheetCloseBtn}
                                    onPress={() => {
                                      triggerHaptic();
                                      setShowMoreSheet(false);
                                    }}
                                    activeOpacity={0.7}
                                  >
                                    <Ionicons name="close" size={19} color="#64748B" />
                                  </TouchableOpacity>
                                </View>

                                {/* Top 3 Circular Actions: Add To Story, Copy Link, Download */}
                                <View style={styles.moreSheetTopCircularRow}>
                                  <TouchableOpacity
                                    style={styles.moreSheetTopCircularItem}
                                    onPress={() => {
                                      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                                      setShowMoreSheet(false);
                                      setTimeout(() => setShowInlineAddToStory(true), 120);
                                    }}
                                    activeOpacity={0.78}
                                  >
                                    <View style={styles.moreSheetTopCirclePrimary}>
                                      <Ionicons name="add-circle-outline" size={26} color={colors.primaryText} />
                                    </View>
                                    <Text style={styles.moreSheetTopCircularLabel}>Add To Story</Text>
                                  </TouchableOpacity>

                                  <TouchableOpacity
                                    style={styles.moreSheetTopCircularItem}
                                    onPress={handleCopyListingLink}
                                    activeOpacity={0.78}
                                  >
                                    <View
                                      style={[
                                        styles.moreSheetTopCircleSecondary,
                                        copiedLink && styles.moreSheetTopCircleActive,
                                      ]}
                                    >
                                      <Ionicons
                                        name={copiedLink ? 'checkmark' : 'link-outline'}
                                        size={24}
                                        color={copiedLink ? colors.primaryText : colors.textPrimary}
                                      />
                                    </View>
                                    <Text style={styles.moreSheetTopCircularLabel}>
                                      {copiedLink ? 'Copied!' : 'Copy Link'}
                                    </Text>
                                  </TouchableOpacity>

                                  <TouchableOpacity
                                    style={styles.moreSheetTopCircularItem}
                                    onPress={handleDownloadListingImage}
                                    activeOpacity={0.78}
                                    disabled={isDownloadingImage}
                                  >
                                    <View
                                      style={[
                                        styles.moreSheetTopCircleSecondary,
                                        downloadedImage && styles.moreSheetTopCircleActive,
                                      ]}
                                    >
                                      {isDownloadingImage ? (
                                        <ActivityIndicator size="small" color={colors.textPrimary} />
                                      ) : (
                                        <Ionicons
                                          name={downloadedImage ? 'checkmark' : 'download-outline'}
                                          size={24}
                                          color={downloadedImage ? colors.primaryText : colors.textPrimary}
                                        />
                                      )}
                                    </View>
                                    <Text style={styles.moreSheetTopCircularLabel}>
                                      {downloadedImage ? 'Saved!' : 'Download'}
                                    </Text>
                                  </TouchableOpacity>
                                </View>

                                {isMyPost && (
                                  <>
                                    <View style={styles.moreSheetDivider} />

                                    {/* Owner Control: 1-Tap Availability Switch */}
                                    <View style={styles.moreSheetSectionHeader}>
                                      <Text style={styles.moreSheetSectionLabel}>Availability</Text>
                                      {isUpdatingStatus && (
                                        <ActivityIndicator size="small" color={colors.textMuted} />
                                      )}
                                    </View>
                                    <View style={styles.moreSheetAvailabilityRow}>
                                      <TouchableOpacity
                                        style={[
                                          styles.moreSheetAvailabilityBtn,
                                          effectiveStatus === 'active' &&
                                            styles.moreSheetAvailabilityBtnActive,
                                        ]}
                                        onPress={() => handleQuickAvailabilityChange('active')}
                                        disabled={isUpdatingStatus}
                                        activeOpacity={0.85}
                                      >
                                        <Ionicons
                                          name="checkmark-circle-outline"
                                          size={17}
                                          color={
                                            effectiveStatus === 'active'
                                              ? colors.primaryText
                                              : colors.textSecondary
                                          }
                                          style={{ marginRight: 6 }}
                                        />
                                        <Text
                                          style={[
                                            styles.moreSheetAvailabilityText,
                                            effectiveStatus === 'active' &&
                                              styles.moreSheetAvailabilityTextActive,
                                          ]}
                                        >
                                          Available
                                        </Text>
                                      </TouchableOpacity>

                                      <TouchableOpacity
                                        style={[
                                          styles.moreSheetAvailabilityBtn,
                                          effectiveStatus === 'sold' && styles.moreSheetAvailabilityBtnSold,
                                        ]}
                                        onPress={() => handleQuickAvailabilityChange('sold')}
                                        disabled={isUpdatingStatus}
                                        activeOpacity={0.85}
                                      >
                                        <Ionicons
                                          name="close-circle-outline"
                                          size={17}
                                          color={
                                            effectiveStatus === 'sold' ? '#FFFFFF' : colors.textSecondary
                                          }
                                          style={{ marginRight: 6 }}
                                        />
                                        <Text
                                          style={[
                                            styles.moreSheetAvailabilityText,
                                            effectiveStatus === 'sold' && {
                                              color: '#FFFFFF',
                                              fontWeight: '800',
                                            },
                                          ]}
                                        >
                                          Sold
                                        </Text>
                                      </TouchableOpacity>
                                    </View>

                                    {/* Owner Control: Delete Post */}
                                    <TouchableOpacity
                                      style={styles.moreSheetDeleteBtn}
                                      onPress={() => {
                                        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                                        setShowMoreSheet(false);
                                        setShowDeletePostConfirm(true);
                                      }}
                                      activeOpacity={0.82}
                                    >
                                      <Ionicons
                                        name="trash-outline"
                                        size={18}
                                        color="#DC2626"
                                        style={{ marginRight: 8 }}
                                      />
                                      <Text style={styles.moreSheetDeleteText}>Delete Post</Text>
                                    </TouchableOpacity>
                                  </>
                                )}
                              </View>
                            </TouchableWithoutFeedback>
                          </View>
                        </TouchableWithoutFeedback>
                      </View>
                    )}

                    <CenteredConfirmDialog
                      inline={true}
                      visible={showDeletePostConfirm}
                      title="Delete this post?"
                      message="This will permanently remove your listing from the feed and your profile."
                      iconName="trash-outline"
                      iconColor="#EF4444"
                      cancelText="Cancel"
                      confirmText={isDeletingPost ? 'Deleting...' : 'Delete'}
                      isDestructive={true}
                      onCancel={() => {
                        if (!isDeletingPost) setShowDeletePostConfirm(false);
                      }}
                      onConfirm={handleConfirmDeletePost}
                    />

                    <CenteredSuccessHud
                      inline={true}
                      visible={Boolean(successHud)}
                      title={successHud?.title || ''}
                      subtitle={successHud?.subtitle}
                      iconName={successHud?.iconName}
                      iconColor={successHud?.iconColor}
                      iconBgColor={successHud?.iconBgColor}
                      buttonText="Done"
                      onDismiss={() => setSuccessHud(null)}
                    />

                    {/* IN-FLOW ADD TO NIA STORY COMPOSER (Full-screen overlay on top of Listing Details) */}
                    {showInlineAddToStory && (
                      <CreateStoryModal
                        inline={true}
                        visible={showInlineAddToStory}
                        onClose={() => setShowInlineAddToStory(false)}
                        currentSeller={currentSeller}
                        sellerListings={
                          myListings.length > 0 ? myListings : [activeDetailListing]
                        }
                        initialMediaUri={listingThumb}
                        initialLinkedListing={activeDetailListing}
                        repostMode={true}
                        onPublishStory={(story) => {
                          onPublishStory?.(story);
                          setShowInlineAddToStory(false);
                        }}
                      />
                    )}

                    {/* IN-FLOW STACKED SELLER PROFILE (Opens smoothly ON TOP of Listing Details — zero cut-off) */}
                    {inlineSellerProfile && (
                      <PublicProfileModal
                        inline={true}
                        visible={!!inlineSellerProfile}
                        onClose={() => setInlineSellerProfile(null)}
                        seller={inlineSellerProfile}
                        currentSeller={currentSeller}
                        allListings={allListings}
                        sellerListings={
                          allListings.length > 0
                            ? allListings.filter(
                                (item) =>
                                  (item.seller_id || item.sellers?.id) === inlineSellerProfile.id
                              )
                            : [activeDetailListing]
                        }
                        isFollowing={followedSellerIds.includes(inlineSellerProfile.id)}
                        followedSellerIds={followedSellerIds}
                        onToggleFollow={(sid, sname) => onToggleFollow?.(sid, sname)}
                        onOpenListingDetail={(nextItem) => {
                          setStackedDetailListing(nextItem);
                        }}
                        onSelectSeller={(nextSeller) => {
                          setInlineSellerProfile(nextSeller);
                        }}
                        onSellerBlocked={() => {
                          setInlineSellerProfile(null);
                          onClose();
                        }}
                      />
                    )}

                    {/* IN-FLOW STACKED LISTING DETAIL (When tapping another product inside the Seller Profile) */}
                    {stackedDetailListing && (
                      <ListingDetailModal
                        inline={true}
                        visible={!!stackedDetailListing}
                        listing={stackedDetailListing}
                        onClose={() => setStackedDetailListing(null)}
                        currentSeller={currentSeller}
                        isListingBoostActive={isListingBoostActive}
                        savedListingIds={savedListingIds}
                        onToggleSave={onToggleSave}
                        followedSellerIds={followedSellerIds}
                        onToggleFollow={onToggleFollow}
                        isSavingEdit={isSavingEdit}
                        onSaveEdit={onSaveEdit}
                        onDeleteListing={onDeleteListing}
                        onChangeStatus={onChangeStatus}
                        onPublishStory={onPublishStory}
                        myListings={myListings}
                        allListings={allListings}
                      />
                    )}

                    {/* FULLSCREEN UN-CROPPED VIDEO OVERLAY */}
                    {isFullscreenVideoOpen && isVideoListing && (
                      <View style={styles.fullscreenVideoOverlay}>
                        <Pressable
                          style={{ flex: 1 }}
                          onPress={() => {
                            triggerHaptic();
                            setIsDetailVideoPaused((p) => !p);
                          }}
                        >
                          <StoryVideoLayer
                            uri={activeDetailListing.video_url}
                            posterUri={activeDetailListing.thumbnail_url || images[0]}
                            style={{ flex: 1 }}
                            contentFit="contain"
                            surfaceType="textureView"
                            paused={shouldPauseFullscreenVideo}
                            muted={isMuted || Boolean(musicTrack?.previewUrl)}
                            loop={true}
                          />
                          {isDetailVideoPaused && (
                            <View style={styles.detailVideoPlayOverlay} pointerEvents="none">
                              <View style={styles.detailVideoPlayCircle}>
                                <Ionicons name="play" size={30} color="#FFFFFF" style={{ marginLeft: 3 }} />
                              </View>
                            </View>
                          )}
                        </Pressable>

                        <View
                          style={[
                            styles.fullscreenTopBar,
                            { top: Math.max(insets.top + 8, Platform.OS === 'android' ? 24 : 48) },
                          ]}
                          pointerEvents="box-none"
                        >
                          <TouchableOpacity
                            style={styles.detailFloatingBtn}
                            onPress={() => {
                              triggerHaptic();
                              setIsFullscreenVideoOpen(false);
                            }}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="close" size={22} color="#FFFFFF" />
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.detailFloatingBtn}
                            onPress={handleToggleDetailSpeaker}
                            activeOpacity={0.8}
                          >
                            <Ionicons
                              name={isMuted ? 'volume-mute' : 'volume-high'}
                              size={19}
                              color="#FFFFFF"
                            />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                    <CallOptionsSheet
                      visible={showCallSheet}
                      seller={seller}
                      listing={activeDetailListing}
                      onClose={() => setShowCallSheet(false)}
                      onCallInApp={() => {
                        if (isMyPost) {
                          Alert.alert("Your Listing", "You cannot place an in-app call to your own listing.");
                          return;
                        }
                        void startInAppCall({
                          callee: seller,
                          listing: activeDetailListing,
                        });
                      }}
                      onCallPhone={() => {
                        handleDirectPhoneCall();
                      }}
                    />

                    {!inline && <VoiceCallModalPortal zIndex={500} />}
                  </>
                );
              })()}
            </View>
          );
        })() : (
          <ListingDetailSkeleton />
        );

  if (inline) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 280 }]}>
        {modalContent}
      </View>
    );
  }

  return (
    <Modal
      visible={!!activeDetailListing}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (activeCall) {
          return;
        } else if (showCallSheet) {
          setShowCallSheet(false);
        } else if (showOrderModal) {
          handleCloseOrderModal();
        } else if (showDeletePostConfirm) {
          if (!isDeletingPost) setShowDeletePostConfirm(false);
        } else if (showMoreSheet) {
          setShowMoreSheet(false);
        } else if (isFullscreenVideoOpen) {
          setIsFullscreenVideoOpen(false);
        } else {
          onClose();
        }
      }}
    >
      {modalContent}
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  detailContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  detailScroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  detailImageWrapper: {
    width: SCREEN_WIDTH,
    position: 'relative',
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  detailTopFloatingNav: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  detailStickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    backgroundColor: colors.bg,
    zIndex: 30,
  },
  detailStickyBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailStickyMeta: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  detailStickyTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  detailFloatingBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailImageCounterBadge: {
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailImageCounterPos: {
    position: 'absolute',
    bottom: 14,
    right: 16,
    zIndex: 20,
  },
  detailImageCounterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  detailFloatingSpeakerBtn: {
    position: 'absolute',
    bottom: 14,
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  detailVideoPlayOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 15,
  },
  detailVideoPlayCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailVideoControlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  detailVideoExpandPos: {
    position: 'absolute',
    bottom: 18,
    left: 14,
  },
  detailVideoMutePos: {
    position: 'absolute',
    bottom: 18,
    right: 14,
  },
  fullscreenVideoOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
    zIndex: 320,
  },
  fullscreenTopBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 330,
  },
  detailContentSheet: {
    marginTop: 0,
    backgroundColor: colors.bg,
    paddingTop: 18,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  detailActivityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailStatText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailStatDivider: {
    width: 1,
    height: 16,
    backgroundColor: colors.border,
  },
  detailAuxButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 10,
  },
  detailRatingBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBg,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailRatingBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailReportBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBg,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailReportBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.danger,
  },
  detailTitleRow: {
    marginBottom: 4,
  },
  detailProductTitle: {
    ...POST_TYPOGRAPHY.detailTitle,
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
    letterSpacing: -0.25,
    color: colors.textPrimary,
  },
  detailSoldPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
  },
  detailSoldPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#DC2626',
    letterSpacing: 0.5,
  },
  detailDescriptionRow: {
    marginTop: 4,
    marginBottom: 10,
  },
  detailDescriptionText: {
    ...POST_TYPOGRAPHY.detailDescription,
    color: colors.textSecondary,
  },
  detailShowMoreBtn: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  detailShowMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailDetailsSection: {
    marginTop: 8,
    paddingTop: 14,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  detailTaxonomyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 14,
  },
  detailTaxonomyItem: {
    width: Math.floor((SCREEN_WIDTH - 40 - 16) / 2),
    backgroundColor: 'transparent',
  },
  moreFromCard: {
    width: 158,
    backgroundColor: 'transparent',
  },
  moreFromImageWrap: {
    width: 158,
    height: 196,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    position: 'relative',
  },
  moreFromImage: {
    width: '100%',
    height: '100%',
  },
  moreFromVideoBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreFromPricePill: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    maxWidth: '88%',
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  moreFromPriceText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  detailTaxonomyLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  detailTaxonomyValue: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 19,
    marginBottom: 2,
  },
  detailTaxonomyToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    paddingVertical: 8,
    marginTop: 6,
  },
  detailTaxonomyToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  detailSellerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailSellerCardAvatarWrap: {
    position: 'relative',
    width: 46,
    height: 46,
  },
  detailSellerCardAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  detailSellerCardAvatarPlaceholder: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailSellerCardAvatarText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  detailSellerCardInfo: {
    flex: 1,
    marginLeft: 12,
  },
  detailSellerCardName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailVerifiedBadge: {
    width: 16,
    height: 16,
    marginLeft: 5,
  },
  detailSellerCardSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  detailFollowSellerBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: colors.primaryBg,
  },
  detailFollowSellerBtnActive: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailFollowSellerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryText,
  },
  detailFollowSellerBtnTextActive: {
    color: colors.textPrimary,
  },
  detailBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 14,
    backgroundColor: colors.navBg,
    borderTopWidth: 1,
    borderTopColor: colors.navBorder,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  detailBottomPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    gap: 12,
  },
  detailBottomPriceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailBottomPriceLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  detailBottomPriceText: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  detailBottomSellerBox: {
    alignItems: 'center',
    marginRight: 16,
  },
  detailBottomAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  detailBottomAvatarPlaceholder: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  detailBottomAvatarText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  detailBottomSellerLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  detailBottomActionsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailSecondaryActionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.outlineStroke,
    backgroundColor: colors.secondaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailSecondaryActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.secondaryText,
  },
  detailPrimaryActionBtn: {
    flex: 1.25,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailPrimaryActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },
  detailCallActionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailCallActionText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.primaryText,
    letterSpacing: 0.2,
  },
  detailOrderActionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.secondaryBg,
    borderWidth: 2,
    borderColor: colors.outlineStroke,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailOrderActionText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.secondaryText,
    letterSpacing: 0.2,
  },
  detailOrderActionBtnSent: {
    backgroundColor: 'rgba(5, 150, 105, 0.12)',
    borderColor: '#059669',
  },
  detailOrderActionBtnConfirmed: {
    backgroundColor: 'rgba(5, 150, 105, 0.16)',
    borderColor: '#059669',
  },
  detailOrderActionTextSent: {
    color: '#059669',
  },
  detailSellerCardMainTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  detailPrivateReportNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  detailPrivateReportNoticeText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  detailReviewsSection: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  detailReviewsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginBottom: 12,
  },
  detailReviewsTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  detailReviewCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
  },
  detailReviewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailReviewAuthorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  detailReviewAvatarImg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceElevated,
    marginRight: 10,
  },
  detailReviewAuthorName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailReviewTime: {
    fontSize: 11.5,
    color: colors.textMuted,
    marginTop: 1,
  },
  detailReviewStarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailReviewTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  detailReviewTagPill: {
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  detailReviewTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  detailReviewBodyText: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textPrimary,
    marginTop: 8,
  },
  detailReviewsToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    marginTop: 4,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailReviewsToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  detailMoreCircleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.secondaryBg,
    borderWidth: 2,
    borderColor: colors.outlineStroke,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreSheetInlineRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 310,
  },
  moreSheetBackdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  moreSheetCard: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 16,
  },
  moreSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 16,
  },
  moreSheetProductRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginBottom: 14,
  },
  moreSheetThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  moreSheetProductTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  moreSheetProductPrice: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textSecondary,
    marginTop: 2,
  },
  moreSheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  moreSheetTopCircularRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    paddingVertical: 10,
  },
  moreSheetTopCircularItem: {
    alignItems: 'center',
    width: 92,
  },
  moreSheetTopCirclePrimary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  moreSheetTopCircleSecondary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  moreSheetTopCircleActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  moreSheetTopCircularLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  moreSheetDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginTop: 10,
    marginBottom: 14,
  },
  moreSheetSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  moreSheetSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  moreSheetAvailabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  moreSheetAvailabilityBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreSheetAvailabilityBtnActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  moreSheetAvailabilityBtnSold: {
    backgroundColor: '#DC2626',
    borderColor: '#DC2626',
  },
  moreSheetAvailabilityText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  moreSheetAvailabilityTextActive: {
    color: colors.primaryText,
    fontWeight: '800',
  },
  moreSheetDeleteBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.3)',
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  moreSheetDeleteText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#DC2626',
  },
  moreSheetShareHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 12,
  },
  moreSheetSocialRailScroll: {
    gap: 14,
    paddingRight: 8,
    paddingBottom: 4,
  },
  moreSheetSocialItem: {
    alignItems: 'center',
    width: 60,
  },
  moreSheetSocialCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  moreSheetThreadsOuterRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#000000',
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  moreSheetThreadsInnerCircle: {
    width: '100%',
    height: '100%',
    borderRadius: 23,
    backgroundColor: '#000000',
    borderWidth: 1.8,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreSheetXGlyph: {
    fontSize: 21,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  moreSheetSocialLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },

  // -------------------------------------------------------------
  // DEDICATED FULL-SCREEN REPORT PAGE
  // -------------------------------------------------------------
  reportPageContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  reportPageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  reportPageBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportPageTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  reportPageScroll: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  reportSubTitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 14,
  },
  reportListingPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  reportListingThumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: colors.border,
  },
  reportListingInfo: {
    flex: 1,
    marginLeft: 12,
  },
  reportListingTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  reportListingPrice: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 1,
  },
  reportListingSeller: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  reportSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  reportReasonsList: {
    marginBottom: 16,
    gap: 8,
  },
  reportReasonItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  reportReasonItemSelected: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  reportReasonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  reportReasonLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
  },
  reportReasonLabelSelected: {
    color: colors.danger,
    fontWeight: '700',
  },
  reportRadioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportRadioCircleSelected: {
    borderColor: colors.danger,
  },
  reportRadioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  reportTextInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    color: colors.textPrimary,
    minHeight: 74,
    textAlignVertical: 'top',
  },
  reportCharCount: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: 4,
    marginBottom: 16,
  },
  reportActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
    marginBottom: 10,
  },
  reportCancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportCancelButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  reportSubmitButton: {
    flex: 1.5,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  reportSubmitButtonDisabled: {
    backgroundColor: colors.textMuted,
    shadowOpacity: 0,
    elevation: 0,
  },
  reportSubmitButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },

  // -------------------------------------------------------------
  // DEDICATED FULL-SCREEN REVIEW PAGE
  // -------------------------------------------------------------
  ratingPageContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  ratingPageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  ratingPageBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingPageTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  ratingPageScroll: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  ratingSubTitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 14,
  },
  ratingCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingSellerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ratingSellerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  ratingSellerAvatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingSellerAvatarText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  ratingSellerInfo: {
    flex: 1,
    marginLeft: 12,
  },
  ratingSellerName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  ratingSellerItem: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  ratingScorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(234, 179, 8, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
  },
  ratingScorePillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#EAB308',
  },
  ratingStarsContainer: {
    alignItems: 'center',
    paddingVertical: 14,
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ratingStarsTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  ratingStarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 8,
  },
  ratingStarTouch: {
    padding: 4,
  },
  ratingQualityLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  ratingSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  ratingTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  ratingTagPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ratingTagPillSelected: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  ratingTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  ratingTagTextSelected: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  ratingTextInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    color: colors.textPrimary,
    minHeight: 74,
    textAlignVertical: 'top',
  },
  ratingCharCount: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: 4,
    marginBottom: 16,
  },
  ratingActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
    marginBottom: 10,
  },
  ratingCancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingCancelButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  ratingSubmitButton: {
    flex: 1.5,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  ratingSubmitButtonDisabled: {
    backgroundColor: colors.textMuted,
    shadowOpacity: 0,
    elevation: 0,
  },
  ratingSubmitButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryText,
  },

  // -------------------------------------------------------------
  // FULL-PAGE CHECKOUT SCREEN (RIGHT-TO-LEFT PUSH)
  // -------------------------------------------------------------
  checkoutInlineRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 320,
  },
  checkoutBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.32)',
  },
  checkoutPageContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.bg,
  },
  checkoutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: colors.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  checkoutBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutHeaderTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  checkoutScrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  checkoutProductRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkoutProductImage: {
    width: 96,
    height: 96,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  checkoutProductInfo: {
    flex: 1,
    marginLeft: 16,
    justifyContent: 'center',
  },
  checkoutProductTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    lineHeight: 22,
  },
  checkoutSellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  checkoutSellerName: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textSecondary,
    flexShrink: 1,
  },
  checkoutPriceQtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    paddingVertical: 4,
  },
  checkoutLivePrice: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  checkoutStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.borderSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  checkoutStepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutStepperBtnDisabled: {
    opacity: 0.45,
  },
  checkoutStepperVal: {
    minWidth: 34,
    textAlign: 'center',
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  checkoutDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 18,
  },
  checkoutSection: {
    width: '100%',
  },
  checkoutSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  checkoutSectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  checkoutInlineAction: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  checkoutFulfillmentWrap: {
    flexDirection: 'row',
    backgroundColor: colors.borderSubtle,
    borderRadius: 14,
    padding: 4,
    gap: 6,
  },
  checkoutFulfillmentBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutFulfillmentBtnActive: {
    backgroundColor: colors.primaryBg,
  },
  checkoutFulfillmentText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  checkoutFulfillmentTextActive: {
    color: colors.primaryText,
  },
  checkoutPickupInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 12,
  },
  checkoutPickupInfoLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  checkoutPickupInfoValue: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  checkoutContactName: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  checkoutContactPhone: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 3,
  },
  checkoutInputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  checkoutInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.textPrimary,
  },
  checkoutChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 12,
  },
  checkoutChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checkoutChipSelected: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  checkoutChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  checkoutChipTextSelected: {
    color: colors.primaryText,
  },
  checkoutSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  checkoutSummaryLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.textSecondary,
    flexShrink: 1,
    marginRight: 12,
  },
  checkoutSummaryValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  checkoutSummaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle,
    marginVertical: 12,
  },
  checkoutSummaryTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  checkoutTotalLabel: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  checkoutTotalValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  checkoutFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  checkoutConfirmBtn: {
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 4,
  },
  checkoutConfirmBtnDisabled: {
    opacity: 0.45,
    shadowOpacity: 0,
    elevation: 0,
  },
  checkoutConfirmText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.primaryText,
  },
});
