import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import PagerView from 'react-native-pager-view';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as Contacts from 'expo-contacts';
import * as Notifications from 'expo-notifications';
import {
  registerDevicePushToken,
  unregisterDevicePushToken,
  sendPushNotification,
  fetchInAppNotifications,
  markInAppNotificationsRead,
  InAppNotificationRow,
  NotificationTapPayload,
} from '../../lib/notifications/pushService';
import { supabase } from '../../lib/core/supabase';
import { useTheme } from '../../lib/core/themeContext';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import { uploadListingPhoto, uploadSellerAvatar } from '../../lib/media/sellerStorage';
import {
  fetchAllSellersDirectory,
  fetchFollowingIds,
  followSeller,
  unfollowSeller,
  bulkFollowSellers,
  prefetchMutualFollowersForSellers,
  prefetchSellerPostsCounts,
  clearMutualFollowersCacheForViewer,
} from '../../lib/auth/followService';
import {
  BlockedRelationState,
  clearBlockCache,
  fetchBlockedRelationIds,
  getCachedBlockedRelation,
  hydrateBlockedRelationFromCache,
  subscribeToBlockChanges,
} from '../../lib/auth/blockService';
import {
  fetchActiveStories,
  markStoryViewed,
  StoryGroup,
} from '../../lib/media/storyService';
import {
  fetchWalletState,
  spendCoinsForBoost,
  WalletTransaction,
} from '../../lib/commerce/walletService';
import {
  trackListingEvent,
  recordUniqueListingView,
  fetchSellerAnalyticsEvents,
  fetchSellerFollowerStats,
  computeSellerAnalytics,
  parseDurationDays,
  getLocalDateKey,
  ListingEventRow,
  FollowerPeriodStats,
} from '../../lib/commerce/analyticsService';
import {
  hydrateBuyerOrders,
  normalizeOrderStatus,
  setLocalBuyerOrderStatus,
  updateSellerOrderStatus,
} from '../../lib/commerce/orderStatusStore';
import {
  autoRefreshContactsIfNeeded,
  syncContactsOnNia,
  disableContactSync,
  MatchedContactSeller,
} from '../../lib/auth/contactSyncService';
import { buildDynamicFeed } from '../../lib/commerce/feedAlgorithm';
import { PostFlowModal } from '../listings/PostFlowModal';
import { ProfileSettingsModal } from '../settings/profile-settings/ProfileSettingsModal';
import { WalletSettingsModal } from '../wallet/WalletSettingsModal';
import { CoinRechargeModal } from '../wallet/CoinRechargeModal';
import { BoostListingModal, BoostPlan } from '../listings/BoostListingModal';
import { ContactSyncModal, ContactSyncModalStage } from '../profile/ContactSyncModal';
import { PermissionsSetupModal, PERMISSIONS_PROMPTED_KEY } from '../profile/PermissionsSetupModal';
import { EditListingModal, EditListingPayload } from '../listings/EditListingModal';
import { EditProfileModal } from '../profile/EditProfileModal';
import { AccountSwitcherSheet } from '../profile/AccountSwitcherSheet';
import { AddAccountChoiceSheet } from '../profile/AddAccountChoiceSheet';
import { AccountSwitchResult, SavedAccountEntry } from '../../lib/auth/accountVault';
import { SearchExploreModal } from '../feed/SearchExploreModal';
import { ListingDetailModal } from '../listings/ListingDetailModal';
import { PublicProfileModal } from '../profile/PublicProfileModal';
import { UserConnectionsPage } from '../profile/UserConnectionsPage';
import { StoryItem } from '../feed/StoryViewerModal';
import { UploadProgressBar } from '../common/UploadProgressBar';
import { CenteredSuccessHud } from '../common/CenteredSuccessHud';
import { CreateFlowSheet } from '../common/CreateFlowSheet';
import { NotificationSummaryPopup } from '../common/NotificationSummaryPopup';
import { SlidePageOverlay } from '../common/SlidePageOverlay';
import { hydrateMediaRatioCache } from '../../lib/media/mediaRatioCache';
import { HomeFeedTab } from './tabs/HomeFeedTab';
import { ReelsTab } from './tabs/ReelsTab';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { WalletTab } from './tabs/WalletTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { NotificationsTab } from './tabs/NotificationsTab';
import { ProfileTab } from './tabs/ProfileTab';
import { OrderDetailScreen, OrderDetailData } from '../orders/OrderDetailScreen';
import { ReviewDetailScreen, ReviewDetailData } from '../orders/ReviewDetailScreen';
import { CallOptionsSheet } from '../calls/CallOptionsSheet';
import { useVoiceCall } from '../../lib/calls/voiceCallContext';
import {
  LiveBroadcasterScreen,
  LiveEndedSummaryPayload,
} from '../live/LiveBroadcasterScreen';
import { LiveViewerScreen } from '../live/LiveViewerScreen';
import { LiveAnalysisScreen } from '../live/LiveAnalysisScreen';
import {
  fetchActiveLiveStreams,
  fetchLiveStreamById,
  LiveStreamRecord,
  subscribeToActiveLiveStreams,
  subscribeToNewLiveStreams,
} from '../../lib/live/liveStreamService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const DETAIL_IMAGE_HEIGHT = Math.round(SCREEN_WIDTH * 1.08);
const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => Haptics.impactAsync(style);

const SWIPEABLE_TABS = ['home', 'reels', 'notifications', 'profile'] as const;
const handledNotificationIds = new Set<string>();

export const isListingBoostActive = (listing: any): boolean => {
  if (!listing || !listing.is_boosted) return false;
  if (!listing.boost_expires_at) return true;
  return new Date(listing.boost_expires_at).getTime() > Date.now();
};

export type SellerDashboardTab =
  | 'home'
  | 'reels'
  | 'coins'
  | 'analytics'
  | 'post'
  | 'notifications'
  | 'profile'
  | 'settings';
export type SocialFeedTab = 'for_you' | 'following';

interface SellerDashboardProps {
  seller: any;
  onSignOut: () => void;
  savedAccounts?: SavedAccountEntry[];
  onSwitchAccount?: (
    userId: string,
    pendingPayload?: NotificationTapPayload
  ) => Promise<AccountSwitchResult>;
  onStartAddAccount?: (options?: {
    intent?: 'existing' | 'create';
    prefillPhone?: string | null;
  }) => void;
  initialNotificationPayload?: NotificationTapPayload | null;
  onConsumeInitialNotification?: () => void;
  onProfileUpdatedInVault?: (updatedSeller: any) => void;
}

const CATEGORIES = [
  'Phones & Tablets',
  'Electronics & Computers',
  'Vehicles',
  'Fashion & Apparel',
  'Home, Furniture & Appliances',
  'Beauty & Personal Care',
  'Services',
  'Food & Agriculture',
  'Other',
];

const REPORT_REASONS = [
  { id: 'scam', label: 'Fraud, Scam or Suspicious Seller', icon: 'alert-circle-outline' },
  { id: 'price', label: 'Misleading Price or Fake Discount', icon: 'pricetag-outline' },
  { id: 'counterfeit', label: 'Counterfeit or Fake Replica', icon: 'shield-outline' },
  { id: 'prohibited', label: 'Prohibited, Illegal or Stolen Item', icon: 'ban-outline' },
  { id: 'wrong_info', label: 'Wrong Photos, Category or Condition', icon: 'images-outline' },
  { id: 'duplicate', label: 'Duplicate or Spam Listing', icon: 'copy-outline' },
  { id: 'other', label: 'Other Issue', icon: 'chatbox-ellipses-outline' },
];

const RATING_TAG_OPTIONS = [
  '⚡ Fast Response',
  '📦 Accurate Item',
  '🤝 Polite & Helpful',
  '🚚 Smooth Delivery',
  '💰 Fair Price',
  '🛡️ Trusted Seller',
];

const RATING_LABELS: Record<number, string> = {
  5: 'Excellent! Highly recommended',
  4: 'Good! Satisfied with the service',
  3: 'Average / Fair experience',
  2: 'Disappointing / Below expectations',
  1: 'Poor / Terrible experience',
};

const DURATION_OPTIONS = ['7 days', '14 days', '30 days', '60 days', '90 days'] as const;
type DurationOption = (typeof DURATION_OPTIONS)[number];

const NIA_COIN_SVG = require('../../assets/coin.svg');

const NiaCoinIcon: React.FC<{ size?: number; style?: any; opacity?: number }> = ({
  size = 20,
  style,
  opacity,
}) => (
  <Image
    source={NIA_COIN_SVG}
    style={[
      {
        width: size,
        height: size,
        ...(opacity !== undefined ? { opacity } : {}),
      },
      style,
    ]}
    contentFit="contain"
  />
);

const WALLET_MINIMAL_ACTIVE_SVG = require('../../assets/wallet-minimal-active.svg');
const WALLET_MINIMAL_INACTIVE_SVG = require('../../assets/wallet-minimal-inactive.svg');

const WalletMinimalIcon: React.FC<{ size?: number; active?: boolean; style?: any }> = ({
  size = 23,
  active = false,
  style,
}) => (
  <Image
    source={active ? WALLET_MINIMAL_ACTIVE_SVG : WALLET_MINIMAL_INACTIVE_SVG}
    style={[{ width: size, height: size }, style]}
    contentFit="contain"
  />
);

const COIN_PACKAGES = [
  {
    id: 'pack_starter',
    name: 'Starter Pack',
    coins: 500,
    bonus: 0,
    priceTzs: '5,000',
    priceNum: 5000,
    tag: null,
    highlight: false,
    utilityDesc: 'Starter coin top-up',
  },
  {
    id: 'pack_growth',
    name: 'Growth Pack',
    coins: 1500,
    bonus: 0,
    priceTzs: '15,000',
    priceNum: 15000,
    tag: null,
    highlight: false,
    utilityDesc: 'Growth coin top-up',
  },
  {
    id: 'pack_pro',
    name: 'Pro Merchant',
    coins: 3000,
    bonus: 0,
    priceTzs: '30,000',
    priceNum: 30000,
    tag: null,
    highlight: false,
    utilityDesc: 'Pro merchant top-up',
  },
  {
    id: 'pack_super',
    name: 'Super Store',
    coins: 7000,
    bonus: 0,
    priceTzs: '70,000',
    priceNum: 70000,
    tag: null,
    highlight: false,
    utilityDesc: 'Super store top-up',
  },
];

const PAYMENT_NETWORKS = [
  { id: 'M-Pesa', logo: require('../../assets/mobile networks/Vodacom.svg') },
  { id: 'Tigo Pesa', logo: require('../../assets/mobile networks/YAS.svg') },
  { id: 'Airtel Money', logo: require('../../assets/mobile networks/Airtel.svg') },
  { id: 'Halopesa', logo: require('../../assets/mobile networks/Halotel.svg') },
] as const;

export type WalletCurrency = 'TZS' | 'KES' | 'UGX' | 'RWF' | 'BIF' | 'NGN' | 'USD';

export const SUPPORTED_WALLET_CURRENCIES: Array<{
  code: WalletCurrency;
  name: string;
  country: string;
  flag: string;
  symbol: string;
}> = [
  { code: 'TZS', name: 'Tanzanian Shilling', country: 'Tanzania', flag: '🇹🇿', symbol: 'TSh' },
  { code: 'KES', name: 'Kenyan Shilling', country: 'Kenya', flag: '🇰🇪', symbol: 'KSh' },
  { code: 'UGX', name: 'Ugandan Shilling', country: 'Uganda', flag: '🇺🇬', symbol: 'USh' },
  { code: 'RWF', name: 'Rwandan Franc', country: 'Rwanda', flag: '🇷🇼', symbol: 'FRw' },
  { code: 'BIF', name: 'Burundian Franc', country: 'Burundi', flag: '🇧🇮', symbol: 'FBu' },
  { code: 'NGN', name: 'Nigerian Naira', country: 'Nigeria', flag: '🇳🇬', symbol: '₦' },
  { code: 'USD', name: 'US Dollar', country: 'United States', flag: '🇺🇸', symbol: '$' },
];

export const SellerDashboard: React.FC<SellerDashboardProps> = ({
  seller: initialSeller,
  onSignOut,
  savedAccounts = [],
  onSwitchAccount,
  onStartAddAccount,
  initialNotificationPayload = null,
  onConsumeInitialNotification,
  onProfileUpdatedInVault,
}) => {
  const insets = useSafeAreaInsets();
  const [currentSeller, setCurrentSeller] = useState<any>(initialSeller);
  const [activeTab, setActiveTab] = useState<SellerDashboardTab>('home');
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [showAddAccountChoice, setShowAddAccountChoice] = useState(false);

  useEffect(() => {
    hydrateMediaRatioCache();
  }, []);

  // Social Commerce Feed State
  const [feedTab, setFeedTab] = useState<SocialFeedTab>('for_you');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSearchCategory, setSelectedSearchCategory] = useState<string>('All');
  const [followedSellerIds, setFollowedSellerIds] = useState<string[]>([]);
  const [blockedRelation, setBlockedRelation] = useState<BlockedRelationState>(() =>
    getCachedBlockedRelation(initialSeller?.id)
  );
  const [blockedSuccessName, setBlockedSuccessName] = useState<string | null>(null);
  const [selectedStorySellerId, setSelectedStorySellerId] = useState<string | null>(null);
  const [userStories, setUserStories] = useState<StoryItem[]>([]);
  const [communityStoryGroups, setCommunityStoryGroups] = useState<StoryGroup[]>([]);
  const [isLoadingStories, setIsLoadingStories] = useState(true);
  const [postModalInitialMode, setPostModalInitialMode] = useState<'post' | 'story'>('post');
  const horizontalScrollRef = useRef<any>(null);

  // Track Home Feed vertical scroll offset for Instagram-style smart Home tap
  const homeScrollOffsetRef = useRef<number>(0);
  const lastHomeTapAtRef = useRef<number>(0);
  const handleHomeScroll = (event: any) => {
    const y = event?.nativeEvent?.contentOffset?.y;
    if (typeof y === 'number') {
      homeScrollOffsetRef.current = y;
    }
  };
  const handleScroll = (_event: any) => {};

  const handleSelectFeedTab = (tab: SocialFeedTab) => {
    triggerHaptic();
    setFeedTab(tab);
    setSelectedStorySellerId(null);
    if (tab === 'for_you') {
      horizontalScrollRef.current?.scrollTo({ x: 0, animated: true });
    } else {
      horizontalScrollRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: true });
    }
  };

  // Supabase Data (All social listings + real sellers directory + leads)
  const [listings, setListings] = useState<any[]>([]);
  const [allSellers, setAllSellers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [inAppNotifications, setInAppNotifications] = useState<InAppNotificationRow[]>([]);
  const [listingEvents, setListingEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshingTab, setRefreshingTab] = useState<
    'home' | 'reels' | 'notifications' | 'profile' | 'analytics' | null
  >(null);
  const [isProgrammaticHomeRefresh, setIsProgrammaticHomeRefresh] = useState(false);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPagerDraggingRef = useRef(false);

  const listingsRef = useRef<any[]>([]);
  const allSellersRef = useRef<any[]>([]);
  listingsRef.current = listings;
  allSellersRef.current = allSellers;

  const handleCleanSignOut = useCallback(async () => {
    try {
      await unregisterDevicePushToken(currentSeller?.id);
    } catch {}
    clearBlockCache();
    onSignOut();
  }, [currentSeller?.id, onSignOut]);

  const { activeCall, startInAppCall, openIncomingCallById } = useVoiceCall();

  const handleNotificationRoute = useCallback(
    async (rawData: NotificationTapPayload | Record<string, any> | undefined) => {
      if (!rawData || typeof rawData !== 'object') return;
      const targetRecipientId = rawData.recipientSellerId
        ? String(rawData.recipientSellerId).trim()
        : '';
      if (
        targetRecipientId &&
        currentSeller?.id &&
        targetRecipientId !== String(currentSeller.id) &&
        savedAccounts.some((a) => a.userId === targetRecipientId) &&
        onSwitchAccount
      ) {
        await onSwitchAccount(targetRecipientId, rawData as NotificationTapPayload);
        return;
      }

      const route = String(rawData.route || '');
      const type = String(rawData.type || '');
      const callId = rawData.callId ? String(rawData.callId) : '';
      const listingId = rawData.listingId ? String(rawData.listingId) : '';
      const sellerId = rawData.sellerId ? String(rawData.sellerId) : '';

      if (type === 'call' && callId) {
        const result = await openIncomingCallById(callId);
        if (result === 'opened') return;
        setActiveTab('notifications');
        return;
      }

      if ((type === 'live' || route === 'live') && rawData.liveStreamId) {
        const stream = await fetchLiveStreamById(String(rawData.liveStreamId));
        if (stream && stream.status === 'live') {
          setActiveLiveViewerStream(stream);
          return;
        }
        Alert.alert('Live Ended', 'This live stream has already ended.');
        return;
      }

      const orderStatusRaw = rawData.orderStatus
        ? String(rawData.orderStatus).toLowerCase()
        : '';
      if (
        route === 'order' ||
        (type === 'order' &&
          (orderStatusRaw === 'confirmed' ||
            orderStatusRaw === 'completed' ||
            orderStatusRaw === 'declined'))
      ) {
        let resolvedListing = listingId
          ? listingsRef.current.find((l) => String(l.id) === listingId) || null
          : null;
        if (!resolvedListing && listingId) {
          try {
            const { data } = await supabase
              .from('listings')
              .select(
                '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
              )
              .eq('id', listingId)
              .maybeSingle();
            if (data) resolvedListing = data;
          } catch {}
        }

        let resolvedSeller = sellerId
          ? allSellersRef.current.find((s) => String(s.id) === sellerId) ||
            resolvedListing?.sellers ||
            null
          : resolvedListing?.sellers || null;
        if (!resolvedSeller && sellerId) {
          try {
            const { data } = await supabase
              .from('sellers')
              .select('*')
              .eq('id', sellerId)
              .maybeSingle();
            if (data) resolvedSeller = data;
          } catch {}
        }

        const totalPriceNum =
          typeof rawData.priceTzs === 'number' && rawData.priceTzs > 0
            ? rawData.priceTzs
            : resolvedListing?.price_tzs
              ? Number(resolvedListing.price_tzs)
              : null;
        const itemTitle =
          rawData.listingTitle || resolvedListing?.title || 'Ordered Item';
        const productImage =
          rawData.listingImage ||
          resolvedListing?.thumbnail_url ||
          (Array.isArray(resolvedListing?.images) ? resolvedListing.images[0] : null) ||
          resolvedListing?.image_url ||
          null;
        const statusVal = normalizeOrderStatus(orderStatusRaw || 'confirmed');

        setActiveOrderDetail({
          id: rawData.orderId
            ? String(rawData.orderId)
            : `buyer-order-${listingId || Date.now()}`,
          leadId: rawData.orderId ? String(rawData.orderId) : null,
          viewerRole: 'buyer',
          autoOpenRating: statusVal === 'completed',
          orderStatus: statusVal,
          isDirectOrder: true,
          itemTitle,
          priceLabel: totalPriceNum ? `${totalPriceNum.toLocaleString()} TZS` : '',
          unitPriceNum: totalPriceNum,
          totalPriceNum,
          quantity: 1,
          fulfillment: null,
          productImage,
          listingId: listingId || null,
          matchedListing: resolvedListing || null,
          buyerId: null,
          buyerName: '',
          buyerAvatar: null,
          buyerPhone: null,
          sellerId:
            sellerId || (resolvedSeller?.id ? String(resolvedSeller.id) : null),
          sellerName: rawData.actorName || resolvedSeller?.full_name || 'Seller',
          sellerAvatar: rawData.actorAvatar || resolvedSeller?.avatar_url || null,
          sellerPhone:
            resolvedSeller?.phone || resolvedSeller?.whatsapp_phone || null,
          sellerVerified: Boolean(resolvedSeller?.is_verified),
          sellerLocation: resolvedSeller?.location || null,
          sellerObj: resolvedSeller || null,
          location: resolvedListing?.location || resolvedSeller?.location || null,
          quickTags: [],
          buyerNote: null,
          timeLabel: 'Just now',
        });
        return;
      }

      if (route === 'wallet' || type === 'wallet') {
        setActiveTab('coins');
        return;
      }

      if (
        (route === 'listing' ||
          (listingId && route !== 'notifications' && route !== 'profile')) &&
        listingId
      ) {
        const match = listingsRef.current.find((l) => String(l.id) === listingId);
        if (match) {
          setActiveDetailListing(match);
          return;
        }
        try {
          const { data: fetchedListing } = await supabase
            .from('listings')
            .select(
              '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
            )
            .eq('id', listingId)
            .maybeSingle();
          if (fetchedListing) {
            setActiveDetailListing(fetchedListing);
            return;
          }
        } catch {}
      }

      if ((route === 'profile' || type === 'follower' || type === 'review') && sellerId) {
        if (sellerId === currentSeller?.id) {
          setActiveTab('profile');
          return;
        }
        const matchedSeller = allSellersRef.current.find((s) => String(s.id) === sellerId);
        if (matchedSeller) {
          setActivePublicSeller(matchedSeller);
          return;
        }
        try {
          const { data: fetchedSeller } = await supabase
            .from('sellers')
            .select('*')
            .eq('id', sellerId)
            .maybeSingle();
          if (fetchedSeller) {
            setActivePublicSeller(fetchedSeller);
            return;
          }
        } catch {}
      }

      setActiveTab('notifications');
    },
    [currentSeller?.id, openIncomingCallById, savedAccounts, onSwitchAccount]
  );

  useEffect(() => {
    if (!initialNotificationPayload) return;
    onConsumeInitialNotification?.();
    const timer = setTimeout(() => {
      void handleNotificationRoute(initialNotificationPayload);
    }, 150);
    return () => clearTimeout(timer);
  }, [initialNotificationPayload, onConsumeInitialNotification, handleNotificationRoute]);

  // Register Expo Push token when seller logs in
  useEffect(() => {
    if (!currentSeller?.id) return;
    void registerDevicePushToken(String(currentSeller.id));
  }, [currentSeller?.id]);

  // Mark unread in-app notifications as read when opening Notifications tab
  useEffect(() => {
    if (activeTab !== 'notifications' || !currentSeller?.id) return;
    const hasUnread = inAppNotifications.some((n) => !n.is_read);
    if (!hasUnread) return;
    const updated = inAppNotifications.map((n) => ({ ...n, is_read: true }));
    setInAppNotifications(updated);
    persistNotificationsCache(String(currentSeller.id), updated);
    void markInAppNotificationsRead(String(currentSeller.id));
  }, [activeTab, currentSeller?.id, inAppNotifications]);

  // Listen for foreground pushes, foreground/background & cold-start push taps
  useEffect(() => {
    let responseSub: { remove: () => void } | null = null;
    let receivedSub: { remove: () => void } | null = null;
    try {
      receivedSub = Notifications.addNotificationReceivedListener((notification) => {
        const pushData = notification?.request?.content?.data as
          | NotificationTapPayload
          | undefined;
        if (pushData?.type === 'call' && pushData?.callId) {
          const targetRecipientId = pushData.recipientSellerId
            ? String(pushData.recipientSellerId).trim()
            : '';
          if (
            targetRecipientId &&
            currentSeller?.id &&
            targetRecipientId !== String(currentSeller.id) &&
            savedAccounts.some((a) => a.userId === targetRecipientId) &&
            onSwitchAccount
          ) {
            void onSwitchAccount(targetRecipientId, pushData);
            return;
          }
          void openIncomingCallById(String(pushData.callId));
        }

        const pushRecipientId = pushData?.recipientSellerId
          ? String(pushData.recipientSellerId).trim()
          : '';
        if (
          currentSeller?.id &&
          (!pushRecipientId || pushRecipientId === String(currentSeller.id))
        ) {
          void fetchInAppNotifications(String(currentSeller.id)).then((rows) => {
            if (rows.length > 0) {
              setInAppNotifications(rows);
              persistNotificationsCache(String(currentSeller.id), rows);
              const hasVisibleUnread = rows.some(
                (r) =>
                  !r.is_read &&
                  (!r.actor_id || !excludedSellerSetRef.current.has(String(r.actor_id)))
              );
              if (hasVisibleUnread) {
                triggerNotifSummaryPopup();
              }
            }
          });
        }
      });

      responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
        const notifId = response?.notification?.request?.identifier;
        if (notifId) {
          if (handledNotificationIds.has(notifId)) return;
          handledNotificationIds.add(notifId);
        }
        const data = response?.notification?.request?.content?.data as
          | NotificationTapPayload
          | undefined;
        void handleNotificationRoute(data);
      });

      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          const notifId = response?.notification?.request?.identifier;
          if (notifId) {
            if (handledNotificationIds.has(notifId)) return;
            handledNotificationIds.add(notifId);
          }
          const data = response?.notification?.request?.content?.data as
            | NotificationTapPayload
            | undefined;
          if (data) {
            void handleNotificationRoute(data);
          }
        })
        .catch(() => {});
    } catch {}

    return () => {
      try {
        receivedSub?.remove();
        responseSub?.remove();
      } catch {}
    };
  }, [handleNotificationRoute, currentSeller?.id, openIncomingCallById, savedAccounts, onSwitchAccount]);

  useEffect(() => {
    const sid = currentSeller?.id;
    if (sid) {
      void hydrateBlockedRelationFromCache(String(sid)).then((hydrated) => {
        setBlockedRelation(hydrated);
      });
    } else {
      setBlockedRelation({ blockedByMe: [], blockedMe: [], excludedIds: [] });
    }

    const unsubscribe = subscribeToBlockChanges((next) => {
      setBlockedRelation(next);
      if (next.excludedIds.length > 0) {
        const excluded = new Set(next.excludedIds);
        setFollowedSellerIds((prev) => prev.filter((id) => !excluded.has(String(id))));
        setSelectedStorySellerId((prev) => (prev && excluded.has(String(prev)) ? null : prev));
      }
    });
    return unsubscribe;
  }, [currentSeller?.id]);

  const excludedSellerSet = useMemo(
    () => new Set(blockedRelation.excludedIds.map(String)),
    [blockedRelation.excludedIds]
  );

  const visibleListings = useMemo(() => {
    if (excludedSellerSet.size === 0) return listings;
    return listings.filter(
      (item) => !excludedSellerSet.has(String(item.seller_id || item.sellers?.id || ''))
    );
  }, [listings, excludedSellerSet]);

  const visibleAllSellers = useMemo(() => {
    if (excludedSellerSet.size === 0) return allSellers;
    return allSellers.filter((s) => !excludedSellerSet.has(String(s.id)));
  }, [allSellers, excludedSellerSet]);

  const visibleCommunityStoryGroups = useMemo(() => {
    if (excludedSellerSet.size === 0) return communityStoryGroups;
    return communityStoryGroups.filter((g) => !excludedSellerSet.has(String(g.sellerId)));
  }, [communityStoryGroups, excludedSellerSet]);

  const lastProfilePrefetchSigRef = useRef('');
  useEffect(() => {
    const idSet = new Set<string>();
    for (const s of visibleAllSellers.slice(0, 50)) {
      if (s?.id && String(s.id) !== String(currentSeller?.id || '')) {
        idSet.add(String(s.id));
      }
    }
    for (const item of visibleListings.slice(0, 40)) {
      const sid = String(item?.seller_id || item?.sellers?.id || '');
      if (sid && sid !== String(currentSeller?.id || '') && !excludedSellerSet.has(sid)) {
        idSet.add(sid);
      }
    }
    for (const g of visibleCommunityStoryGroups.slice(0, 20)) {
      if (g?.sellerId && String(g.sellerId) !== String(currentSeller?.id || '')) {
        idSet.add(String(g.sellerId));
      }
    }
    const targetIds = Array.from(idSet).slice(0, 60);
    if (targetIds.length === 0) return;

    const sig = `${currentSeller?.id || ''}|${followedSellerIds.join(',')}|${blockedRelation.excludedIds.join(',')}|${targetIds.join(',')}`;
    if (lastProfilePrefetchSigRef.current === sig) return;
    lastProfilePrefetchSigRef.current = sig;

    void prefetchSellerPostsCounts(targetIds);
    if (currentSeller?.id) {
      void prefetchMutualFollowersForSellers(
        String(currentSeller.id),
        targetIds,
        followedSellerIds,
        blockedRelation.excludedIds
      );
    }
  }, [
    currentSeller?.id,
    visibleAllSellers,
    visibleListings,
    visibleCommunityStoryGroups,
    followedSellerIds,
    blockedRelation.excludedIds,
    excludedSellerSet,
  ]);

  const visibleInAppNotifications = useMemo(() => {
    if (excludedSellerSet.size === 0) return inAppNotifications;
    return inAppNotifications.filter(
      (n) => !n.actor_id || !excludedSellerSet.has(String(n.actor_id))
    );
  }, [inAppNotifications, excludedSellerSet]);

  const unreadNotificationsCount = useMemo(
    () => visibleInAppNotifications.filter((n) => !n.is_read).length,
    [visibleInAppNotifications]
  );

  const unreadCategoryCounts = useMemo(() => {
    const counts = { orders: 0, followers: 0, reviews: 0, other: 0 };
    for (const n of visibleInAppNotifications) {
      if (n.is_read) continue;
      if (n.type === 'order') counts.orders += 1;
      else if (n.type === 'follower') counts.followers += 1;
      else if (n.type === 'review') counts.reviews += 1;
      else counts.other += 1;
    }
    return counts;
  }, [visibleInAppNotifications]);

  const [showNotifSummaryPopup, setShowNotifSummaryPopup] = useState(false);
  const [activeOrderDetail, setActiveOrderDetail] = useState<OrderDetailData | null>(null);
  const [activeReviewDetail, setActiveReviewDetail] = useState<ReviewDetailData | null>(null);
  const [activeCallBackOrder, setActiveCallBackOrder] = useState<OrderDetailData | null>(null);
  const [updatingOrderStatusId, setUpdatingOrderStatusId] = useState<string | null>(null);
  const [isPagerDragging, setIsPagerDragging] = useState(false);

  useEffect(() => {
    if (currentSeller?.id) {
      void hydrateBuyerOrders(String(currentSeller.id));
    }
  }, [currentSeller?.id]);

  const handleUpdateOrderStatus = useCallback(
    async (order: OrderDetailData, nextStatus: 'confirmed' | 'completed' | 'declined') => {
      const leadId = order.leadId ? String(order.leadId) : '';
      if (!leadId || updatingOrderStatusId === leadId) return;

      setUpdatingOrderStatusId(leadId);
      try {
        const res = await updateSellerOrderStatus(leadId, nextStatus);
        if (!res.ok) {
          Alert.alert(
            'Update Failed',
            res.error || 'Could not update order status. Please try again.'
          );
          return;
        }

        const nowIso = new Date().toISOString();
        setLeads((prev) =>
          prev.map((l) =>
            String(l.id) === leadId
              ? { ...l, order_status: nextStatus, updated_at: nowIso }
              : l
          )
        );
        setActiveOrderDetail((prev) =>
          prev && (prev.leadId === leadId || prev.id === leadId)
            ? { ...prev, orderStatus: nextStatus }
            : prev
        );

        try {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {}

        if (
          order.buyerId &&
          (!currentSeller?.id || String(order.buyerId) !== String(currentSeller.id))
        ) {
          const sellerName = sanitizeDisplayName(currentSeller?.full_name, 'The seller');
          const itemTitle = order.itemTitle || 'your order';
          const priceSuffix = order.priceLabel ? ` (${order.priceLabel})` : '';

          let title = 'Order Update';
          let body = `${sellerName} updated your order for "${itemTitle}".`;
          const route: 'order' = 'order';

          if (nextStatus === 'confirmed') {
            title = 'Order Confirmed!';
            body = `${sellerName} confirmed your order for "${itemTitle}"${priceSuffix}.`;
          } else if (nextStatus === 'completed') {
            title = 'Order Completed!';
            body = `Your order for "${itemTitle}" is complete — tap to rate ${sellerName}.`;
          } else if (nextStatus === 'declined') {
            title = 'Order Unavailable';
            body = `${sellerName} couldn't fulfill your order for "${itemTitle}" right now.`;
          }

          void sendPushNotification({
            recipientSellerId: String(order.buyerId),
            actorSellerId: currentSeller?.id ? String(currentSeller.id) : null,
            type: 'order',
            channelId: 'orders',
            sound: 'nia_notif.wav',
            title,
            body,
            data: {
              route,
              orderId: leadId,
              orderStatus: nextStatus,
              listingId: order.listingId || undefined,
              listingTitle: itemTitle,
              listingImage: order.productImage || null,
              sellerId: currentSeller?.id ? String(currentSeller.id) : undefined,
              actorName: sellerName,
              actorAvatar: currentSeller?.avatar_url || null,
              priceTzs: order.totalPriceNum ?? null,
            },
          });
        }
      } finally {
        setUpdatingOrderStatusId((prev) => (prev === leadId ? null : prev));
      }
    },
    [
      updatingOrderStatusId,
      currentSeller?.id,
      currentSeller?.full_name,
      currentSeller?.avatar_url,
    ]
  );
  const mainPagerRef = useRef<PagerView | null>(null);
  const lastSyncedPagerIndexRef = useRef(0);
  const hasShownLaunchNotifPopupRef = useRef(false);
  const notifPopupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTabRef = useRef(activeTab);
  const hasBlockingOverlayRef = useRef(false);
  const excludedSellerSetRef = useRef(excludedSellerSet);
  excludedSellerSetRef.current = excludedSellerSet;

  const triggerNotifSummaryPopup = () => {
    if (activeTabRef.current === 'notifications' || hasBlockingOverlayRef.current) return;
    setShowNotifSummaryPopup(true);
    if (notifPopupTimerRef.current) {
      clearTimeout(notifPopupTimerRef.current);
    }
    notifPopupTimerRef.current = setTimeout(() => {
      notifPopupTimerRef.current = null;
      setShowNotifSummaryPopup(false);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (notifPopupTimerRef.current) {
        clearTimeout(notifPopupTimerRef.current);
        notifPopupTimerRef.current = null;
      }
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
    };
  }, []);

  // Analytics Duration Filter & Local Calendar Day Rollover Key (Thu 26 -> Fri 27)
  const [statsDuration, setStatsDuration] = useState<DurationOption>('7 days');
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getLocalDateKey(new Date()));
  const [showDurationDropdown, setShowDurationDropdown] = useState(false);
  const [durationDropdownPos, setDurationDropdownPos] = useState({ top: 120, right: 16 });
  const durationPillRef = useRef<any>(null);
  const [analyticsChartWidth, setAnalyticsChartWidth] = useState(150);
  const [postsSortFilter, setPostsSortFilter] = useState<'latest' | 'Views' | 'Calls' | 'Orders'>('latest');
  const [dbReportsCount, setDbReportsCount] = useState<number | null>(null);
  const [dbRatingScore, setDbRatingScore] = useState<number | null>(null);
  const [followerStats, setFollowerStats] = useState<FollowerPeriodStats | null>(null);

  // Privacy-First Contact Sync State (24h auto-refresh + Instagram/TikTok Centered Modal)
  const [matchedContacts, setMatchedContacts] = useState<MatchedContactSeller[]>([]);
  const [isContactsSynced, setIsContactsSynced] = useState<boolean>(false);
  const [isSyncingContacts, setIsSyncingContacts] = useState<boolean>(false);
  const [contactModalVisible, setContactModalVisible] = useState<boolean>(false);
  const [contactModalStage, setContactModalStage] = useState<ContactSyncModalStage>('syncing');
  const [contactModalError, setContactModalError] = useState<string | null>(null);
  const [showPermissionsSetupModal, setShowPermissionsSetupModal] = useState<boolean>(false);

  const visibleMatchedContacts = useMemo(() => {
    if (excludedSellerSet.size === 0) return matchedContacts;
    return matchedContacts.filter((c) => !excludedSellerSet.has(String(c.id)));
  }, [matchedContacts, excludedSellerSet]);

  // One-time post-login/onboarding permissions prompt (Photos, Camera, Contacts)
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const prompted = await AsyncStorage.getItem(PERMISSIONS_PROMPTED_KEY);
        if (prompted === 'true' || !active) return;

        const [mediaPerm, cameraPerm, contactsPerm] = await Promise.all([
          ImagePicker.getMediaLibraryPermissionsAsync(),
          ImagePicker.getCameraPermissionsAsync(),
          Contacts.getPermissionsAsync(),
        ]);

        if (
          mediaPerm.status === 'granted' &&
          cameraPerm.status === 'granted' &&
          contactsPerm.status === 'granted'
        ) {
          await AsyncStorage.setItem(PERMISSIONS_PROMPTED_KEY, 'true').catch(() => {});
          return;
        }

        if (active) {
          setShowPermissionsSetupModal(true);
        }
      } catch {
        // Non-blocking
      }
    }, 600);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const sid = currentSeller?.id;
    if (!sid) return;
    autoRefreshContactsIfNeeded(sid)
      .then((res) => {
        setIsContactsSynced(res.enabled);
        setMatchedContacts(res.matches);
      })
      .catch(() => {});
  }, [currentSeller?.id, todayDateKey]);

  const handleSyncContacts = useCallback(async () => {
    const sid = currentSeller?.id;
    if (!sid || isSyncingContacts) return;
    setIsSyncingContacts(true);
    setContactModalError(null);
    setContactModalStage('syncing');
    setContactModalVisible(true);
    try {
      const res = await syncContactsOnNia(sid, { interactive: true });
      if (res.permissionDenied) {
        setContactModalStage('permission_denied');
        return;
      }
      if (res.ok) {
        setIsContactsSynced(true);
        setMatchedContacts(res.matches);
        setContactModalStage('results');
      } else {
        setContactModalError(res.error || 'Could not sync contacts.');
        setContactModalStage('error');
      }
    } catch (err: any) {
      setContactModalError(err?.message || 'Could not sync contacts.');
      setContactModalStage('error');
    } finally {
      setIsSyncingContacts(false);
    }
  }, [currentSeller?.id, isSyncingContacts]);

  const handleFollowAllMatchedContacts = useCallback(
    async (targetIds: string[]) => {
      const myId = currentSeller?.id;
      if (!myId || targetIds.length === 0) return;

      const uniqueNew = targetIds.filter((id) => !followedSellerIds.includes(id));
      if (uniqueNew.length === 0) return;

      setFollowedSellerIds((prev) => [...prev, ...uniqueNew]);
      setCurrentSeller((prev: any) =>
        prev
          ? {
              ...prev,
              following_count: Number(prev.following_count || 0) + uniqueNew.length,
            }
          : prev
      );
      setAllSellers((prev) =>
        prev.map((s) =>
          uniqueNew.includes(s.id)
            ? { ...s, followers_count: Number(s.followers_count || 0) + 1 }
            : s
        )
      );

      bulkFollowSellers(myId, uniqueNew).catch(() => {});
    },
    [currentSeller?.id, followedSellerIds]
  );

  const handleToggleContactSync = useCallback(
    async (enable: boolean) => {
      const sid = currentSeller?.id;
      if (!sid) return;
      if (enable) {
        await handleSyncContacts();
      } else {
        await disableContactSync(sid);
        setIsContactsSynced(false);
        setMatchedContacts([]);
      }
    },
    [currentSeller?.id, handleSyncContacts]
  );

  // Coins & Wallet State (100% live from Supabase ledger)
  const [coinsBalance, setCoinsBalance] = useState<number>(
    Number(initialSeller?.coins_balance ?? 0)
  );
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [showRechargeModal, setShowRechargeModal] = useState<boolean>(false);
  const [selectedRechargePack, setSelectedRechargePack] = useState<any>(null);

  const refreshWallet = useCallback(async () => {
    const sid = currentSeller?.id;
    if (!sid) return;
    const wallet = await fetchWalletState(sid);
    setCoinsBalance(wallet.coinsBalance);
    setWalletTransactions(wallet.transactions);
  }, [currentSeller?.id]);

  // Realtime sync for wallet_transactions (instant update after Abliner webhook / boost / verification)
  useEffect(() => {
    const sid = currentSeller?.id;
    if (!sid) return;
    const channel = supabase
      .channel(`wallet_tx_${sid}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'wallet_transactions',
          filter: `seller_id=eq.${sid}`,
        },
        (payload) => {
          const newTx = payload.new as WalletTransaction | undefined;
          if (!newTx) return;
          setCoinsBalance(Number(newTx.balance_after ?? 0));
          setWalletTransactions((prev) =>
            prev.some((t) => t.id === newTx.id) ? prev : [newTx, ...prev]
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentSeller?.id]);

  // Wallet Settings & Currency State
  const [showWalletSettings, setShowWalletSettings] = useState<boolean>(false);
  const [walletCurrency, setWalletCurrency] = useState<WalletCurrency>('TZS');
  const [historyFilter, setHistoryFilter] = useState<'All' | 'topup' | 'boost' | 'verification'>('All');

  // Notifications Filter
  const [notifFilter, setNotifFilter] = useState<'all' | 'leads' | 'boosts' | 'updates'>('all');

  // Post Listing Flow Modal & Live Streaming State
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showPostModal, setShowPostModal] = useState(false);
  const [showLiveBroadcaster, setShowLiveBroadcaster] = useState(false);
  const [liveAnalysisSummary, setLiveAnalysisSummary] =
    useState<LiveEndedSummaryPayload | null>(null);
  const [activeLiveViewerStream, setActiveLiveViewerStream] =
    useState<LiveStreamRecord | null>(null);
  const [activeLiveStreams, setActiveLiveStreams] = useState<LiveStreamRecord[]>([]);
  const [ephemeralLiveBanner, setEphemeralLiveBanner] = useState<LiveStreamRecord | null>(null);
  const ephemeralLiveBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenLiveBannerIdsRef = useRef<Set<string>>(new Set());
  const [ephemeralPostBanner, setEphemeralPostBanner] = useState<{
    listingId: string;
    title: string;
    image: string | null;
    priceTzs: number | null;
    sellerName: string;
    sellerAvatar: string | null;
  } | null>(null);
  const ephemeralPostBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenPostBannerIdsRef = useRef<Set<string>>(new Set());
  const [reviewSuccessSellerName, setReviewSuccessSellerName] = useState<string | null>(null);
  const followedSellerIdsRef = useRef<string[]>([]);
  const showLiveBroadcasterRef = useRef(false);
  const activeLiveViewerStreamRef = useRef<LiveStreamRecord | null>(null);
  const currentSellerIdRef = useRef<string | null>(null);

  followedSellerIdsRef.current = followedSellerIds;
  showLiveBroadcasterRef.current = showLiveBroadcaster;
  activeLiveViewerStreamRef.current = activeLiveViewerStream;
  currentSellerIdRef.current = currentSeller?.id ? String(currentSeller.id) : null;

  const dismissEphemeralLiveBanner = useCallback(() => {
    if (ephemeralLiveBannerTimerRef.current) {
      clearTimeout(ephemeralLiveBannerTimerRef.current);
      ephemeralLiveBannerTimerRef.current = null;
    }
    setEphemeralLiveBanner(null);
  }, []);

  const dismissEphemeralPostBanner = useCallback(() => {
    if (ephemeralPostBannerTimerRef.current) {
      clearTimeout(ephemeralPostBannerTimerRef.current);
      ephemeralPostBannerTimerRef.current = null;
    }
    setEphemeralPostBanner(null);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchActiveLiveStreams().then((streams) => {
      if (active) setActiveLiveStreams(streams);
    });
    const unsubList = subscribeToActiveLiveStreams(() => {
      void fetchActiveLiveStreams().then((streams) => {
        if (!active) return;
        setActiveLiveStreams(streams);
        setEphemeralLiveBanner((prev) =>
          prev && !streams.some((s) => s.id === prev.id) ? null : prev
        );
      });
    });
    const unsubNew = subscribeToNewLiveStreams((stream) => {
      if (!active || !stream?.id) return;
      const hostId = String(stream.host_seller_id || '');
      if (!hostId || (currentSellerIdRef.current && hostId === currentSellerIdRef.current)) {
        return;
      }
      if (excludedSellerSetRef.current.has(hostId)) return;
      if (!followedSellerIdsRef.current.includes(hostId)) return;
      if (showLiveBroadcasterRef.current || activeLiveViewerStreamRef.current) return;
      if (seenLiveBannerIdsRef.current.has(stream.id)) return;

      seenLiveBannerIdsRef.current.add(stream.id);
      if (ephemeralLiveBannerTimerRef.current) {
        clearTimeout(ephemeralLiveBannerTimerRef.current);
      }
      setEphemeralLiveBanner(stream);
      ephemeralLiveBannerTimerRef.current = setTimeout(() => {
        ephemeralLiveBannerTimerRef.current = null;
        setEphemeralLiveBanner(null);
      }, 5500);
    });
    return () => {
      active = false;
      unsubList();
      unsubNew();
      if (ephemeralLiveBannerTimerRef.current) {
        clearTimeout(ephemeralLiveBannerTimerRef.current);
        ephemeralLiveBannerTimerRef.current = null;
      }
    };
  }, [currentSeller?.id]);
  const [postTitle, setPostTitle] = useState('');
  const [postPrice, setPostPrice] = useState('');
  const [postCategory, setPostCategory] = useState(CATEGORIES[0]);
  const [postDescription, setPostDescription] = useState('');
  const [postImageUri, setPostImageUri] = useState<string | null>(null);
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);

  // Edit Listing Modal
  const [selectedListing, setSelectedListing] = useState<any | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Boost Listing Modal
  const [boostListing, setBoostListing] = useState<any | null>(null);
  const [isBoosting, setIsBoosting] = useState(false);

  // Edit Profile Modal
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [editFullName, setEditFullName] = useState(initialSeller?.full_name || '');
  const [editPhone, setEditPhone] = useState(initialSeller?.phone || '');
  const [editLocation, setEditLocation] = useState(initialSeller?.location || '');
  const [editWhatsApp, setEditWhatsApp] = useState(initialSeller?.whatsapp_phone || initialSeller?.phone || '');
  const [editAvatarUri, setEditAvatarUri] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [locationSuggestions, setLocationSuggestions] = useState<any[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const locationSearchTimeoutRef = useRef<any>(null);

  // Listing Detail Modal State (Reference Design with Multi-Image Slider)
  const [activeDetailListing, setActiveDetailListing] = useState<any | null>(null);
  const [detailActiveImageIndex, setDetailActiveImageIndex] = useState(0);
  const [savedListingIds, setSavedListingIds] = useState<string[]>([]);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [isTaxonomyExpanded, setIsTaxonomyExpanded] = useState(false);
  const viewedListingIdsRef = useRef<Set<string>>(new Set());

  // Report Listing Flow State
  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState<string>('');
  const [reportDetails, setReportDetails] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [reportSubmittedSuccess, setReportSubmittedSuccess] = useState(false);

  // Rating Flow State
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [selectedRatingTags, setSelectedRatingTags] = useState<string[]>([]);
  const [ratingReview, setRatingReview] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [ratingSubmittedSuccess, setRatingSubmittedSuccess] = useState(false);

  // Direct In-App Order Flow State
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [orderBuyerName, setOrderBuyerName] = useState('');
  const [orderBuyerPhone, setOrderBuyerPhone] = useState('');
  const [orderLocation, setOrderLocation] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderSubmittedSuccess, setOrderSubmittedSuccess] = useState(false);

  // Settings Modal from Profile Gear
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const { theme: selectedTheme, setTheme: setSelectedTheme, colors } = useTheme();
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'sw'>('en');

  // Public Seller Profile Modal State & Navigation History Stack
  const [activePublicSeller, setActivePublicSeller] = useState<any>(null);
  const [profileHistoryStack, setProfileHistoryStack] = useState<Array<{ seller: any | null; returnToTab?: 'followers' | 'following' }>>([]);
  const [restorePublicConnectionsTab, setRestorePublicConnectionsTab] = useState<'followers' | 'following' | null>(null);
  const [restoreMyProfileConnectionsTab, setRestoreMyProfileConnectionsTab] = useState<'followers' | 'following' | null>(null);
  const [myConnectionsTab, setMyConnectionsTab] = useState<'followers' | 'following' | null>(null);

  useEffect(() => {
    if (restoreMyProfileConnectionsTab) {
      setMyConnectionsTab(restoreMyProfileConnectionsTab);
      setRestoreMyProfileConnectionsTab(null);
    }
  }, [restoreMyProfileConnectionsTab]);

  const handleOpenSellerWithHistory = (targetSeller: any, fromSeller: any | null, fromTab?: 'followers' | 'following') => {
    setProfileHistoryStack((prev) => [...prev, { seller: fromSeller, returnToTab: fromTab }]);
    setActivePublicSeller(targetSeller);
    setRestorePublicConnectionsTab(null);
  };

  const handleClosePublicProfile = () => {
    if (profileHistoryStack.length > 0) {
      const prevEntry = profileHistoryStack[profileHistoryStack.length - 1];
      setProfileHistoryStack((prev) => prev.slice(0, -1));

      if (prevEntry.seller) {
        // Return to previous visited seller and restore their followers/following list
        setActivePublicSeller(prevEntry.seller);
        setRestorePublicConnectionsTab(prevEntry.returnToTab || null);
      } else {
        // Return to My Profile and restore my followers/following list
        setActivePublicSeller(null);
        setRestoreMyProfileConnectionsTab(prevEntry.returnToTab || null);
      }
    } else {
      setActivePublicSeller(null);
      setRestorePublicConnectionsTab(null);
    }
  };

  const publicSellerListings = useMemo(() => {
    if (!activePublicSeller) return [];
    return visibleListings.filter((item) => item.seller_id === activePublicSeller.id);
  }, [visibleListings, activePublicSeller]);

  // Format price helper
  const formatTzs = (amount: number | string | undefined | null) => {
    if (amount === undefined || amount === null) return '0 TZS';
    const num = typeof amount === 'string' ? parseFloat(amount.replace(/[^0-9.]/g, '')) : amount;
    if (isNaN(num)) return '0 TZS';
    return `${num.toLocaleString('en-US')} TZS`;
  };

  // Format time ago helper
  const formatTimeAgo = (dateStr: string) => {
    if (!dateStr) return 'Recently';
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime();
      const mins = Math.floor(diffMs / 60000);
      if (mins < 60) return `${Math.max(1, mins)}m ago`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      return `${days}d ago`;
    } catch {
      return 'Recently';
    }
  };

  // Format location helper: uses first 2 parts (e.g. "Mongola ndege, Ukonga")
  const formatLocation = (locStr: string | null | undefined) => {
    if (!locStr) return '';
    const parts = locStr
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]}, ${parts[1]}`;
    }
    return parts[0] || '';
  };

  // Format joined date helper
  const formatJoinedDate = (dateStr?: string) => {
    if (!dateStr) return 'Joined November 2026';
    try {
      const d = new Date(dateStr);
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      return `Joined ${monthNames[d.getMonth()]} ${d.getFullYear()}`;
    } catch {
      return 'Joined November 2026';
    }
  };

  // Filter listings for the logged-in seller (for analytics and my inventory stats)
  const myListings = useMemo(() => {
    return listings.filter((l) => l.seller_id === currentSeller?.id);
  }, [listings, currentSeller?.id]);

  // Analytics All Posts Sorted by Active Filter (latest, Views, Calls, Orders)
  const sortedMyPosts = useMemo(() => {
    const list = [...myListings];
    if (postsSortFilter === 'Views') {
      return list.sort((a, b) => (Number(b.views_count) || 0) - (Number(a.views_count) || 0));
    }
    if (postsSortFilter === 'Calls') {
      return list.sort((a, b) => (Number(b.calls_count) || 0) - (Number(a.calls_count) || 0));
    }
    if (postsSortFilter === 'Orders') {
      return list.sort(
        (a, b) =>
          (Number(b.orders_count || b.texts_count) || 0) -
          (Number(a.orders_count || a.texts_count) || 0)
      );
    }
    // Default 'latest': newest first
    return list.sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [myListings, postsSortFilter]);

  // Dynamic Seed & Navigation Triggers
  const [refreshSeed, setRefreshSeed] = useState(0);
  const [homeScrollTrigger, setHomeScrollTrigger] = useState(0);
  const [pinnedRecentPostIds, setPinnedRecentPostIds] = useState<string[]>([]);

  // User Feed Algorithm Customization (Instagram-style Location & Interests)
  const [algorithmPrefs, setAlgorithmPrefs] = useState<any>(null);

  useEffect(() => {
    const sid = currentSeller?.id;
    const dbLoc = currentSeller?.algorithm_location || '';
    const dbSubcats = Array.isArray(currentSeller?.algorithm_subcategories)
      ? currentSeller.algorithm_subcategories
      : [];
    const dbCat = currentSeller?.algorithm_category || '';
    const dbStrict = Boolean(currentSeller?.algorithm_strict_location);

    if (dbLoc || dbSubcats.length > 0 || dbCat) {
      setAlgorithmPrefs({
        location: dbLoc,
        strictLocationOnly: dbStrict,
        selectedSubcategories: dbSubcats,
        selectedCategoryIds: dbCat ? [dbCat] : [],
      });
      return;
    }

    if (!sid) {
      setAlgorithmPrefs(null);
      return;
    }

    AsyncStorage.getItem(`@nia_algorithm_preferences_${sid}`).then((val) => {
      if (val) {
        try {
          setAlgorithmPrefs(JSON.parse(val));
        } catch {}
      } else {
        setAlgorithmPrefs(null);
      }
    });
  }, [
    currentSeller?.id,
    currentSeller?.algorithm_location,
    currentSeller?.algorithm_category,
    currentSeller?.algorithm_subcategories,
    currentSeller?.algorithm_strict_location,
  ]);

  // For You Feed listings (dynamic seeded discovery shuffle + category anti-clustering + boosted injection)
  const forYouListings = useMemo(() => {
    let sourceListings = visibleListings;

    if (algorithmPrefs) {
      const { location, strictLocationOnly, selectedSubcategories } = algorithmPrefs;
      const targetLoc = (location || '').trim().toLowerCase();

      // 1. Filter by location if specified
      if (targetLoc && strictLocationOnly) {
        const locationFiltered = sourceListings.filter((item) => {
          const itemLoc = (item.location || item.sellers?.location || '').toLowerCase();
          return itemLoc.includes(targetLoc);
        });
        if (locationFiltered.length > 0) {
          sourceListings = locationFiltered;
        }
      }

      // 2. Filter by selected subcategories if any are chosen
      if (Array.isArray(selectedSubcategories) && selectedSubcategories.length > 0) {
        const subcatTerms = selectedSubcategories.map((s: string) => s.toLowerCase());
        const categoryFiltered = sourceListings.filter((item) => {
          const itemSubcat = (item.subcategory || '').toLowerCase();
          const itemCat = (item.category || '').toLowerCase();
          const itemTitle = (item.title || '').toLowerCase();

          return subcatTerms.some((term: string) => {
            if (
              term.includes('phone') &&
              (itemTitle.includes('phone') ||
                itemTitle.includes('iphone') ||
                itemTitle.includes('samsung') ||
                itemSubcat.includes('phone'))
            ) {
              return true;
            }
            if (
              term.includes('laptop') &&
              (itemTitle.includes('laptop') ||
                itemTitle.includes('macbook') ||
                itemTitle.includes('thinkpad') ||
                itemTitle.includes('dell') ||
                itemTitle.includes('hp') ||
                itemSubcat.includes('laptop'))
            ) {
              return true;
            }
            return itemSubcat.includes(term) || itemCat.includes(term) || itemTitle.includes(term);
          });
        });

        if (categoryFiltered.length > 0) {
          sourceListings = categoryFiltered;
        }
      }
    }

    const dynamicList = buildDynamicFeed(sourceListings, {
      userId: currentSeller?.id || 'guest',
      refreshSeed,
      isBoostActive: (item) => isListingBoostActive(item),
    });

    if (pinnedRecentPostIds.length === 0) {
      return dynamicList;
    }

    const pinnedSet = new Set(pinnedRecentPostIds);
    const byId = new Map(dynamicList.map((item) => [String(item.id), item]));
    const pinnedTop = pinnedRecentPostIds
      .map((id) => byId.get(id))
      .filter((item): item is any => Boolean(item));
    const rest = dynamicList.filter((item) => !pinnedSet.has(String(item.id)));
    return [...pinnedTop, ...rest];
  }, [visibleListings, currentSeller?.id, refreshSeed, algorithmPrefs, pinnedRecentPostIds]);

  // Following Feed listings (only followed sellers + story filter)
  const followingListings = useMemo(() => {
    let result = visibleListings.filter((item) => followedSellerIds.includes(item.seller_id));
    if (selectedStorySellerId) {
      result = result.filter((item) => item.seller_id === selectedStorySellerId);
    }
    return result;
  }, [visibleListings, followedSellerIds, selectedStorySellerId]);

  // Filtered search listings for the dedicated Instagram Explore / Search page
  const searchResults = useMemo(() => {
    let result = [...visibleListings];
    if (selectedSearchCategory && selectedSearchCategory !== 'All') {
      result = result.filter(
        (item) => (item.category || '').toLowerCase() === selectedSearchCategory.toLowerCase()
      );
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((item) => {
        const titleMatch = (item.title || '').toLowerCase().includes(q);
        const descMatch = (item.description || '').toLowerCase().includes(q);
        const sellerMatch = (item.sellers?.full_name || '').toLowerCase().includes(q);
        const categoryMatch = (item.category || '').toLowerCase().includes(q);
        return titleMatch || descMatch || sellerMatch || categoryMatch;
      });
    }
    return result;
  }, [visibleListings, selectedSearchCategory, searchQuery]);

  // Followed sellers list for circular stories row (only revealed when user follows at least one seller)
  const followedSellers = useMemo(() => {
    if (followedSellerIds.length === 0) return [];
    const map = new Map<string, any>();
    visibleListings.forEach((item) => {
      if (
        item.sellers &&
        item.sellers.id &&
        followedSellerIds.includes(item.sellers.id) &&
        !map.has(item.sellers.id)
      ) {
        map.set(item.sellers.id, item.sellers);
      }
    });
    return Array.from(map.values());
  }, [visibleListings, followedSellerIds]);

  // Production Batch Pagination & Instant Local Cache State
  const FEED_PAGE_SIZE = 12;
  const FEED_CACHE_KEY = '@nia_cached_feed_listings_v1';
  const STORIES_CACHE_KEY = '@nia_cached_stories_v1';
  const NOTIFS_CACHE_KEY = '@nia_cached_notifications_v1';
  const [feedPage, setFeedPage] = useState(0);
  const [hasMoreListings, setHasMoreListings] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const persistNotificationsCache = (
    sellerId: string | null | undefined,
    rows: InAppNotificationRow[]
  ) => {
    if (!sellerId) return;
    AsyncStorage.setItem(
      NOTIFS_CACHE_KEY,
      JSON.stringify({
        sellerId: String(sellerId),
        savedAt: Date.now(),
        notifications: rows.slice(0, 60),
      })
    ).catch(() => {});
  };

  const persistStoriesCache = (
    sellerId: string | null | undefined,
    own: StoryItem[],
    groups: StoryGroup[]
  ) => {
    AsyncStorage.setItem(
      STORIES_CACHE_KEY,
      JSON.stringify({
        sellerId: sellerId || null,
        savedAt: Date.now(),
        ownStories: own,
        communityGroups: groups,
      })
    ).catch(() => {});
  };

  // Instant Stale-While-Revalidate Cache Hydration on cold start (0ms feed + stories display)
  useEffect(() => {
    AsyncStorage.getItem(FEED_CACHE_KEY)
      .then((cached) => {
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setListings((prev) => (prev.length === 0 ? parsed : prev));
            setLoading(false);
          }
        }
      })
      .catch(() => {});

    AsyncStorage.getItem(STORIES_CACHE_KEY)
      .then((cached) => {
        if (!cached) return;
        const parsed = JSON.parse(cached);
        const nowMs = Date.now();
        const isFresh24h = (st: StoryItem) => {
          const t = st?.createdAt ? new Date(st.createdAt).getTime() : 0;
          return Number.isFinite(t) && t > 0 && nowMs - t < 24 * 60 * 60 * 1000;
        };
        const freshOwn: StoryItem[] =
          parsed?.sellerId &&
          currentSeller?.id &&
          String(parsed.sellerId) === String(currentSeller.id) &&
          Array.isArray(parsed.ownStories)
            ? parsed.ownStories.filter(isFresh24h)
            : [];
        const freshGroups: StoryGroup[] = Array.isArray(parsed?.communityGroups)
          ? parsed.communityGroups
              .map((g: StoryGroup) => ({
                ...g,
                stories: Array.isArray(g?.stories) ? g.stories.filter(isFresh24h) : [],
              }))
              .filter((g: StoryGroup) => g.stories.length > 0)
          : [];

        if (freshOwn.length > 0) {
          setUserStories((prev) => (prev.length === 0 ? freshOwn : prev));
        }
        if (freshGroups.length > 0) {
          setCommunityStoryGroups((prev) => (prev.length === 0 ? freshGroups : prev));
        }
        if (freshOwn.length > 0 || freshGroups.length > 0) {
          setIsLoadingStories(false);
        }
      })
      .catch(() => {});

    AsyncStorage.getItem(NOTIFS_CACHE_KEY)
      .then((cached) => {
        if (!cached) return;
        const parsed = JSON.parse(cached);
        if (
          parsed?.sellerId &&
          currentSeller?.id &&
          String(parsed.sellerId) === String(currentSeller.id) &&
          Array.isArray(parsed.notifications)
        ) {
          setInAppNotifications((prev) => (prev.length === 0 ? parsed.notifications : prev));
        }
      })
      .catch(() => {});
  }, []);

  // Fetch Page 1 Supabase data (Batch Paginated — 12 posts at a time)
  const fetchDashboardData = async () => {
    try {
      const sellerId = currentSeller?.id;

      // Launch active stories & notifications immediately in parallel (never wait behind directory or wallet queries)
      if (sellerId) {
        fetchInAppNotifications(sellerId)
          .then((notifsData) => {
            setInAppNotifications(notifsData);
            persistNotificationsCache(sellerId, notifsData);
            if (!hasShownLaunchNotifPopupRef.current) {
              hasShownLaunchNotifPopupRef.current = true;
              const hasVisibleUnread = notifsData.some(
                (n) =>
                  !n.is_read &&
                  (!n.actor_id || !excludedSellerSetRef.current.has(String(n.actor_id)))
              );
              if (hasVisibleUnread) {
                triggerNotifSummaryPopup();
              }
            }
          })
          .catch(() => {});
      }

      fetchActiveStories(sellerId, followedSellerIds)
        .then((storiesData) => {
          if (sellerId) {
            setUserStories(storiesData.ownStories);
          }
          setCommunityStoryGroups(storiesData.communityGroups);
          setIsLoadingStories(false);
          persistStoriesCache(
            sellerId,
            sellerId ? storiesData.ownStories : [],
            storiesData.communityGroups
          );
        })
        .catch(() => {
          setIsLoadingStories(false);
        });

      fetchActiveLiveStreams()
        .then((streams) => setActiveLiveStreams(streams))
        .catch(() => {});

      // 1. Refresh seller record + live following graph + full real sellers directory + live wallet + block graph
      if (sellerId) {
        const [refreshedRes, followingIds, directory, walletData, blockState] = await Promise.all([
          supabase.from('sellers').select('*').eq('id', sellerId).maybeSingle(),
          fetchFollowingIds(sellerId),
          fetchAllSellersDirectory(sellerId, 80),
          fetchWalletState(sellerId),
          fetchBlockedRelationIds(sellerId),
        ]);

        if (refreshedRes.data) {
          setCurrentSeller(refreshedRes.data);
        }
        setBlockedRelation(blockState);
        const excludedSet = new Set(blockState.excludedIds);
        const cleanFollowing = followingIds.filter((id) => !excludedSet.has(String(id)));
        setFollowedSellerIds(cleanFollowing);
        setAllSellers(directory);
        setCoinsBalance(walletData.coinsBalance);
        setWalletTransactions(walletData.transactions);

        // Re-prioritize community story rings if followed graph updated
        const followedSet = new Set(cleanFollowing);
        setCommunityStoryGroups((prev) =>
          [...prev].sort((a, b) => {
            if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
            const aFol = followedSet.has(a.sellerId);
            const bFol = followedSet.has(b.sellerId);
            if (aFol !== bFol) return aFol ? -1 : 1;
            return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
          })
        );
      } else {
        const directory = await fetchAllSellersDirectory(null, 80);
        setAllSellers(directory);
      }

      // Check and expire outdated boosts in db via rpc asynchronously
      try {
        supabase.rpc('expire_outdated_boosts').then(() => {});
      } catch {}

      // 2. Fetch Page 1 (latest 12 listings) + ensure current seller's own listings are included
      const { data: page1Data, error: listErr } = await supabase
        .from('listings')
        .select('*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)')
        .order('created_at', { ascending: false })
        .range(0, FEED_PAGE_SIZE - 1);

      if (!listErr && page1Data) {
        let mergedListings = [...page1Data];

        // Keep seller's own listings hydrated for ProfileTab even if older than latest 12 global posts
        if (sellerId) {
          const { data: ownListingsData } = await supabase
            .from('listings')
            .select('*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)')
            .eq('seller_id', sellerId)
            .order('created_at', { ascending: false })
            .limit(30);

          if (ownListingsData && ownListingsData.length > 0) {
            const seen = new Set(mergedListings.map((l) => l.id));
            ownListingsData.forEach((ownItem) => {
              if (!seen.has(ownItem.id)) {
                mergedListings.push(ownItem);
              }
            });
          }
        }

        setListings(mergedListings);
        setFeedPage(1);
        setHasMoreListings(page1Data.length === FEED_PAGE_SIZE);

        // Persist latest page to local cache for instant next launch
        AsyncStorage.setItem(FEED_CACHE_KEY, JSON.stringify(mergedListings.slice(0, 20))).catch(() => {});
      }

      // 3. Fetch buyer leads & direct orders scoped to the logged-in seller
      if (sellerId) {
        const { data: leadsData } = await supabase
          .from('buyer_leads')
          .select('*')
          .eq('seller_id', sellerId)
          .order('created_at', { ascending: false })
          .limit(30);

        if (leadsData) {
          setLeads(leadsData);
        }
      } else {
        setLeads([]);
      }

      // 4. Fetch time-series listing events + follower growth stats for selected duration window
      if (sellerId) {
        const durationDays = parseDurationDays(statsDuration);
        const [eventsData, followerData] = await Promise.all([
          fetchSellerAnalyticsEvents(sellerId, durationDays),
          fetchSellerFollowerStats(sellerId, durationDays),
        ]);
        setListingEvents(eventsData);
        setFollowerStats(followerData);

        // 5. Fetch seller reports and ratings from database
        try {
          const { count: reportsCount } = await supabase
            .from('reports')
            .select('*', { count: 'exact', head: true })
            .eq('seller_id', sellerId);
          if (reportsCount !== null && reportsCount !== undefined) {
            setDbReportsCount(reportsCount);
          }
        } catch {}

        try {
          const { data: ratingsData } = await supabase
            .from('seller_reviews')
            .select('rating')
            .eq('seller_id', sellerId);
          if (ratingsData && ratingsData.length > 0) {
            const avg =
              ratingsData.reduce((acc: number, r: any) => acc + (Number(r.rating) || 0), 0) /
              ratingsData.length;
            setDbRatingScore(avg);
          } else {
            // New seller with 0 real reviews always starts at 0.0
            setDbRatingScore(0);
          }
        } catch {}
      }
    } catch (err) {
      console.warn('[dashboard] Fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();

    // Supabase Realtime WebSocket listener (Decoupled to eliminate thundering herd)
    const channel = supabase
      .channel('seller-social-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'listings' }, (payload: any) => {
        // Only refetch if the current seller created/modified the post
        if (payload?.new?.seller_id === currentSeller?.id || payload?.old?.seller_id === currentSeller?.id) {
          fetchDashboardData();
        }
        // Ephemeral in-app banner when a followed seller creates a new active post (never written to Notifications tab)
        if (payload?.eventType === 'INSERT' && payload?.new?.id) {
          const row = payload.new;
          const postId = String(row.id);
          const sellerId = row.seller_id ? String(row.seller_id) : '';
          if (
            row.status === 'active' &&
            sellerId &&
            (!currentSellerIdRef.current || sellerId !== currentSellerIdRef.current) &&
            !excludedSellerSetRef.current.has(sellerId) &&
            followedSellerIdsRef.current.includes(sellerId) &&
            !showLiveBroadcasterRef.current &&
            !activeLiveViewerStreamRef.current &&
            !seenPostBannerIdsRef.current.has(postId)
          ) {
            seenPostBannerIdsRef.current.add(postId);
            const matchedSeller = allSellersRef.current.find(
              (s) => String(s.id) === sellerId
            );
            const postImage =
              row.thumbnail_url ||
              (Array.isArray(row.images) ? row.images[0] : null) ||
              row.image_url ||
              null;
            if (ephemeralPostBannerTimerRef.current) {
              clearTimeout(ephemeralPostBannerTimerRef.current);
            }
            setEphemeralPostBanner({
              listingId: postId,
              title: String(row.title || 'New item'),
              image: postImage,
              priceTzs: typeof row.price_tzs === 'number' ? row.price_tzs : null,
              sellerName: sanitizeDisplayName(
                matchedSeller?.full_name,
                'A seller you follow'
              ),
              sellerAvatar: matchedSeller?.avatar_url || null,
            });
            ephemeralPostBannerTimerRef.current = setTimeout(() => {
              ephemeralPostBannerTimerRef.current = null;
              setEphemeralPostBanner(null);
            }, 5500);
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sellers' }, (payload: any) => {
        if (payload?.new?.id === currentSeller?.id) {
          fetchDashboardData();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'buyer_leads' }, (payload: any) => {
        const row = payload?.new;
        if (!row) return;

        if (payload?.eventType === 'INSERT') {
          if (row.seller_id && currentSeller?.id && String(row.seller_id) === String(currentSeller.id)) {
            setLeads((prev) => {
              if (prev.some((l) => String(l.id) === String(row.id))) return prev;
              return [row, ...prev];
            });
            fetchDashboardData();
          }
          if (
            row.buyer_id &&
            currentSeller?.id &&
            String(row.buyer_id) === String(currentSeller.id) &&
            row.matched_listing_id
          ) {
            setLocalBuyerOrderStatus(
              String(currentSeller.id),
              String(row.matched_listing_id),
              normalizeOrderStatus(row.order_status),
              row.id ? String(row.id) : undefined
            );
          }
        } else if (payload?.eventType === 'UPDATE') {
          if (row.seller_id && currentSeller?.id && String(row.seller_id) === String(currentSeller.id)) {
            setLeads((prev) =>
              prev.map((l) => (String(l.id) === String(row.id) ? { ...l, ...row } : l))
            );
            setActiveOrderDetail((prev) =>
              prev && (prev.leadId === String(row.id) || prev.id === String(row.id))
                ? { ...prev, orderStatus: normalizeOrderStatus(row.order_status) }
                : prev
            );
          }
          if (
            row.buyer_id &&
            currentSeller?.id &&
            String(row.buyer_id) === String(currentSeller.id) &&
            row.matched_listing_id
          ) {
            setLocalBuyerOrderStatus(
              String(currentSeller.id),
              String(row.matched_listing_id),
              normalizeOrderStatus(row.order_status),
              row.id ? String(row.id) : undefined
            );
          }
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload: any) => {
        const row = payload?.new as InAppNotificationRow | undefined;
        if (!row?.id || !currentSeller?.id || String(row.recipient_id) !== String(currentSeller.id)) {
          return;
        }
        setInAppNotifications((prev) => {
          if (prev.some((existing) => String(existing.id) === String(row.id))) return prev;
          const next = [row, ...prev];
          persistNotificationsCache(String(currentSeller.id), next);
          return next;
        });
        if (
          !row.is_read &&
          (!row.actor_id || !excludedSellerSetRef.current.has(String(row.actor_id)))
        ) {
          triggerNotifSummaryPopup();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, () => {
        fetchActiveStories(currentSeller?.id, followedSellerIds)
          .then((res) => {
            setUserStories(res.ownStories);
            setCommunityStoryGroups(res.communityGroups);
            setIsLoadingStories(false);
            persistStoriesCache(currentSeller?.id, res.ownStories, res.communityGroups);
          })
          .catch(() => {});
      })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'listing_events' },
        (payload: any) => {
          const ev = payload?.new as ListingEventRow | undefined;
          if (ev && ev.seller_id === currentSeller?.id) {
            setListingEvents((prev) => (prev.some((e: any) => e.id === ev.id) ? prev : [ev, ...prev]));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentSeller?.id]);

  // Re-fetch analytics events + follower growth whenever duration or calendar day changes
  useEffect(() => {
    const sid = currentSeller?.id;
    if (!sid) return;
    const durationDays = parseDurationDays(statsDuration);
    Promise.all([
      fetchSellerAnalyticsEvents(sid, durationDays),
      fetchSellerFollowerStats(sid, durationDays),
    ])
      .then(([eventsData, followerData]) => {
        setListingEvents(eventsData);
        setFollowerStats(followerData);
      })
      .catch(() => {});
  }, [currentSeller?.id, statsDuration, todayDateKey]);

  // Automatic midnight / foreground rollover check (when user wakes up on a new day)
  useEffect(() => {
    const checkRollover = () => {
      const currentKey = getLocalDateKey(new Date());
      setTodayDateKey((prev) => (prev !== currentKey ? currentKey : prev));
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkRollover();
    });
    const timer = setInterval(checkRollover, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  const handleTabRefresh = async (
    tab: 'home' | 'reels' | 'notifications' | 'profile' | 'analytics',
    options?: { programmatic?: boolean }
  ) => {
    if (isPagerDraggingRef.current || refreshingTab === tab) return;

    const isProgrammaticHome = tab === 'home' && Boolean(options?.programmatic);
    setRefreshingTab(tab);
    if (isProgrammaticHome) {
      setIsProgrammaticHomeRefresh(true);
    }

    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
    refreshTimeoutRef.current = setTimeout(() => {
      refreshTimeoutRef.current = null;
      setRefreshingTab((cur) => (cur === tab ? null : cur));
      if (isProgrammaticHome) {
        setIsProgrammaticHomeRefresh(false);
      }
    }, 8000);

    const sellerId = currentSeller?.id ? String(currentSeller.id) : null;
    try {
      if (tab === 'notifications') {
        if (sellerId) {
          const [leadsRes, notifsData] = await Promise.all([
            supabase
              .from('buyer_leads')
              .select('*')
              .eq('seller_id', sellerId)
              .order('created_at', { ascending: false })
              .limit(30),
            fetchInAppNotifications(sellerId),
            hydrateBuyerOrders(sellerId),
          ]);
          if (leadsRes?.data) {
            setLeads(leadsRes.data);
          }
          if (Array.isArray(notifsData)) {
            setInAppNotifications(notifsData);
            persistNotificationsCache(sellerId, notifsData);
          }
        }
        return;
      }

      if (tab === 'profile') {
        if (sellerId) {
          const [sellerRes, ownListingsRes, storiesData, walletData] = await Promise.all([
            supabase.from('sellers').select('*').eq('id', sellerId).maybeSingle(),
            supabase
              .from('listings')
              .select(
                '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
              )
              .eq('seller_id', sellerId)
              .order('created_at', { ascending: false })
              .limit(30),
            fetchActiveStories(sellerId, followedSellerIds),
            fetchWalletState(sellerId),
          ]);

          if (sellerRes?.data) {
            setCurrentSeller(sellerRes.data);
          }
          if (Array.isArray(ownListingsRes?.data) && ownListingsRes.data.length > 0) {
            setListings((prev) => {
              const byId = new Map<string, any>();
              prev.forEach((item) => {
                if (item?.id) byId.set(String(item.id), item);
              });
              ownListingsRes.data.forEach((ownItem: any) => {
                if (ownItem?.id) byId.set(String(ownItem.id), ownItem);
              });
              return Array.from(byId.values());
            });
          }
          if (storiesData) {
            setUserStories(storiesData.ownStories);
            setCommunityStoryGroups(storiesData.communityGroups);
            persistStoriesCache(
              sellerId,
              storiesData.ownStories,
              storiesData.communityGroups
            );
          }
          if (walletData) {
            setCoinsBalance(walletData.coinsBalance);
            setWalletTransactions(walletData.transactions);
          }
        }
        return;
      }

      if (tab === 'home' || tab === 'reels') {
        setRefreshSeed((prev) => prev + 1);
      }
      if (isProgrammaticHome) {
        await Promise.all([
          fetchDashboardData(),
          new Promise((resolve) => setTimeout(resolve, 650)),
        ]);
      } else {
        await fetchDashboardData();
      }
    } catch (err) {
      console.warn(`[dashboard] ${tab} refresh error:`, err);
    } finally {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
      setRefreshingTab((cur) => (cur === tab ? null : cur));
      if (isProgrammaticHome) {
        setIsProgrammaticHomeRefresh(false);
      }
    }
  };

  // Infinite Scroll: Load next batch of 12 listings when user approaches bottom
  const handleLoadMoreListings = async () => {
    if (isLoadingMore || !hasMoreListings || loading) return;
    setIsLoadingMore(true);
    try {
      const from = feedPage * FEED_PAGE_SIZE;
      const to = from + FEED_PAGE_SIZE - 1;

      const { data: nextBatch, error } = await supabase
        .from('listings')
        .select('*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)')
        .order('created_at', { ascending: false })
        .range(from, to);

      if (!error && nextBatch) {
        if (nextBatch.length > 0) {
          setListings((prev) => {
            const existingIds = new Set(prev.map((item) => item.id));
            const uniqueNew = nextBatch.filter((item) => !existingIds.has(item.id));
            return [...prev, ...uniqueNew];
          });
          setFeedPage((prev) => prev + 1);
        }
        setHasMoreListings(nextBatch.length === FEED_PAGE_SIZE);
      }
    } catch {
      // Silently fail pagination; user can retry on next scroll
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Toggle Follow / Unfollow seller (Optimistic UI + live Supabase seller_follows sync)
  const handleToggleFollow = (sellerId: string, sellerName: string) => {
    const myId = currentSeller?.id;
    if (!sellerId || sellerId === myId) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);

    const isCurrentlyFollowing = followedSellerIds.includes(sellerId);
    const delta = isCurrentlyFollowing ? -1 : 1;

    clearMutualFollowersCacheForViewer(myId);
    setFollowedSellerIds((prev) =>
      isCurrentlyFollowing ? prev.filter((id) => id !== sellerId) : [...prev, sellerId]
    );
    setCurrentSeller((prev: any) =>
      prev
        ? { ...prev, following_count: Math.max(0, Number(prev.following_count || 0) + delta) }
        : prev
    );
    setAllSellers((prev) =>
      prev.map((s) =>
        s.id === sellerId
          ? { ...s, followers_count: Math.max(0, Number(s.followers_count || 0) + delta) }
          : s
      )
    );

    if (myId) {
      if (isCurrentlyFollowing) {
        unfollowSeller(myId, sellerId).catch(() => {});
      } else {
        followSeller(myId, sellerId).catch(() => {});
        const myName = sanitizeDisplayName(currentSeller?.full_name, 'Someone');
        void sendPushNotification({
          recipientSellerId: String(sellerId),
          actorSellerId: String(myId),
          type: 'follower',
          channelId: 'social',
          title: myName,
          body: `${myName} started following you.`,
          data: {
            route: 'profile',
            sellerId: String(myId),
            actorName: myName,
            actorAvatar: currentSeller?.avatar_url || null,
            actorPhone: currentSeller?.phone || currentSeller?.whatsapp_phone || null,
          },
        });
      }
    }
  };

  // Contact seller directly (Call or SMS)
  const handleContactSellerPhone = (phone: string) => {
    triggerHaptic();
    if (!phone) {
      Alert.alert('Contact Seller', 'Phone number not available for this seller.');
      return;
    }
    Linking.openURL(`tel:${phone}`);
  };

  const handleContactSellerSms = (phone: string, itemTitle: string) => {
    triggerHaptic();
    if (!phone) {
      Alert.alert('Contact Seller', 'SMS contact not available for this seller.');
      return;
    }
    Linking.openURL(`sms:${phone}?body=Habari, nimeona tangazo lako la ${itemTitle} kwenye Nia.`);
  };

  const handleRecordListingView = useCallback(
    (item: any) => {
      if (!item?.id) return;
      const listingId = String(item.id);
      const itemSellerId = item.seller_id || item.sellers?.id;

      // Never count creator self-views
      if (currentSeller?.id && itemSellerId && String(currentSeller.id) === String(itemSellerId)) {
        return;
      }

      if (viewedListingIdsRef.current.has(listingId)) return;
      viewedListingIdsRef.current.add(listingId);

      recordUniqueListingView({
        listingId,
        sellerId: itemSellerId,
        currentSellerId: currentSeller?.id,
        currentViewsCount: item.views_count,
      }).then((res) => {
        if (!res.counted && typeof res.viewsCount !== 'number') return;
        const resolveNextCount = (prevCount?: number | null) =>
          typeof res.viewsCount === 'number'
            ? res.viewsCount
            : (prevCount || 0) + 1;

        setListings((prev) =>
          prev.map((l) =>
            String(l.id) === listingId ? { ...l, views_count: resolveNextCount(l.views_count) } : l
          )
        );
        setActiveDetailListing((prev: any) =>
          prev && String(prev.id) === listingId
            ? { ...prev, views_count: resolveNextCount(prev.views_count) }
            : prev
        );
      });
    },
    [currentSeller?.id]
  );

  // Listing Detail Action Handlers
  const handleOpenListingDetail = (item: any) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setActiveDetailListing(item);
    setDetailActiveImageIndex(0);
    setIsDescriptionExpanded(false);
    setIsTaxonomyExpanded(false);
    handleRecordListingView(item);
  };

  const handleDetailImageScroll = (event: any) => {
    const contentOffsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffsetX / SCREEN_WIDTH);
    if (index !== detailActiveImageIndex && index >= 0) {
      setDetailActiveImageIndex(index);
    }
  };

  const handleToggleSaveListing = (targetListingId?: string) => {
    const targetId =
      typeof targetListingId === 'string' && targetListingId
        ? targetListingId
        : activeDetailListing?.id;
    if (!targetId) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setSavedListingIds((prev) => {
      const exists = prev.includes(targetId);
      if (exists) {
        return prev.filter((id) => id !== targetId);
      } else {
        return [...prev, targetId];
      }
    });
  };

  const handleDetailCall = () => {
    if (!activeDetailListing) return;
    const seller = activeDetailListing.sellers || {};
    const phone = seller.phone || seller.whatsapp_phone;
    if (!phone) {
      Alert.alert('Contact Seller', 'Phone number not available for this seller.');
      return;
    }
    triggerHaptic();
    setListings((prev) =>
      prev.map((l) => (l.id === activeDetailListing.id ? { ...l, calls_count: (l.calls_count || 0) + 1 } : l))
    );
    try {
      supabase
        .from('listings')
        .update({ calls_count: (activeDetailListing.calls_count || 0) + 1 })
        .eq('id', activeDetailListing.id)
        .then(() => {});
    } catch {}
    trackListingEvent({
      listingId: String(activeDetailListing.id),
      sellerId: activeDetailListing.seller_id || seller.id,
      eventType: 'call',
      currentSellerId: currentSeller?.id,
    }).then((ev) => {
      if (ev && ev.seller_id === currentSeller?.id) {
        setListingEvents((prev) => (prev.some((e: any) => e.id === ev.id) ? prev : [ev, ...prev]));
      }
    });
    Linking.openURL(`tel:${phone}`);
  };

  const handleOpenOrderModal = () => {
    if (!activeDetailListing) return;
    triggerHaptic();
    setOrderBuyerName(currentSeller?.full_name || '');
    setOrderBuyerPhone(currentSeller?.phone || currentSeller?.whatsapp_phone || '');
    setOrderLocation(currentSeller?.location || '');
    setOrderNotes('');
    setOrderSubmittedSuccess(false);
    setShowOrderModal(true);
  };

  const handleCloseOrderModal = () => {
    triggerHaptic();
    setShowOrderModal(false);
    setOrderSubmittedSuccess(false);
  };

  const handleSubmitOrder = async () => {
    if (!orderBuyerPhone.trim()) {
      Alert.alert('Phone Required', 'Please enter your contact phone number so the seller can arrange delivery.');
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingOrder(true);

    try {
      const listing = activeDetailListing;
      const targetSeller = listing.sellers || {};
      const targetSellerId = listing.seller_id || targetSeller.id;
      const priceRaw = listing.price_tzs || listing.price || 0;
      const priceNum = typeof priceRaw === 'number' 
        ? priceRaw 
        : parseInt(String(priceRaw).replace(/[^0-9]/g, ''), 10) || null;

      const orderPayload: any = {
        buyer_id: currentSeller?.id ? String(currentSeller.id) : null,
        buyer_phone: orderBuyerPhone.trim(),
        item_requested: listing.title || 'Product Item',
        category: listing.category || 'general',
        budget_tzs: priceNum,
        location: orderLocation.trim() || 'Dar es Salaam',
        status: 'direct_order',
        order_status: 'pending',
        source: 'app-order',
        seller_id: targetSellerId || null,
        matched_listing_id: listing.id,
        matched_at: new Date().toISOString(),
        claimed_count: 1,
        max_claims: 1,
        claimed_seller_ids: targetSellerId ? [targetSellerId] : [],
        notes: [
          orderBuyerName.trim() ? `Buyer: ${orderBuyerName.trim()}` : '',
          orderNotes.trim() ? `Notes: ${orderNotes.trim()}` : '',
        ].filter(Boolean).join(' | ') || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_at: new Date().toISOString(),
      };

      const { error } = await supabase.from('buyer_leads').insert([orderPayload]);
      if (error) {
        throw error;
      }

      // Increment orders / inquiries count on listing + log time-series order event
      try {
        await supabase
          .from('listings')
          .update({ texts_count: (listing.texts_count || 0) + 1 })
          .eq('id', listing.id);
      } catch {}
      trackListingEvent({
        listingId: String(listing.id),
        sellerId: targetSellerId,
        eventType: 'order',
        currentSellerId: currentSeller?.id,
      }).then((ev) => {
        if (ev && ev.seller_id === currentSeller?.id) {
          setListingEvents((prev) => (prev.some((e: any) => e.id === ev.id) ? prev : [ev, ...prev]));
        }
      });

      // Update local state if needed
      setListings((prev) =>
        prev.map((l) => (l.id === listing.id ? { ...l, texts_count: (l.texts_count || 0) + 1 } : l))
      );

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setOrderSubmittedSuccess(true);
    } catch (err: any) {
      console.error('Order submission error:', err);
      Alert.alert('Order Failed', err?.message || 'Could not place order. Please try again or call the seller directly.');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleOrderWhatsAppChat = () => {
    if (!activeDetailListing) return;
    const seller = activeDetailListing.sellers || {};
    const phone = seller.whatsapp_phone || seller.phone;
    if (!phone) {
      handleCloseOrderModal();
      return;
    }
    triggerHaptic();
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    const priceText = formatTzs(activeDetailListing.price_tzs || activeDetailListing.price);
    const orderMessage = `Habari ${seller.full_name || ''}, nimeweka oda ya "${activeDetailListing.title}" (${priceText}) kwenye Nia App. Namba yangu ni ${orderBuyerPhone}.`;

    const whatsappUrl = `whatsapp://send?phone=${cleanPhone}&text=${encodeURIComponent(orderMessage)}`;
    Linking.canOpenURL(whatsappUrl)
      .then((supported) => {
        if (supported) {
          Linking.openURL(whatsappUrl);
        } else {
          Linking.openURL(`sms:${phone}?body=${encodeURIComponent(orderMessage)}`);
        }
      })
      .catch(() => {
        Linking.openURL(`sms:${phone}?body=${encodeURIComponent(orderMessage)}`);
      });
  };

  const handleDetailSms = () => {
    if (!activeDetailListing) return;
    const seller = activeDetailListing.sellers || {};
    const phone = seller.phone || seller.whatsapp_phone;
    if (!phone) {
      Alert.alert('Contact Seller', 'SMS contact not available for this seller.');
      return;
    }
    triggerHaptic();
    setListings((prev) =>
      prev.map((l) => (l.id === activeDetailListing.id ? { ...l, texts_count: (l.texts_count || 0) + 1 } : l))
    );
    try {
      supabase
        .from('listings')
        .update({ texts_count: (activeDetailListing.texts_count || 0) + 1 })
        .eq('id', activeDetailListing.id)
        .then(() => {});
    } catch {}
    trackListingEvent({
      listingId: String(activeDetailListing.id),
      sellerId: activeDetailListing.seller_id || seller.id,
      eventType: 'sms',
      currentSellerId: currentSeller?.id,
    });
    Linking.openURL(`sms:${phone}?body=Habari, nimeona tangazo lako la "${activeDetailListing.title}" kwenye Nia.`);
  };

  const handleShareDetail = async () => {
    if (!activeDetailListing) return;
    triggerHaptic();
    try {
      await Share.share({
        message: `Check out ${activeDetailListing.title} for ${formatTzs(activeDetailListing.price_tzs || activeDetailListing.price)} on Nia!\nhttps://nia.co.tz/p/${activeDetailListing.id}`,
      });
    } catch (e) {}
  };

  // Report Listing Flow Handlers
  const handleOpenReportModal = () => {
    triggerHaptic();
    setSelectedReportReason('');
    setReportDetails('');
    setReportSubmittedSuccess(false);
    setShowReportModal(true);
  };

  const handleCloseReportModal = () => {
    triggerHaptic();
    setShowReportModal(false);
    setReportSubmittedSuccess(false);
    setSelectedReportReason('');
    setReportDetails('');
  };

  const handleSubmitReport = async () => {
    if (!selectedReportReason) {
      Alert.alert('Select Reason', 'Please select a reason for reporting this product.');
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingReport(true);
    try {
      const listingId = activeDetailListing.id;
      const newReportsCount = (activeDetailListing.reports_count || 0) + 1;

      // 1. Increment reports_count on listings in Supabase
      try {
        await supabase
          .from('listings')
          .update({
            reports_count: newReportsCount,
            updated_at: new Date().toISOString(),
          })
          .eq('id', listingId);
      } catch (err) {
        console.warn('Could not update reports_count:', err);
      }

      // 2. Insert detailed report record into listing_reports (or fallback to reports)
      try {
        await supabase.from('listing_reports').insert({
          listing_id: listingId,
          seller_id: activeDetailListing.seller_id,
          reporter_id: currentSeller?.id || null,
          reason: selectedReportReason,
          details: reportDetails.trim() || null,
          created_at: new Date().toISOString(),
        });
      } catch {
        try {
          await supabase.from('reports').insert({
            listing_id: listingId,
            seller_id: activeDetailListing.seller_id,
            reason: selectedReportReason,
            details: reportDetails.trim() || null,
            created_at: new Date().toISOString(),
          });
        } catch {}
      }

      // 3. Update local state
      setListings((prev) =>
        prev.map((l) => (l.id === listingId ? { ...l, reports_count: newReportsCount } : l))
      );
      setActiveDetailListing((prev: any) =>
        prev && prev.id === listingId ? { ...prev, reports_count: newReportsCount } : prev
      );

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setReportSubmittedSuccess(true);
    } catch (err: any) {
      Alert.alert('Submission Error', err?.message || 'Could not submit report. Please try again.');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // Rating Flow Handlers
  const handleOpenRatingModal = () => {
    triggerHaptic();
    setSelectedRating(0);
    setSelectedRatingTags([]);
    setRatingReview('');
    setRatingSubmittedSuccess(false);
    setShowRatingModal(true);
  };

  const handleCloseRatingModal = () => {
    triggerHaptic();
    setShowRatingModal(false);
    setRatingSubmittedSuccess(false);
    setSelectedRating(0);
    setSelectedRatingTags([]);
    setRatingReview('');
  };

  const handleToggleRatingTag = (tag: string) => {
    triggerHaptic();
    setSelectedRatingTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmitRating = async () => {
    if (!selectedRating) {
      Alert.alert('Select Rating', 'Please tap on a star to select a rating score.');
      return;
    }
    if (!activeDetailListing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSubmittingRating(true);
    try {
      const sellerId = activeDetailListing.seller_id || activeDetailListing.sellers?.id;
      const listingId = String(activeDetailListing.id);
      if (!sellerId) {
        throw new Error('Missing seller information.');
      }

      const tagText = selectedRatingTags.length > 0 ? selectedRatingTags.join(' · ') : '';
      const noteText = ratingReview.trim();
      const combinedComment =
        tagText && noteText
          ? `${tagText}\n${noteText}`
          : noteText || tagText || null;

      const { error: insertError } = await supabase.from('seller_reviews').insert({
        seller_id: sellerId,
        listing_id: listingId,
        rating: selectedRating,
        comment: combinedComment,
        reviewer_phone: currentSeller?.phone || currentSeller?.whatsapp_phone || null,
        reviewer_name: sanitizeDisplayName(currentSeller?.full_name, 'Verified Buyer'),
      });
      if (insertError) throw insertError;

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setRatingSubmittedSuccess(true);
    } catch (err: any) {
      Alert.alert('Submission Error', err?.message || 'Could not submit rating. Please try again.');
    } finally {
      setIsSubmittingRating(false);
    }
  };

  // Analytics Aggregates (100% live from public.listing_events + seller_follows + seller's listings)
  const stats = useMemo(
    () =>
      computeSellerAnalytics({
        myListings,
        events: listingEvents as ListingEventRow[],
        duration: statsDuration,
        followerStats,
        fallbackFollowersCount: Number(currentSeller?.followers_count || 0),
      }),
    [myListings, listingEvents, statsDuration, todayDateKey, followerStats, currentSeller?.followers_count]
  );

  // Reports count from DB or seller record
  const resolvedReportsCount = useMemo(() => {
    if (dbReportsCount !== null && dbReportsCount !== undefined) {
      return dbReportsCount;
    }
    if (currentSeller?.reports_count !== null && currentSeller?.reports_count !== undefined) {
      return Number(currentSeller.reports_count) || 0;
    }
    return stats.totalReports || 0;
  }, [dbReportsCount, currentSeller?.reports_count, stats.totalReports]);

  // Rating score from real public.seller_ratings rows first (defaults to 0.0 for new sellers with 0 reviews)
  const resolvedRatingScore = useMemo(() => {
    if (dbRatingScore !== null && dbRatingScore !== undefined) {
      return dbRatingScore > 0 ? dbRatingScore.toFixed(1) : '0.0';
    }
    const reviewsCount = Number(currentSeller?.reviews_count ?? 0);
    if (reviewsCount <= 0) {
      return '0.0';
    }
    if (currentSeller?.rating_score !== null && currentSeller?.rating_score !== undefined) {
      const num = Number(currentSeller.rating_score);
      return !isNaN(num) && num > 0 ? num.toFixed(1) : '0.0';
    }
    return '0.0';
  }, [dbRatingScore, currentSeller?.reviews_count, currentSeller?.rating_score]);

  // Image Picking
  const handleSelectPostImage = () => {
    triggerHaptic();
    Alert.alert('Add Listing Photo', 'Select image source:', [
      {
        text: 'Camera',
        onPress: async () => {
          const { status } = await ImagePicker.requestCameraPermissionsAsync();
          if (status !== 'granted') {
            Alert.alert('Permission Denied', 'Camera permission is required.');
            return;
          }
          const res = await ImagePicker.launchCameraAsync({
            allowsEditing: true,
            aspect: [4, 3],
            quality: 0.85,
          });
          if (!res.canceled && res.assets[0]?.uri) {
            setPostImageUri(res.assets[0].uri);
          }
        },
      },
      {
        text: 'Photo Gallery',
        onPress: async () => {
          const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (status !== 'granted') {
            Alert.alert('Permission Denied', 'Media library permission is required.');
            return;
          }
          const res = await ImagePicker.launchImageLibraryAsync({
            allowsEditing: true,
            aspect: [4, 3],
            quality: 0.85,
          });
          if (!res.canceled && res.assets[0]?.uri) {
            setPostImageUri(res.assets[0].uri);
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Submit New Listing to Supabase
  const handleCreateListing = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    if (!postTitle.trim()) {
      Alert.alert('Title Required', 'Please enter a title for your product.');
      return;
    }
    const cleanPrice = parseFloat(postPrice.replace(/[^0-9.]/g, ''));
    if (!cleanPrice || isNaN(cleanPrice)) {
      Alert.alert('Invalid Price', 'Please enter a valid price in TZS.');
      return;
    }

    setIsSubmittingPost(true);
    try {
      let finalImageUrl =
        'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp';

      if (postImageUri) {
        const uploadResult = await uploadListingPhoto(postImageUri, currentSeller?.id);
        finalImageUrl = uploadResult.url;
      }

      const { data: newListing, error: insertError } = await supabase
        .from('listings')
        .insert({
          seller_id: currentSeller?.id,
          title: postTitle.trim().toUpperCase(),
          price_tzs: cleanPrice,
          category: postCategory.toLowerCase().replace(/[^a-z0-9]/g, '_'),
          description: postDescription.trim() || null,
          images: [finalImageUrl],
          condition: 'used_good',
          status: 'active',
          views_count: 0,
          calls_count: 0,
          texts_count: 0,
          reports_count: 0,
          location: currentSeller?.location || 'Dar es Salaam, Tanzania',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select('*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)')
        .single();

      if (insertError) throw insertError;

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setShowPostModal(false);
      setPostTitle('');
      setPostPrice('');
      setPostDescription('');
      setPostImageUri(null);

      // Prepend to listings and switch to Home/Feed tab
      setListings((prev) => [newListing, ...prev]);
      setActiveTab('home');

      Alert.alert('Ad Published!', 'Your product is live in the Social Commerce Feed and discoverable on ChatGPT.');
    } catch (err: any) {
      Alert.alert('Failed to Publish', err.message || 'Could not publish listing.');
    } finally {
      setIsSubmittingPost(false);
    }
  };

  // Boost Action Handler
  const handleBoostAction = (listing: any) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    if (isListingBoostActive(listing)) {
      Alert.alert(
        '⚡ Boost Active',
        `"${listing.title}" is actively boosted across ChatGPT and Nia Rails marketplace.`
      );
      return;
    }
    setBoostListing(listing);
  };

  const handleConfirmBoost = async (plan: BoostPlan, targetListing?: any): Promise<boolean> => {
    const target = targetListing || boostListing;
    if (!target || !currentSeller?.id) return false;
    setIsBoosting(true);
    try {
      const result = await spendCoinsForBoost({
        sellerId: currentSeller.id,
        listingId: String(target.id),
        coins: plan.coins,
        durationDays: plan.durationDays,
        planTitle: plan.title,
      });

      if (!result.ok) {
        Alert.alert('Boost Error', result.error || 'Could not activate boost.');
        return false;
      }

      const boostExpires =
        result.boostExpiresAt ||
        new Date(Date.now() + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      if (typeof result.newBalance === 'number') {
        setCoinsBalance(result.newBalance);
      }
      refreshWallet();
      setListings((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, is_boosted: true, boost_expires_at: boostExpires }
            : item
        )
      );
      setActiveDetailListing((prev: any) =>
        prev && prev.id === target.id
          ? { ...prev, is_boosted: true, boost_expires_at: boostExpires }
          : prev
      );
      void sendPushNotification({
        recipientSellerId: String(currentSeller.id),
        allowSelf: true,
        type: 'boost',
        channelId: 'default',
        title: 'Boost Activated!',
        body: `"${target.title || 'Your listing'}" is now boosted for ${plan.durationDays} days.`,
        data: {
          route: 'listing',
          listingId: String(target.id),
          listingTitle: target.title || 'Your listing',
          listingImage:
            target.thumbnail_url ||
            (Array.isArray(target.images) && target.images[0] ? target.images[0] : target.image_url) ||
            null,
        },
      });
      return true;
    } catch (err: any) {
      Alert.alert('Boost Error', err.message || 'Could not activate boost.');
      return false;
    } finally {
      setIsBoosting(false);
    }
  };

  // Listing Options Menu (Mark as Sold, Edit, Share, Delete)
  const handleOpenListingMenu = (listing: any) => {
    triggerHaptic();
    setSelectedListing(listing);
    const isSold = listing.status === 'sold';
    const isMyPost = listing.seller_id === currentSeller?.id;

    if (!isMyPost) {
      // Other seller post menu
      Alert.alert(listing.title || 'Listing', `${listing.sellers?.full_name || 'Nia Seller'}\n${formatTzs(listing.price_tzs || listing.price)}`, [
        {
          text: 'Share Listing',
          onPress: async () => {
            try {
              await Share.share({
                message: `Check out ${listing.title} for ${formatTzs(listing.price_tzs || listing.price)} on Nia!\nhttps://nia.co.tz/p/${listing.id}`,
              });
            } catch (e) {}
          },
        },
        {
          text: 'Contact Seller',
          onPress: () => handleContactSellerPhone(listing.sellers?.phone),
        },
        { text: 'Close', style: 'cancel' },
      ]);
      return;
    }

    Alert.alert(listing.title || 'Listing Options', 'Manage this ad:', [
      {
        text: isSold ? 'Mark as Active' : 'Mark as Sold',
        onPress: async () => {
          const nextStatus = isSold ? 'active' : 'sold';
          try {
            await supabase
              .from('listings')
              .update({ status: nextStatus, updated_at: new Date().toISOString() })
              .eq('id', listing.id);

            setListings((prev) =>
              prev.map((item) => (item.id === listing.id ? { ...item, status: nextStatus } : item))
            );
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
          } catch (e: any) {
            Alert.alert('Error', e.message);
          }
        },
      },
      {
        text: 'Edit Title & Price',
        onPress: () => {
          setEditTitle(listing.title || '');
          setEditPrice(String(listing.price_tzs || listing.price || ''));
          setShowEditModal(true);
        },
      },
      {
        text: 'Share Listing',
        onPress: async () => {
          try {
            await Share.share({
              message: `Check out ${listing.title} for ${formatTzs(listing.price_tzs || listing.price)} on Nia!\nhttps://nia.co.tz/p/${listing.id}`,
            });
          } catch (e) {}
        },
      },
      {
        text: 'Delete Ad',
        style: 'destructive',
        onPress: () => {
          Alert.alert('Confirm Delete', 'Are you sure you want to delete this listing?', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: async () => {
                try {
                  await supabase.from('listings').delete().eq('id', listing.id);
                  setListings((prev) => prev.filter((item) => item.id !== listing.id));
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                } catch (e: any) {
                  Alert.alert('Error Deleting', e.message);
                }
              },
            },
          ]);
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Save Full Listing Edit (supports both standalone modal and inline overlay on ListingDetailModal)
  const handleSaveListingEdit = async (
    payload: EditListingPayload,
    targetListing?: any
  ): Promise<boolean> => {
    const target = targetListing || selectedListing;
    if (!target) return false;
    setIsSavingEdit(true);
    try {
      const updatedFields: Record<string, any> = {
        title: payload.title.trim(),
        price_tzs: payload.price_tzs,
        description: payload.description,
        location: payload.location,
        status: payload.status,
        images: payload.images,
        updated_at: new Date().toISOString(),
      };
      if (payload.category !== undefined) updatedFields.category = payload.category;
      if (payload.subcategory !== undefined) updatedFields.subcategory = payload.subcategory;
      if (payload.condition !== undefined) updatedFields.condition = payload.condition;
      if (payload.is_negotiable !== undefined) updatedFields.is_negotiable = payload.is_negotiable;
      if (payload.attributes !== undefined) updatedFields.attributes = payload.attributes;

      const { error } = await supabase
        .from('listings')
        .update(updatedFields)
        .eq('id', target.id);

      if (error) throw error;

      const mergedUpdate = {
        ...updatedFields,
        price: payload.price_tzs,
        music_track: payload.music_track ?? null,
      };

      setListings((prev) =>
        prev.map((item) => (item.id === target.id ? { ...item, ...mergedUpdate } : item))
      );
      setActiveDetailListing((prev: any) =>
        prev && prev.id === target.id ? { ...prev, ...mergedUpdate } : prev
      );

      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      if (!targetListing) {
        setShowEditModal(false);
        setSelectedListing(null);
      }
      return true;
    } catch (e: any) {
      Alert.alert('Update Failed', e?.message || 'Could not save listing changes.');
      return false;
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Delete Listing from Edit Modal or More Sheet
  const handleDeleteListingFromEdit = async (listingToDelete: any) => {
    if (!listingToDelete?.id) return;
    try {
      const { error } = await supabase.from('listings').delete().eq('id', listingToDelete.id);
      if (error) throw error;
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setListings((prev) => prev.filter((item) => item.id !== listingToDelete.id));
      setActiveDetailListing((prev: any) =>
        prev && String(prev.id) === String(listingToDelete.id) ? null : prev
      );
      setShowEditModal(false);
      setSelectedListing(null);
    } catch (e: any) {
      Alert.alert('Delete Failed', e?.message || 'Could not delete listing.');
    }
  };

  // Quick 1-Tap Availability Toggle (Available <-> Sold) from More Popup
  const handleUpdateListingStatus = async (
    targetListing: any,
    nextStatus: 'active' | 'sold'
  ): Promise<boolean> => {
    if (!targetListing?.id) return false;
    try {
      const updatedAt = new Date().toISOString();
      const { error } = await supabase
        .from('listings')
        .update({ status: nextStatus, updated_at: updatedAt })
        .eq('id', targetListing.id);
      if (error) throw error;

      setListings((prev) =>
        prev.map((item) =>
          String(item.id) === String(targetListing.id)
            ? { ...item, status: nextStatus, updated_at: updatedAt }
            : item
        )
      );
      setActiveDetailListing((prev: any) =>
        prev && String(prev.id) === String(targetListing.id)
          ? { ...prev, status: nextStatus, updated_at: updatedAt }
          : prev
      );
      triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      return true;
    } catch (e: any) {
      Alert.alert('Update Failed', e?.message || 'Could not update listing availability.');
      return false;
    }
  };

  // Analytics Date Interval Helper
  const getDurationIntervalDates = (duration: string) => {
    const daysCount =
      duration.includes('90') ? 90 :
      duration.includes('60') ? 60 :
      duration.includes('30') ? 30 :
      duration.includes('14') ? 14 : 7;
    const now = new Date();
    const startDate = new Date(now.getTime() - daysCount * 24 * 60 * 60 * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const startStr = `${startDate.getDate()} ${months[startDate.getMonth()]}`;
    const endStr = `${now.getDate()} ${months[now.getMonth()]}`;
    return { startStr, endStr };
  };

  // Open Dedicated Edit Profile Page
  const handleOpenEditProfile = () => {
    triggerHaptic();
    setEditFullName(currentSeller?.full_name || '');
    setEditPhone(currentSeller?.phone || '');
    setEditWhatsApp(currentSeller?.whatsapp_phone || currentSeller?.phone || '');
    setEditLocation(currentSeller?.location || '');
    setEditAvatarUri(currentSeller?.avatar_url || null);
    setLocationSuggestions([]);
    setIsSearchingLocation(false);
    setShowProfileModal(true);
  };

  // Location Autocomplete: Database lookup from public.locations
  const handleLocationInputChange = (text: string) => {
    setEditLocation(text);
    if (locationSearchTimeoutRef.current) {
      clearTimeout(locationSearchTimeoutRef.current);
    }

    const trimmed = text.trim();
    if (trimmed.length < 2) {
      setLocationSuggestions([]);
      setIsSearchingLocation(false);
      return;
    }

    setIsSearchingLocation(true);
    locationSearchTimeoutRef.current = setTimeout(async () => {
      try {
        const queryClean = trimmed.replace(/[%_,]/g, ' ').trim().split(/\s+/)[0] || trimmed;
        const { data, error } = await supabase
          .from('locations')
          .select('id, name, ward, district, region')
          .or(`name.ilike.%${queryClean}%,ward.ilike.%${queryClean}%,district.ilike.%${queryClean}%`)
          .eq('is_active', true)
          .limit(6);

        if (!error && data) {
          setLocationSuggestions(data);
        } else {
          setLocationSuggestions([]);
        }
      } catch (err) {
        console.warn('Location autocomplete error:', err);
      } finally {
        setIsSearchingLocation(false);
      }
    }, 220);
  };

  const handleSelectLocationSuggestion = (loc: any) => {
    triggerHaptic();
    Keyboard.dismiss();
    // Only save the two first details: place name and ward/district, e.g. "Mongo la Ndege, Ukonga"
    const secondDetail =
      loc.ward && loc.ward.toLowerCase() !== loc.name.toLowerCase()
        ? loc.ward
        : loc.district || loc.region || '';
    const formatted = secondDetail ? `${loc.name}, ${secondDetail}` : loc.name;
    setEditLocation(formatted);
    setLocationSuggestions([]);
  };

  // Pick / Change Avatar in Edit Profile Page
  const handlePickEditAvatar = async () => {
    triggerHaptic();
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        const localUri = res.assets[0].uri;
        setEditAvatarUri(localUri);
        setIsUploadingAvatar(true);
        const upload = await uploadSellerAvatar(localUri, currentSeller.id);
        if (upload && upload.url) {
          setEditAvatarUri(upload.url);
          await supabase
            .from('sellers')
            .update({ avatar_url: upload.url, updated_at: new Date().toISOString() })
            .eq('id', currentSeller.id);
          setCurrentSeller((prev: any) => ({ ...prev, avatar_url: upload.url }));
          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
        }
      }
    } catch (err: any) {
      Alert.alert('Upload Error', err.message || 'Could not upload photo.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Save Seller Profile Edit
  const handleSaveProfile = async () => {
    Keyboard.dismiss();
    if (!editFullName.trim()) {
      Alert.alert('Name Required', 'Please enter your full name or store name.');
      return;
    }

    setIsSavingProfile(true);
    try {
      const updates: any = {
        full_name: editFullName.trim(),
        phone: editPhone.trim(),
        whatsapp_phone: editWhatsApp.trim() || editPhone.trim(),
        location: editLocation.trim(),
        updated_at: new Date().toISOString(),
      };
      if (editAvatarUri) {
        updates.avatar_url = editAvatarUri;
      }

      const { error } = await supabase.from('sellers').update(updates).eq('id', currentSeller.id);
      if (error) throw error;

      setCurrentSeller((prev: any) => ({ ...prev, ...updates }));
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      setShowProfileModal(false);
      Alert.alert('Profile Saved', 'Your store profile details have been successfully updated.');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not save profile.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Change Profile Photo
  const handleChangeAvatar = async () => {
    triggerHaptic();
    const res = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      try {
        const upload = await uploadSellerAvatar(res.assets[0].uri, currentSeller.id);
        await supabase
          .from('sellers')
          .update({ avatar_url: upload.url, updated_at: new Date().toISOString() })
          .eq('id', currentSeller.id);

        setCurrentSeller((prev: any) => ({ ...prev, avatar_url: upload.url }));
        triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
      } catch (err: any) {
        Alert.alert('Upload Error', err.message);
      }
    }
  };

  // Sign out confirmation
  const handleConfirmSignOut = () => {
    triggerHaptic();
    Alert.alert('Log Out', 'Are you sure you want to sign out of your seller studio?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: () => {
          void handleCleanSignOut();
        },
      },
    ]);
  };

  
  const renderPostCenterTab = () => (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.postTopBannerCard}>
        <View>
          <Text style={styles.postBannerTitle}>Free Posting</Text>
        </View>
        <View style={styles.postBannerBoostBox}>
          <Text style={styles.postBannerBoostLabel}>BOOST / POST</Text>
          <Text style={styles.postBannerBoostAmount}>
            10,000 <Text style={styles.postBannerTzs}>TZS</Text>
          </Text>
        </View>
      </View>

      <View style={styles.postCreateCard}>
        <View style={styles.postCameraSquare}>
          <Ionicons name="camera-outline" size={32} color="#000000" />
        </View>
        <Text style={styles.postCreateHeading}>Create a New Ad</Text>

        <TouchableOpacity
          style={styles.startPostingButton}
          onPress={() => {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            setPostModalInitialMode('post');
            setShowPostModal(true);
          }}
          activeOpacity={0.88}
        >
          <Text style={styles.startPostingButtonText}>Start Posting</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.postingGuideCard}>
        <View style={styles.guideRow}>
          <Ionicons name="sparkles" size={18} color="#059669" style={{ marginRight: 10, marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.guideTitle}>AI Matching Enabled</Text>
            <Text style={styles.guideSub}>
              Every item you post appears instantly in the Social Feed and matches buyers searching on ChatGPT.
            </Text>
          </View>
        </View>

        <View style={[styles.guideRow, { marginTop: 14 }]}>
          <Ionicons name="shield-checkmark" size={18} color="#0284C7" style={{ marginRight: 10, marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.guideTitle}>Anti-Theft Dual Watermark</Text>
            <Text style={styles.guideSub}>
              Photos are automatically branded with your store name so other sellers cannot copy them.
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );

  const hasBlockingOverlay =
    showCreateSheet ||
    showPostModal ||
    showProfileModal ||
    activeTab === 'analytics' ||
    activeTab === 'coins' ||
    Boolean(activePublicSeller) ||
    Boolean(myConnectionsTab) ||
    Boolean(activeDetailListing) ||
    Boolean(activeOrderDetail) ||
    Boolean(activeReviewDetail) ||
    Boolean(activeCallBackOrder) ||
    isSearchOpen ||
    showRechargeModal ||
    showSettingsModal ||
    showAccountSwitcher ||
    showAddAccountChoice ||
    showLiveBroadcaster ||
    Boolean(liveAnalysisSummary) ||
    Boolean(activeLiveViewerStream);

  activeTabRef.current = activeTab;
  hasBlockingOverlayRef.current = hasBlockingOverlay;

  useEffect(() => {
    if (
      showNotifSummaryPopup &&
      (activeTab === 'notifications' || unreadNotificationsCount === 0 || hasBlockingOverlay)
    ) {
      if (notifPopupTimerRef.current) {
        clearTimeout(notifPopupTimerRef.current);
        notifPopupTimerRef.current = null;
      }
      setShowNotifSummaryPopup(false);
    }
  }, [showNotifSummaryPopup, activeTab, unreadNotificationsCount, hasBlockingOverlay]);

  const isSubViewActive = activeTab === 'post';

  useEffect(() => {
    const targetIdx = SWIPEABLE_TABS.indexOf(activeTab as (typeof SWIPEABLE_TABS)[number]);
    if (targetIdx !== -1 && targetIdx !== lastSyncedPagerIndexRef.current) {
      lastSyncedPagerIndexRef.current = targetIdx;
      mainPagerRef.current?.setPageWithoutAnimation(targetIdx);
    }
  }, [activeTab]);

  const isHomeFeedActive =
    activeTab === 'home' && !hasBlockingOverlay && !isPagerDragging;

  const isReelsActive =
    activeTab === 'reels' && !hasBlockingOverlay && !isPagerDragging;

  const isImmersiveReels = activeTab === 'reels';
  const navBarBg = isImmersiveReels ? '#000000' : colors.navBg;
  const navBarBorder = isImmersiveReels ? 'rgba(255,255,255,0.12)' : colors.navBorder;
  const navPillActiveBg = isImmersiveReels ? 'rgba(255,255,255,0.14)' : colors.navPillActive;
  const navActiveColor = isImmersiveReels ? '#FFFFFF' : colors.navIconActive;
  const navInactiveColor = isImmersiveReels ? 'rgba(255,255,255,0.58)' : colors.navIconInactive;

  const renderInlineListingDetailModal = (item: any, closeDetail: () => void) => (
    <ListingDetailModal
      inline={true}
      visible={true}
      listing={item}
      onClose={closeDetail}
      currentSeller={currentSeller}
      isListingBoostActive={isListingBoostActive}
      savedListingIds={savedListingIds}
      onToggleSave={handleToggleSaveListing}
      followedSellerIds={followedSellerIds}
      onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
      coinsBalance={coinsBalance}
      walletCurrency={walletCurrency}
      isSavingEdit={isSavingEdit}
      isBoosting={isBoosting}
      onSaveEdit={(target, payload) => handleSaveListingEdit(payload, target)}
      onDeleteListing={handleDeleteListingFromEdit}
      onChangeStatus={handleUpdateListingStatus}
      onConfirmBoost={(target, plan) => handleConfirmBoost(plan, target)}
      onRefreshWallet={refreshWallet}
      onOpenRecharge={() => {
        closeDetail();
        setSelectedRechargePack(null);
        setShowRechargeModal(true);
      }}
      onPublishStory={(story) => setUserStories((prev) => [story, ...prev])}
      myListings={myListings}
      allListings={visibleListings}
    />
  );

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: isImmersiveReels ? '#000000' : colors.bg }]}
      edges={['left', 'right']}
    >
      <StatusBar style={isImmersiveReels ? 'light' : colors.statusBar} />
      <UploadProgressBar topInset={insets.top} />

      {/* Swipeable Main Tabs (Home ↔ Videos ↔ Notifications ↔ Profile) */}
      <PagerView
        ref={mainPagerRef}
        style={styles.tabContentContainer}
        initialPage={0}
        offscreenPageLimit={3}
        overdrag={false}
        scrollEnabled={!hasBlockingOverlay && !isSubViewActive}
        onPageScrollStateChanged={(e) => {
          const state = e.nativeEvent.pageScrollState;
          const dragging = state === 'dragging';
          isPagerDraggingRef.current = dragging;
          setIsPagerDragging(dragging);
        }}
        onPageSelected={(e) => {
          const pos = Math.round(e.nativeEvent.position);
          const nextTab = SWIPEABLE_TABS[pos];
          if (nextTab && nextTab !== activeTab) {
            lastSyncedPagerIndexRef.current = pos;
            setActiveTab(nextTab);
            if (refreshTimeoutRef.current) {
              clearTimeout(refreshTimeoutRef.current);
              refreshTimeoutRef.current = null;
            }
            setRefreshingTab((cur) => (cur && cur !== nextTab ? null : cur));
            if (nextTab !== 'home') {
              setIsProgrammaticHomeRefresh(false);
            }
          } else {
            lastSyncedPagerIndexRef.current = pos;
          }
        }}
      >
        <View
          key="home"
          collapsable={false}
          style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}
        >
          <HomeFeedTab
            isActive={isHomeFeedActive}
            currentSeller={currentSeller}
            followedSellerIds={followedSellerIds}
            followedSellers={followedSellers}
            forYouListings={forYouListings}
            followingListings={followingListings}
            allSellers={visibleAllSellers}
            feedTab={feedTab}
            setFeedTab={setFeedTab}
            selectedStorySellerId={selectedStorySellerId}
            setSelectedStorySellerId={setSelectedStorySellerId}
            loading={loading}
            refreshing={
              activeTab === 'home' &&
              refreshingTab === 'home' &&
              !isProgrammaticHomeRefresh
            }
            programmaticRefreshing={
              activeTab === 'home' && isProgrammaticHomeRefresh
            }
            onRefresh={() => void handleTabRefresh('home')}
            isPagerDragging={isPagerDragging}
            onScroll={handleHomeScroll}
            onSelectFeedTab={handleSelectFeedTab}
            scrollTrigger={homeScrollTrigger}
            onOpenSearch={() => {
              triggerHaptic();
              setIsSearchOpen(true);
            }}
            onOpenProfile={() => {
              triggerHaptic();
              setActiveTab('profile');
            }}
            onOpenListingDetail={handleOpenListingDetail}
            onOpenSellerProfile={(targetSeller) => {
              if (targetSeller.id === currentSeller?.id) {
                setActiveTab('profile');
              } else {
                setProfileHistoryStack([]);
                setRestorePublicConnectionsTab(null);
                setRestoreMyProfileConnectionsTab(null);
                setActivePublicSeller(targetSeller);
              }
            }}
            onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
            isListingBoostActive={isListingBoostActive}
            onOpenPostModal={() => {
              triggerHaptic();
              setPostModalInitialMode('post');
              setShowPostModal(true);
            }}
            userStories={userStories}
            communityStoryGroups={visibleCommunityStoryGroups}
            activeLiveStreams={activeLiveStreams.filter(
              (s) => !excludedSellerSet.has(String(s.host_seller_id))
            )}
            onOpenLiveStream={(stream) => {
              triggerHaptic();
              setActiveLiveViewerStream(stream);
            }}
            isLoadingStories={isLoadingStories}
            renderInlineListingDetail={renderInlineListingDetailModal}
            onMarkStoryViewed={(storyId) => {
              markStoryViewed(storyId, currentSeller?.id).catch(() => {});
              setCommunityStoryGroups((prev) =>
                prev.map((group) => {
                  if (!group.stories.some((st) => st.id === storyId)) return group;
                  const allViewed = group.stories.every((st) => st.id === storyId);
                  return allViewed ? { ...group, hasUnseen: false } : group;
                })
              );
            }}
            onPublishStory={(story) => setUserStories((prev) => [story, ...prev])}
            onDeleteStory={(storyId) => setUserStories((prev) => prev.filter((s) => s.id !== storyId))}
            onOpenCreateStoryCamera={() => {
              triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
              setPostModalInitialMode('story');
              setShowPostModal(true);
            }}
            onEndReached={handleLoadMoreListings}
            loadingMore={isLoadingMore}
            matchedContacts={visibleMatchedContacts}
            isContactsSynced={isContactsSynced}
            isSyncingContacts={isSyncingContacts}
            onSyncContacts={handleSyncContacts}
          />
        </View>

        <View
          key="reels"
          collapsable={false}
          style={{ flex: 1, backgroundColor: '#000000' }}
        >
          <ReelsTab
            listings={forYouListings}
            followingListings={followingListings}
            currentSeller={currentSeller}
            followedSellerIds={followedSellerIds}
            savedListingIds={savedListingIds}
            isActive={isReelsActive}
            loading={loading}
            refreshing={activeTab === 'reels' && refreshingTab === 'reels'}
            onRefresh={() => void handleTabRefresh('reels')}
            isPagerDragging={isPagerDragging}
            onEndReached={handleLoadMoreListings}
            onOpenListingDetail={handleOpenListingDetail}
            onOpenSellerProfile={(targetSeller) => {
              if (targetSeller.id === currentSeller?.id) {
                setActiveTab('profile');
              } else {
                setProfileHistoryStack([]);
                setRestorePublicConnectionsTab(null);
                setRestoreMyProfileConnectionsTab(null);
                setActivePublicSeller(targetSeller);
              }
            }}
            onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
            onToggleSave={(listingId) => handleToggleSaveListing(listingId)}
            onOpenPostModal={() => {
              triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
              setPostModalInitialMode('post');
              setShowPostModal(true);
            }}
            onRecordView={handleRecordListingView}
            isListingBoostActive={isListingBoostActive}
            activeLiveStreams={activeLiveStreams.filter(
              (s) => !excludedSellerSet.has(String(s.host_seller_id))
            )}
            onOpenLiveStream={(stream) => {
              triggerHaptic();
              setActiveLiveViewerStream(stream);
            }}
          />
        </View>

        <View
          key="notifications"
          collapsable={false}
          style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}
        >
          <NotificationsTab
            leads={leads}
            notifications={visibleInAppNotifications}
            allSellers={visibleAllSellers}
            listings={visibleListings}
            followedSellerIds={followedSellerIds}
            currentSellerId={currentSeller?.id ? String(currentSeller.id) : null}
            onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
            onPressNotification={(notif) => {
              void handleNotificationRoute(notif?.data);
            }}
            onOpenOrderDetail={(order) => {
              setActiveOrderDetail(order);
            }}
            onOpenReviewDetail={(review) => {
              setActiveReviewDetail(review);
            }}
            onCallBackOrder={(order) => {
              setActiveCallBackOrder(order);
            }}
            onMarkAllRead={() => {
              if (!currentSeller?.id) return;
              const updated = inAppNotifications.map((n) => ({ ...n, is_read: true }));
              setInAppNotifications(updated);
              persistNotificationsCache(String(currentSeller.id), updated);
              void markInAppNotificationsRead(String(currentSeller.id));
            }}
            loading={loading}
            refreshing={activeTab === 'notifications' && refreshingTab === 'notifications'}
            onRefresh={() => void handleTabRefresh('notifications')}
            isPagerDragging={isPagerDragging}
            onScroll={handleScroll}
          />
        </View>

        <View
          key="profile"
          collapsable={false}
          style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}
        >
          <ProfileTab
            currentSeller={currentSeller}
            myListings={myListings}
            followedSellerIds={followedSellerIds}
            loading={loading}
            refreshing={activeTab === 'profile' && refreshingTab === 'profile'}
            onRefresh={() => void handleTabRefresh('profile')}
            isPagerDragging={isPagerDragging}
            onOpenEditProfile={handleOpenEditProfile}
            onOpenSettings={() => {
              triggerHaptic();
              setShowSettingsModal(true);
            }}
            onOpenAnalytics={() => {
              triggerHaptic();
              setActiveTab('analytics');
            }}
            onOpenPostModal={() => {
              triggerHaptic();
              setPostModalInitialMode('post');
              setShowPostModal(true);
            }}
            onOpenListingDetail={handleOpenListingDetail}
            onBoostListing={handleBoostAction}
            isListingBoostActive={isListingBoostActive}
            onScroll={handleScroll}
            onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
            onSelectSeller={(target, fromTab) => handleOpenSellerWithHistory(target, null, fromTab)}
            restoreConnectionsTab={restoreMyProfileConnectionsTab}
            userStories={userStories}
            onPublishStory={(story) => setUserStories((prev) => [story, ...prev])}
            onDeleteStory={(storyId) => setUserStories((prev) => prev.filter((s) => s.id !== storyId))}
            onOpenCreateStoryCamera={() => {
              triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
              setPostModalInitialMode('story');
              setShowPostModal(true);
            }}
            allListings={visibleListings}
            allSellers={visibleAllSellers}
            onOpenConnections={(tab) => setMyConnectionsTab(tab)}
            onOpenAccountSwitcher={() => setShowAccountSwitcher(true)}
            savedAccountsCount={savedAccounts.length}
            renderInlineListingDetail={renderInlineListingDetailModal}
          />
        </View>
      </PagerView>

      {/* Sub-Views Overlay (Legacy Post Center) */}
      {isSubViewActive && (
        <View
          style={[
            StyleSheet.absoluteFill,
            { paddingTop: insets.top, backgroundColor: colors.bg, zIndex: 20 },
          ]}
        >
          {activeTab === 'post' && renderPostCenterTab()}
        </View>
      )}

      {/* RIGHT-TO-LEFT FULL-PAGE SLIDE: Analytics */}
      <SlidePageOverlay
        visible={activeTab === 'analytics'}
        onClose={() => setActiveTab('profile')}
        zIndex={275}
        hasOverlayAbove={Boolean(activeDetailListing)}
      >
        <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}>
          <AnalyticsTab
            stats={stats}
            statsDuration={statsDuration}
            setStatsDuration={setStatsDuration}
            postsSortFilter={postsSortFilter}
            setPostsSortFilter={setPostsSortFilter}
            sortedMyPosts={sortedMyPosts}
            resolvedReportsCount={resolvedReportsCount}
            resolvedRatingScore={resolvedRatingScore}
            loading={loading}
            refreshing={activeTab === 'analytics' && refreshingTab === 'analytics'}
            onRefresh={() => void handleTabRefresh('analytics')}
            onScroll={handleScroll}
            onBack={() => {
              triggerHaptic();
              setActiveTab('profile');
            }}
            onOpenListingDetail={handleOpenListingDetail}
          />
        </View>
      </SlidePageOverlay>

      {/* RIGHT-TO-LEFT FULL-PAGE SLIDE: Wallet */}
      <SlidePageOverlay
        visible={activeTab === 'coins'}
        onClose={() => setActiveTab('profile')}
        zIndex={285}
        hasOverlayAbove={showRechargeModal || showWalletSettings}
      >
        <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.bg }}>
          <WalletTab
            coinsBalance={coinsBalance}
            transactions={walletTransactions}
            walletCurrency={walletCurrency}
            loading={loading}
            onOpenRecharge={(pack) => {
              triggerHaptic();
              setSelectedRechargePack(pack || null);
              setShowRechargeModal(true);
            }}
            onOpenSettings={() => {
              triggerHaptic();
              setShowWalletSettings(true);
            }}
            onRefresh={refreshWallet}
            onBack={() => {
              triggerHaptic();
              setActiveTab('profile');
            }}
            onScroll={handleScroll}
          />
        </View>
      </SlidePageOverlay>

      {/* ------------------------------------------------------------- */}
      {/* TIKTOK / INSTAGRAM-STYLE NOTIFICATION BREAKDOWN POPUP          */}
      {/* ------------------------------------------------------------- */}
      <NotificationSummaryPopup
        visible={showNotifSummaryPopup}
        counts={unreadCategoryCounts}
        bottomOffset={52 + Math.max(insets.bottom, 10) + 8}
        bellCenterFromRight={8 + 1.5 * ((SCREEN_WIDTH - 16) / 5)}
        onPress={() => {
          triggerHaptic();
          if (notifPopupTimerRef.current) {
            clearTimeout(notifPopupTimerRef.current);
            notifPopupTimerRef.current = null;
          }
          setShowNotifSummaryPopup(false);
          setActiveTab('notifications');
        }}
      />

      {/* ------------------------------------------------------------- */}
      {/* FIXED BOTTOM TAB BAR (Production-Grade, Label-Free, Aligned) */}
      {/* ------------------------------------------------------------- */}
      <View
        style={[
          styles.bottomTabBar,
          {
            backgroundColor: navBarBg,
            borderTopColor: navBarBorder,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        {/* Tab 1: Home (Instagram Behavior: Scroll to Top if scrolled, Real Refresh if at top) */}
        <TouchableOpacity
          style={styles.navBarSlot}
          onPress={() => {
            const now = Date.now();
            const isDoubleTap = now - lastHomeTapAtRef.current <= 450;
            lastHomeTapAtRef.current = now;

            if (activeTab === 'home') {
              triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
              if (isDoubleTap || homeScrollOffsetRef.current <= 40) {
                homeScrollOffsetRef.current = 0;
                setHomeScrollTrigger((prev) => prev + 1);
                void handleTabRefresh('home', { programmatic: true });
              } else {
                setHomeScrollTrigger((prev) => prev + 1);
              }
            } else {
              triggerHaptic();
              setActiveTab('home');
            }
          }}
          activeOpacity={0.75}
        >
          <View
            collapsable={false}
            style={[
              styles.navPill,
              { backgroundColor: activeTab === 'home' ? navPillActiveBg : 'transparent' },
            ]}
          >
            <MaterialCommunityIcons
              name={activeTab === 'home' ? 'home-variant' : 'home-variant-outline'}
              size={27}
              color={activeTab === 'home' ? navActiveColor : navInactiveColor}
            />
          </View>
        </TouchableOpacity>

        {/* Tab 2: Videos / Reels */}
        <TouchableOpacity
          style={styles.navBarSlot}
          onPress={() => {
            triggerHaptic();
            setActiveTab('reels');
          }}
          activeOpacity={0.75}
        >
          <View
            collapsable={false}
            style={[
              styles.navPill,
              { backgroundColor: activeTab === 'reels' ? navPillActiveBg : 'transparent' },
            ]}
          >
            <MaterialCommunityIcons
              name={activeTab === 'reels' ? 'play-box-multiple' : 'play-box-multiple-outline'}
              size={26}
              color={activeTab === 'reels' ? navActiveColor : navInactiveColor}
            />
          </View>
        </TouchableOpacity>

        {/* Tab 3: Center Stretched Squircle Create Button */}
        <TouchableOpacity
          style={styles.navBarSlot}
          onPress={() => {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            setShowCreateSheet(true);
          }}
          activeOpacity={0.85}
        >
          <View
            style={[
              styles.navCenterButton,
              { backgroundColor: isImmersiveReels ? '#FFFFFF' : colors.primaryBg },
              (showPostModal || showCreateSheet) && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="add" size={27} color={isImmersiveReels ? '#000000' : colors.primaryText} />
          </View>
        </TouchableOpacity>

        {/* Tab 4: Notifications */}
        <TouchableOpacity
          style={styles.navBarSlot}
          onPress={() => {
            triggerHaptic();
            setActiveTab('notifications');
          }}
          activeOpacity={0.75}
        >
          <View style={{ position: 'relative' }}>
            <View
              collapsable={false}
              style={[
                styles.navPill,
                { backgroundColor: activeTab === 'notifications' ? navPillActiveBg : 'transparent' },
              ]}
            >
              <MaterialCommunityIcons
                name={activeTab === 'notifications' ? 'bell' : 'bell-outline'}
                size={26}
                color={activeTab === 'notifications' ? navActiveColor : navInactiveColor}
              />
            </View>
            {unreadNotificationsCount > 0 && (
              <View style={styles.navNotificationBadge}>
                <Text style={styles.navNotificationBadgeText} numberOfLines={1}>
                  {unreadNotificationsCount > 99 ? '99+' : String(unreadNotificationsCount)}
                </Text>
              </View>
            )}
          </View>
        </TouchableOpacity>

        {/* Tab 5: Profile */}
        <TouchableOpacity
          style={styles.navBarSlot}
          onPress={() => {
            triggerHaptic();
            setActiveTab('profile');
          }}
          onLongPress={() => {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            setShowAccountSwitcher(true);
          }}
          delayLongPress={320}
          activeOpacity={0.75}
        >
          <View
            collapsable={false}
            style={[
              styles.navPill,
              {
                backgroundColor:
                  activeTab === 'profile' ||
                  activeTab === 'analytics' ||
                  activeTab === 'coins' ||
                  (activeTab as any) === 'settings'
                    ? navPillActiveBg
                    : 'transparent',
              },
            ]}
          >
            <View
              style={[
                styles.navProfileAvatarWrap,
                (activeTab === 'profile' ||
                  activeTab === 'analytics' ||
                  activeTab === 'coins' ||
                  (activeTab as any) === 'settings') && {
                  borderColor: isImmersiveReels ? '#FFFFFF' : colors.outlineStroke,
                  borderWidth: 2,
                },
              ]}
            >
              {currentSeller?.avatar_url ? (
                <Image
                  source={{ uri: currentSeller.avatar_url }}
                  style={styles.navProfileAvatar}
                />
              ) : (
                <DefaultUserAvatar size={26} color={navActiveColor} backgroundColor="transparent" />
              )}
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {/* ------------------------------------------------------------- */}
      {/* MODAL: COIN RECHARGE                                          */}
      {/* ------------------------------------------------------------- */}
      <CoinRechargeModal
        visible={showRechargeModal}
        onClose={() => setShowRechargeModal(false)}
        sellerId={currentSeller?.id}
        sellerPhone={currentSeller?.phone}
        coinsBalance={coinsBalance}
        initialPack={selectedRechargePack}
        onRechargeSuccess={() => {
          refreshWallet();
        }}
        onRefreshWallet={refreshWallet}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: WALLET SETTINGS & CURRENCY PREFERENCE                  */}
      {/* ------------------------------------------------------------- */}
      <WalletSettingsModal
        visible={showWalletSettings}
        onClose={() => setShowWalletSettings(false)}
        walletCurrency={walletCurrency}
        onSelectCurrency={(cur) => setWalletCurrency(cur)}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: COIN-POWERED BOOST LISTING (24h / 7d Plans)            */}
      {/* ------------------------------------------------------------- */}
      <BoostListingModal
        visible={!!boostListing}
        listing={boostListing}
        sellerId={currentSeller?.id}
        coinsBalance={coinsBalance}
        walletCurrency={walletCurrency}
        isBoosting={isBoosting}
        onClose={() => setBoostListing(null)}
        onConfirmBoost={handleConfirmBoost}
        onRefreshWallet={refreshWallet}
        formatTzs={formatTzs}
      />

      {/* ------------------------------------------------------------- */}
      {/* COMPACT CREATE SHEET: POST vs STORY                           */}
      {/* ------------------------------------------------------------- */}
      <CreateFlowSheet
        visible={showCreateSheet}
        onClose={() => setShowCreateSheet(false)}
        onSelectPost={() => {
          setShowCreateSheet(false);
          setPostModalInitialMode('post');
          setShowPostModal(true);
        }}
        onSelectStory={() => {
          setShowCreateSheet(false);
          setPostModalInitialMode('story');
          setShowPostModal(true);
        }}
        onSelectLive={() => {
          setShowCreateSheet(false);
          setShowLiveBroadcaster(true);
        }}
      />

      {/* ------------------------------------------------------------- */}
      {/* INSTAGRAM-STYLE 3-STAGE POST FLOW MODAL                        */}
      {/* ------------------------------------------------------------- */}
      <PostFlowModal
        visible={showPostModal}
        onClose={() => setShowPostModal(false)}
        seller={currentSeller}
        initialMode={postModalInitialMode}
        sellerListings={myListings}
        onStoryCreated={(newStory) => {
          setUserStories((prev) => [newStory, ...prev]);
        }}
        onPostCreated={(newListing) => {
          if (newListing) {
            const newId = String(newListing.id);
            setListings((prev) => [
              newListing,
              ...prev.filter((item) => String(item.id) !== newId),
            ]);
            setPinnedRecentPostIds((prev) => [
              newId,
              ...prev.filter((id) => id !== newId),
            ]);
            setActiveTab('home');
            setFeedTab('for_you');
            horizontalScrollRef.current?.scrollTo({ x: 0, animated: true });
            setHomeScrollTrigger((prev) => prev + 1);
          }
        }}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: FULL-SCREEN EDIT LISTING                               */}
      {/* ------------------------------------------------------------- */}
      <EditListingModal
        visible={showEditModal}
        listing={selectedListing}
        onClose={() => {
          setShowEditModal(false);
          setSelectedListing(null);
        }}
        isSaving={isSavingEdit}
        onSave={handleSaveListingEdit}
        onDelete={handleDeleteListingFromEdit}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: DEDICATED FULL-PAGE EDIT PROFILE                       */}
      {/* ------------------------------------------------------------- */}
      <EditProfileModal
        visible={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        currentSeller={currentSeller}
        onProfileUpdated={(updated) => {
          setCurrentSeller(updated);
          onProfileUpdatedInVault?.(updated);
        }}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: CENTERED CONTACT SYNC RESULTS (Instagram/TikTok Style) */}
      {/* ------------------------------------------------------------- */}
      <ContactSyncModal
        visible={contactModalVisible}
        stage={contactModalStage}
        matches={visibleMatchedContacts}
        followedSellerIds={followedSellerIds}
        errorMessage={contactModalError}
        onClose={() => setContactModalVisible(false)}
        onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
        onFollowAll={handleFollowAllMatchedContacts}
        onSelectSeller={(targetSeller) => {
          setShowSettingsModal(false);
          handleOpenSellerWithHistory(targetSeller, null);
        }}
        onRetrySync={handleSyncContacts}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: ONE-TIME PERMISSIONS SETUP (Photos, Camera, Contacts)  */}
      {/* ------------------------------------------------------------- */}
      <PermissionsSetupModal
        visible={showPermissionsSetupModal}
        onClose={() => setShowPermissionsSetupModal(false)}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: SETTINGS & PREFERENCES (Triggered by Top Right Gear)    */}
      {/* ------------------------------------------------------------- */}
      <ProfileSettingsModal
        visible={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        currentSeller={currentSeller}
        selectedTheme={selectedTheme}
        onSelectTheme={setSelectedTheme}
        selectedLanguage={selectedLanguage}
        onSelectLanguage={setSelectedLanguage}
        onSignOut={() => {
          void handleCleanSignOut();
        }}
        onSellerUpdated={(updated) => {
          setCurrentSeller((prev: any) => {
            const merged = { ...prev, ...updated };
            onProfileUpdatedInVault?.(merged);
            return merged;
          });
        }}
        onAlgorithmUpdated={(prefs) => {
          setAlgorithmPrefs(prefs);
        }}
        isContactsSynced={isContactsSynced}
        isSyncingContacts={isSyncingContacts}
        onToggleContactSync={handleToggleContactSync}
        coinsBalance={coinsBalance}
        onDeductCoins={() => refreshWallet()}
        onCoinsRecharged={() => refreshWallet()}
        onOpenRecharge={() => {
          setShowSettingsModal(false);
          setSelectedRechargePack(null);
          setShowRechargeModal(true);
        }}
        onOpenWallet={() => {
          setActiveTab('coins');
        }}
        hasOverlayAbove={activeTab === 'coins' || showAddAccountChoice}
        savedAccountsCount={savedAccounts.length}
        onOpenAccountSwitcher={() => {
          setShowAddAccountChoice(true);
        }}
      />

      <AccountSwitcherSheet
        visible={showAccountSwitcher}
        onClose={() => setShowAccountSwitcher(false)}
        accounts={savedAccounts}
        activeAccountId={String(currentSeller?.id || '')}
        onSwitchAccount={async (targetId) => {
          if (!onSwitchAccount) {
            return { success: false, error: 'Account switching is not ready.' };
          }
          return onSwitchAccount(targetId);
        }}
        onOpenAddAccountChoice={() => {
          setShowAccountSwitcher(false);
          setShowAddAccountChoice(true);
        }}
        onReverifyAccount={(prefillPhone) => {
          setShowAccountSwitcher(false);
          onStartAddAccount?.({ intent: 'existing', prefillPhone });
        }}
      />

      <AddAccountChoiceSheet
        visible={showAddAccountChoice}
        onClose={() => setShowAddAccountChoice(false)}
        savedAccountsCount={savedAccounts.length}
        onSelectExisting={() => {
          setShowAddAccountChoice(false);
          setShowSettingsModal(false);
          onStartAddAccount?.({ intent: 'existing' });
        }}
        onSelectCreate={() => {
          setShowAddAccountChoice(false);
          setShowSettingsModal(false);
          onStartAddAccount?.({ intent: 'create' });
        }}
      />

      {/* ------------------------------------------------------------- */}
      {/* DEDICATED INSTAGRAM-STYLE SEARCH & EXPLORE PAGE              */}
      {/* ------------------------------------------------------------- */}
      <SearchExploreModal
        visible={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        listings={visibleListings}
        allSellers={visibleAllSellers}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedSearchCategory}
        setSelectedCategory={setSelectedSearchCategory}
        currentSeller={currentSeller}
        savedListingIds={savedListingIds}
        onToggleSave={handleToggleSaveListing}
        followedSellerIds={followedSellerIds}
        onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
        onBoostPress={(listing) => {
          setIsSearchOpen(false);
          setBoostListing(listing);
        }}
        onEditPress={(listing) => {
          setIsSearchOpen(false);
          setEditTitle(listing.title || '');
          setEditPrice(String(listing.price_tzs || listing.price || ''));
          setSelectedListing(listing);
          setShowEditModal(true);
        }}
        onSellerPress={(targetSeller) => {
          if (targetSeller.id === currentSeller?.id) {
            setActiveTab('profile');
          } else {
            setProfileHistoryStack([]);
            setRestorePublicConnectionsTab(null);
            setRestoreMyProfileConnectionsTab(null);
            setActivePublicSeller(targetSeller);
          }
        }}
        onPublishStory={(story) => setUserStories((prev) => [story, ...prev])}
        myListings={myListings}
        onSelectListing={(item) => {
          handleRecordListingView(item);
        }}
        isListingBoostActive={isListingBoostActive}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: MODERN LISTING DETAILS PAGE (MATCHING SCREENSHOT)      */}
      {/* ------------------------------------------------------------- */}
      <ListingDetailModal
        visible={!!activeDetailListing}
        listing={activeDetailListing}
        onClose={() => setActiveDetailListing(null)}
        currentSeller={currentSeller}
        isListingBoostActive={isListingBoostActive}
        onBoostPress={(listing) => {
          setActiveDetailListing(null);
          setBoostListing(listing);
        }}
        onEditPress={(listing) => {
          setActiveDetailListing(null);
          setEditTitle(listing.title || '');
          setEditPrice(String(listing.price_tzs || listing.price || ''));
          setSelectedListing(listing);
          setShowEditModal(true);
        }}
        savedListingIds={savedListingIds}
        onToggleSave={handleToggleSaveListing}
        followedSellerIds={followedSellerIds}
        onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
        coinsBalance={coinsBalance}
        walletCurrency={walletCurrency}
        isSavingEdit={isSavingEdit}
        isBoosting={isBoosting}
        onSaveEdit={(target, payload) => handleSaveListingEdit(payload, target)}
        onDeleteListing={handleDeleteListingFromEdit}
        onChangeStatus={handleUpdateListingStatus}
        onConfirmBoost={(target, plan) => handleConfirmBoost(plan, target)}
        onRefreshWallet={refreshWallet}
        onOpenRecharge={() => {
          setSelectedRechargePack(null);
          setShowRechargeModal(true);
        }}
        onSellerPress={(targetSeller) => {
          setActiveDetailListing(null);
          if (targetSeller.id === currentSeller?.id) {
            setActiveTab('profile');
          } else {
            setProfileHistoryStack([]);
            setRestorePublicConnectionsTab(null);
            setRestoreMyProfileConnectionsTab(null);
            setActivePublicSeller(targetSeller);
          }
        }}
        onPublishStory={(story) => setUserStories((prev) => [story, ...prev])}
        myListings={myListings}
        allListings={visibleListings}
      />

      {/* ------------------------------------------------------------- */}
      {/* MODAL: PUBLIC SELLER PROFILE FOR NON-USERS / OTHER SELLERS    */}
      {/* ------------------------------------------------------------- */}
      <PublicProfileModal
        visible={!!activePublicSeller}
        onClose={handleClosePublicProfile}
        seller={activePublicSeller}
        currentSeller={currentSeller}
        sellerListings={publicSellerListings}
        allListings={visibleListings}
        allSellers={visibleAllSellers}
        isFollowing={activePublicSeller ? followedSellerIds.includes(activePublicSeller.id) : false}
        followedSellerIds={followedSellerIds}
        onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
        onOpenListingDetail={(item) => {
          setActivePublicSeller(null);
          setProfileHistoryStack([]);
          handleOpenListingDetail(item);
        }}
        renderInlineListingDetail={renderInlineListingDetailModal}
        onSelectSeller={(target, fromTab) => handleOpenSellerWithHistory(target, activePublicSeller, fromTab)}
        restoreConnectionsTab={restorePublicConnectionsTab}
        onSellerBlocked={(blockedSeller) => {
          setActivePublicSeller(null);
          setProfileHistoryStack([]);
          if (
            activeDetailListing &&
            String(activeDetailListing.seller_id || activeDetailListing.sellers?.id) ===
              String(blockedSeller.id)
          ) {
            setActiveDetailListing(null);
          }
          setBlockedSuccessName(sanitizeDisplayName(blockedSeller.full_name, 'This seller'));
        }}
      />

      {/* FULL-PAGE RIGHT-TO-LEFT FLOW: Own Followers & Following */}
      <UserConnectionsPage
        inline={true}
        visible={Boolean(myConnectionsTab)}
        onClose={() => setMyConnectionsTab(null)}
        initialTab={myConnectionsTab || 'followers'}
        user={currentSeller}
        isMyOwnProfile={true}
        followedSellerIds={followedSellerIds}
        allSellers={visibleAllSellers}
        currentSellerId={currentSeller?.id ? String(currentSeller.id) : null}
        onToggleFollow={(sellerId, sellerName) => handleToggleFollow(sellerId, sellerName || '')}
        renderStackedProfile={(selected, onCloseProfile) => (
          <PublicProfileModal
            inline={true}
            visible={true}
            seller={selected}
            onClose={onCloseProfile}
            currentSeller={currentSeller}
            sellerListings={visibleListings.filter(
              (l) => String(l.seller_id || l.sellers?.id) === String(selected.id)
            )}
            allListings={visibleListings}
            allSellers={visibleAllSellers}
            isFollowing={followedSellerIds.includes(String(selected.id))}
            followedSellerIds={followedSellerIds}
            onToggleFollow={(sid, sname) => handleToggleFollow(sid, sname || '')}
            onOpenListingDetail={handleOpenListingDetail}
            renderInlineListingDetail={renderInlineListingDetailModal}
          />
        )}
        onSelectUser={(selected) => {
          const returnTab = myConnectionsTab || 'followers';
          setMyConnectionsTab(null);
          handleOpenSellerWithHistory(selected, null, returnTab);
        }}
      />

      <CenteredSuccessHud
        inline={true}
        visible={Boolean(blockedSuccessName)}
        title="Account Blocked"
        subtitle={
          blockedSuccessName
            ? `${blockedSuccessName} has been blocked. You won't see their listings or profile.`
            : "This seller has been blocked. You won't see their listings or profile."
        }
        iconName="ban-outline"
        iconColor="#EF4444"
        iconBgColor="rgba(239, 68, 68, 0.14)"
        buttonText="Done"
        onDismiss={() => setBlockedSuccessName(null)}
      />

      <CenteredSuccessHud
        inline={true}
        visible={Boolean(reviewSuccessSellerName)}
        title="Review Posted"
        subtitle={
          reviewSuccessSellerName
            ? `Thanks for rating ${reviewSuccessSellerName}. Your review is now live.`
            : 'Thanks for sharing your review.'
        }
        iconName="star"
        iconColor="#F59E0B"
        iconBgColor="rgba(245, 158, 11, 0.14)"
        buttonText="Done"
        onDismiss={() => setReviewSuccessSellerName(null)}
      />

      {/* FULL-PAGE ORDER DETAILS SCREEN */}
      <OrderDetailScreen
        visible={Boolean(activeOrderDetail)}
        order={activeOrderDetail}
        currentSeller={currentSeller}
        hasOverlayAbove={Boolean(activeCallBackOrder || activeCall)}
        isUpdatingStatus={Boolean(
          activeOrderDetail?.leadId && updatingOrderStatusId === activeOrderDetail.leadId
        )}
        onClose={() => setActiveOrderDetail(null)}
        onCallBack={(order) => {
          setActiveCallBackOrder(order);
        }}
        onUpdateStatus={(order, nextStatus) => {
          void handleUpdateOrderStatus(order, nextStatus);
        }}
        onViewPost={(order) => {
          setActiveOrderDetail(null);
          if (order.matchedListing) {
            handleOpenListingDetail(order.matchedListing);
          } else if (order.listingId) {
            void handleNotificationRoute({
              route: 'listing',
              listingId: order.listingId,
            });
          } else if (order.notifForFallback?.data) {
            void handleNotificationRoute(order.notifForFallback.data);
          }
        }}
        onOpenBuyerProfile={(buyer) => {
          setActiveOrderDetail(null);
          handleOpenSellerWithHistory(buyer, null);
        }}
        onReviewSubmitted={(order) => {
          setReviewSuccessSellerName(
            sanitizeDisplayName(order.sellerName, 'this seller')
          );
        }}
      />

      {/* FULL-PAGE REVIEW DETAILS SCREEN */}
      <ReviewDetailScreen
        visible={Boolean(activeReviewDetail)}
        review={activeReviewDetail}
        hasOverlayAbove={Boolean(activeCall)}
        onClose={() => setActiveReviewDetail(null)}
        onViewPost={(review) => {
          setActiveReviewDetail(null);
          if (review.matchedListing) {
            handleOpenListingDetail(review.matchedListing);
          } else if (review.listingId) {
            void handleNotificationRoute({
              route: 'listing',
              listingId: review.listingId,
            });
          } else if (review.notifForFallback?.data) {
            void handleNotificationRoute(review.notifForFallback.data);
          }
        }}
        onOpenReviewerProfile={(reviewer) => {
          setActiveReviewDetail(null);
          handleOpenSellerWithHistory(reviewer, null);
        }}
      />

      {/* FULL-PAGE CALL COUNTERPARTY SCREEN (Seller Call Back or Buyer Call Seller) */}
      <CallOptionsSheet
        visible={Boolean(activeCallBackOrder)}
        role={activeCallBackOrder?.viewerRole === 'buyer' ? 'seller' : 'buyer'}
        seller={
          activeCallBackOrder
            ? activeCallBackOrder.viewerRole === 'buyer'
              ? {
                  id: activeCallBackOrder.sellerId || undefined,
                  full_name: activeCallBackOrder.sellerName || 'Seller',
                  avatar_url: activeCallBackOrder.sellerAvatar || null,
                  phone: activeCallBackOrder.sellerPhone || null,
                  whatsapp_phone: activeCallBackOrder.sellerPhone || null,
                  location: activeCallBackOrder.sellerLocation || activeCallBackOrder.location,
                  is_verified: activeCallBackOrder.sellerVerified,
                }
              : {
                  id: activeCallBackOrder.buyerId || undefined,
                  full_name: activeCallBackOrder.buyerName,
                  avatar_url: activeCallBackOrder.buyerAvatar,
                  phone: activeCallBackOrder.buyerPhone,
                  whatsapp_phone: activeCallBackOrder.buyerPhone,
                  location: activeCallBackOrder.buyerLocation || activeCallBackOrder.location,
                  is_verified: activeCallBackOrder.buyerVerified,
                }
            : null
        }
        listing={
          activeCallBackOrder
            ? activeCallBackOrder.matchedListing ||
              (activeCallBackOrder.itemTitle
                ? {
                    id: activeCallBackOrder.listingId,
                    title: activeCallBackOrder.itemTitle,
                    price_tzs: activeCallBackOrder.totalPriceNum,
                    thumbnail_url: activeCallBackOrder.productImage,
                  }
                : undefined)
            : undefined
        }
        onClose={() => setActiveCallBackOrder(null)}
        onCallInApp={() => {
          if (!activeCallBackOrder) return;
          const isBuyer = activeCallBackOrder.viewerRole === 'buyer';
          const targetId = isBuyer
            ? activeCallBackOrder.sellerId
            : activeCallBackOrder.buyerId;
          const targetName = isBuyer
            ? activeCallBackOrder.sellerName || 'Seller'
            : activeCallBackOrder.buyerName;
          const targetAvatar = isBuyer
            ? activeCallBackOrder.sellerAvatar || null
            : activeCallBackOrder.buyerAvatar;
          const targetPhone = isBuyer
            ? activeCallBackOrder.sellerPhone || null
            : activeCallBackOrder.buyerPhone;
          const targetVerified = isBuyer
            ? activeCallBackOrder.sellerVerified
            : activeCallBackOrder.buyerVerified;

          if (!targetId) {
            Alert.alert(
              'NIA Call Unavailable',
              isBuyer
                ? 'Seller account information is unavailable.'
                : 'This buyer placed an order without a linked NIA account.'
            );
            return;
          }
          if (currentSeller?.id && String(targetId) === String(currentSeller.id)) {
            Alert.alert('Your Order', 'You cannot place an in-app call to yourself.');
            return;
          }
          void startInAppCall({
            callee: {
              id: targetId,
              full_name: targetName,
              avatar_url: targetAvatar,
              phone: targetPhone,
              is_verified: targetVerified,
            },
            listing:
              activeCallBackOrder.matchedListing ||
              (activeCallBackOrder.itemTitle
                ? {
                    id: activeCallBackOrder.listingId,
                    title: activeCallBackOrder.itemTitle,
                    price_tzs: activeCallBackOrder.totalPriceNum,
                    thumbnail_url: activeCallBackOrder.productImage,
                  }
                : undefined),
          });
        }}
        onCallPhone={() => {
          const isBuyer = activeCallBackOrder?.viewerRole === 'buyer';
          const phone = String(
            (isBuyer
              ? activeCallBackOrder?.sellerPhone
              : activeCallBackOrder?.buyerPhone) || ''
          ).trim();
          if (!phone) {
            Alert.alert(
              'Phone Unavailable',
              isBuyer
                ? 'Phone number not available for this seller.'
                : 'Phone number not available for this buyer.'
            );
            return;
          }
          Linking.openURL(`tel:${phone}`).catch(() => {
            Alert.alert('Dial Failed', `Could not start phone call to ${phone}.`);
          });
        }}
      />

      {/* EPHEMERAL FOLLOWED SELLER NEW POST BANNER (never saved to Notifications tab) */}
      {ephemeralPostBanner &&
        !ephemeralLiveBanner &&
        !showLiveBroadcaster &&
        !activeLiveViewerStream && (
          <View
            style={[
              styles.ephemeralLiveBanner,
              { top: Math.max(insets.top, 10) + 6, zIndex: 378 },
            ]}
          >
            <View style={styles.ephemeralLiveLeft}>
              {ephemeralPostBanner.image ? (
                <Image
                  source={{ uri: ephemeralPostBanner.image }}
                  style={styles.ephemeralPostThumb}
                  contentFit="cover"
                />
              ) : ephemeralPostBanner.sellerAvatar ? (
                <Image
                  source={{ uri: ephemeralPostBanner.sellerAvatar }}
                  style={styles.ephemeralLiveAvatar}
                  contentFit="cover"
                />
              ) : (
                <DefaultUserAvatar size={36} />
              )}
              <View style={styles.ephemeralLiveTextWrap}>
                <Text style={styles.ephemeralLiveTitle} numberOfLines={1}>
                  {ephemeralPostBanner.sellerName} posted a new item
                </Text>
                <Text style={styles.ephemeralLiveSub} numberOfLines={1}>
                  {ephemeralPostBanner.title}
                </Text>
              </View>
            </View>
            <View style={styles.ephemeralLiveActions}>
              <TouchableOpacity
                style={styles.ephemeralViewBtn}
                onPress={() => {
                  const lid = ephemeralPostBanner.listingId;
                  dismissEphemeralPostBanner();
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  void handleNotificationRoute({ route: 'listing', listingId: lid });
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.ephemeralViewText}>View</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.ephemeralDismissBtn}
                onPress={dismissEphemeralPostBanner}
                hitSlop={8}
              >
                <Ionicons name="close" size={16} color="rgba(255,255,255,0.75)" />
              </TouchableOpacity>
            </View>
          </View>
        )}

      {/* EPHEMERAL LIVE STREAM BANNER (never saved to Notifications tab) */}
      {ephemeralLiveBanner && !showLiveBroadcaster && !activeLiveViewerStream && (
        <View
          style={[
            styles.ephemeralLiveBanner,
            { top: Math.max(insets.top, 10) + 6 },
          ]}
        >
          <View style={styles.ephemeralLiveLeft}>
            {ephemeralLiveBanner.host_avatar ? (
              <Image
                source={{ uri: ephemeralLiveBanner.host_avatar }}
                style={styles.ephemeralLiveAvatar}
                contentFit="cover"
              />
            ) : (
              <DefaultUserAvatar size={36} />
            )}
            <View style={styles.ephemeralLiveTextWrap}>
              <Text style={styles.ephemeralLiveTitle} numberOfLines={1}>
                {sanitizeDisplayName(ephemeralLiveBanner.host_name, 'Nia Seller')} is live now
              </Text>
              {Boolean(ephemeralLiveBanner.title) && (
                <Text style={styles.ephemeralLiveSub} numberOfLines={1}>
                  {ephemeralLiveBanner.title}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.ephemeralLiveActions}>
            <TouchableOpacity
              style={styles.ephemeralJoinBtn}
              onPress={() => {
                const target = ephemeralLiveBanner;
                dismissEphemeralLiveBanner();
                triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                setActiveLiveViewerStream(target);
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.ephemeralJoinText}>Join</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ephemeralDismissBtn}
              onPress={dismissEphemeralLiveBanner}
              hitSlop={8}
            >
              <Ionicons name="close" size={16} color="rgba(255,255,255,0.75)" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* FULL-SCREEN LIVE SHOPPING BROADCASTER STUDIO */}
      <LiveBroadcasterScreen
        visible={showLiveBroadcaster}
        currentSeller={currentSeller}
        myListings={myListings}
        allSellers={visibleAllSellers}
        onClose={() => setShowLiveBroadcaster(false)}
        onStreamCreated={(stream) => {
          setActiveLiveStreams((prev) => [
            stream,
            ...prev.filter((s) => s.id !== stream.id),
          ]);
        }}
        onStreamEnded={(streamId) => {
          setActiveLiveStreams((prev) => prev.filter((s) => s.id !== streamId));
        }}
        onShowLiveAnalysis={(payload) => {
          setShowLiveBroadcaster(false);
          setLiveAnalysisSummary(payload);
        }}
      />

      {/* FULL-SCREEN LIVE SHOPPING VIEWER PLAYER */}
      <LiveViewerScreen
        stream={activeLiveViewerStream}
        currentSeller={currentSeller}
        followedSellerIds={followedSellerIds}
        allListings={visibleListings}
        onClose={() => setActiveLiveViewerStream(null)}
        onToggleFollow={(sellerId, sellerName) =>
          handleToggleFollow(sellerId, sellerName || '')
        }
        onOpenSellerProfile={(targetSeller) => {
          if (String(targetSeller.id) === String(currentSeller?.id)) {
            setActiveLiveViewerStream(null);
            setActiveTab('profile');
          } else {
            handleOpenSellerWithHistory(targetSeller, null);
          }
        }}
        onOpenListingDetail={(listing) => {
          handleOpenListingDetail(listing);
        }}
      />

      {/* FULL-PAGE RIGHT-TO-LEFT LIVE ANALYSIS */}
      <LiveAnalysisScreen
        summary={liveAnalysisSummary}
        currentSeller={currentSeller}
        followedSellerIds={followedSellerIds}
        onClose={() => setLiveAnalysisSummary(null)}
        onToggleFollow={(sellerId, sellerName) =>
          handleToggleFollow(sellerId, sellerName || '')
        }
        onOpenSellerProfile={(targetSeller) => {
          if (String(targetSeller.id) === String(currentSeller?.id)) {
            setLiveAnalysisSummary(null);
            setActiveTab('profile');
          } else {
            handleOpenSellerWithHistory(targetSeller, null);
          }
        }}
      />

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  tabContentContainer: {
    flex: 1,
  },
  tabContentHidden: {
    display: 'none',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  bottomTabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    width: '100%',
    zIndex: 40,
    elevation: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  navBarSlot: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navPill: {
    width: 50,
    height: 36,
    borderRadius: 14,
    backgroundColor: 'transparent',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  navPillActive: {
    backgroundColor: '#F1F5F9',
  },
  navCenterButton: {
    width: 50,
    height: 36,
    borderRadius: 14,
    backgroundColor: '#000000',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navCenterButtonActive: {
    backgroundColor: '#1E293B',
  },
  navNotificationBadge: {
    position: 'absolute',
    top: 0,
    right: 4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navNotificationBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    includeFontPadding: false,
    textAlign: 'center',
  },
  navProfileAvatarWrap: {
    width: 29,
    height: 29,
    borderRadius: 14.5,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navProfileAvatarWrapActive: {
    borderColor: '#000000',
    borderWidth: 2,
  },
  navProfileAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  navProfileAvatarPlaceholder: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navProfileAvatarText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  postTopBannerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  postBannerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  postBannerBoostBox: {
    alignItems: 'flex-end',
  },
  postBannerBoostLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  postBannerBoostAmount: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  postBannerTzs: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  postCreateCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 44,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  postCameraSquare: {
    width: 68,
    height: 68,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  postCreateHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 18,
  },
  startPostingButton: {
    backgroundColor: '#000000',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 26,
  },
  startPostingButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  postingGuideCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 20,
  },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  guideTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  guideSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 17,
  },
  ephemeralLiveBanner: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 380,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 10,
  },
  ephemeralLiveLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ephemeralLiveAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#EC265A',
  },
  ephemeralLiveTextWrap: {
    flex: 1,
  },
  ephemeralLiveTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  ephemeralLiveSub: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 1,
  },
  ephemeralLiveActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ephemeralJoinBtn: {
    backgroundColor: '#EC265A',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
  },
  ephemeralJoinText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  ephemeralDismissBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ephemeralPostThumb: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#1E293B',
  },
  ephemeralViewBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
  },
  ephemeralViewText: {
    color: '#0F172A',
    fontSize: 12.5,
    fontWeight: '800',
  },
});
