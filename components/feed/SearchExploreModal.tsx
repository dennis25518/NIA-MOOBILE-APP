import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  TextInput,
  ScrollView,
  RefreshControl,
  Platform,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../types/marketplace';
import { CANONICAL_CATEGORIES, MainCategoryItem } from '../../lib/commerce/taxonomy';
import { supabase } from '../../lib/core/supabase';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import {
  getCachedBlockedRelation,
  subscribeToBlockChanges,
} from '../../lib/auth/blockService';
import { buildExploreFeed, seededShuffle } from '../../lib/commerce/feedAlgorithm';
import { ListingDetailModal } from '../listings/ListingDetailModal';
import { PublicProfileModal } from '../profile/PublicProfileModal';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { VoiceCallModalPortal } from '../../lib/calls/voiceCallContext';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const EXPLORE_GRID_GAP = 1.5;
const EXPLORE_TILE_WIDTH = (SCREEN_WIDTH - EXPLORE_GRID_GAP * 2) / 3;
const SECTION_HORIZONTAL_PADDING = 16;
const RECENT_SEARCHES_KEY = '@nia_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

// Session-stable seed so closing & reopening Search keeps the exact same
// Explore products and Suggested Users until the user pulls down to refresh.
let sessionExploreSeed = Date.now();

type ResultTab = 'all' | 'products' | 'shops';
type SortOption = 'relevant' | 'newest' | 'price_asc' | 'price_desc';

const getShortCategoryLabel = (label: string): string =>
  label.split(/[,&]/)[0].trim() || label;

const findCanonicalCategory = (value?: string): MainCategoryItem | undefined => {
  const clean = String(value || '').trim().toLowerCase();
  if (!clean || clean === 'all') return undefined;
  return CANONICAL_CATEGORIES.find(
    (c) => c.id.toLowerCase() === clean || c.label.toLowerCase() === clean
  );
};

const listingMatchesCategory = (listing: any, selectedValue?: string): boolean => {
  const clean = String(selectedValue || '').trim().toLowerCase();
  if (!clean || clean === 'all') return true;
  const cat = findCanonicalCategory(selectedValue);
  const itemCat = String(listing?.category || '').trim().toLowerCase();
  const itemSub = String(listing?.subcategory || '').trim().toLowerCase();

  if (!cat) {
    return itemCat.includes(clean) || itemSub.includes(clean);
  }

  const catId = cat.id.toLowerCase();
  const catLabel = cat.label.toLowerCase();
  if (itemCat === catId || itemCat === catLabel || itemCat.includes(catLabel)) {
    return true;
  }

  return cat.subcategories.some((sub) => {
    const subId = sub.id.toLowerCase();
    const subLabel = sub.label.toLowerCase();
    return (
      itemSub === subId ||
      itemSub === subLabel ||
      itemCat === subId ||
      itemCat === subLabel
    );
  });
};

const SORT_LABELS: Record<SortOption, string> = {
  relevant: 'Recommended',
  newest: 'Newest First',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
};

const parsePriceNum = (item: any): number => {
  const raw = item?.price_tzs ?? item?.price ?? 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const parsed = parseInt(String(raw).replace(/[^0-9]/g, ''), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const formatTzsPrice = (item: any): string => {
  const num = parsePriceNum(item);
  if (num <= 0) return '';
  return `TZS ${num.toLocaleString('en-US')}`;
};

const sanitizePostgrestTerm = (raw: string): string =>
  raw
    .replace(/[,()%_*\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const getListingThumb = (item: any): string => {
  if (item?.thumbnail_url) return item.thumbnail_url;
  if (Array.isArray(item?.images) && item.images.length > 0 && item.images[0]) {
    return item.images[0];
  }
  if (item?.image_url) return item.image_url;
  return 'https://eoifowuzoskxbsjejqek.supabase.co/storage/v1/object/public/NIA-ASSETS/listing_images/listing-photos/1794419974080-55gg3.webp';
};

interface SearchExploreModalProps {
  visible: boolean;
  onClose: () => void;
  listings: any[];
  allSellers?: SellerProfile[];
  onSelectListing?: (listing: any) => void;
  isListingBoostActive?: (listing: any) => boolean;
  searchQuery?: string;
  setSearchQuery?: (query: string) => void;
  selectedCategory?: string;
  setSelectedCategory?: (category: string) => void;
  currentSeller?: SellerProfile | null;
  savedListingIds?: string[];
  onToggleSave?: (listingId: string) => void;
  followedSellerIds?: string[];
  onToggleFollow?: (sellerId: string, sellerName?: string) => void;
  onEditPress?: (listing: any) => void;
  onSellerPress?: (seller: any) => void;
  onPublishStory?: (story: any) => void;
  myListings?: any[];
}

export const SearchExploreModal: React.FC<SearchExploreModalProps> = ({
  visible,
  onClose,
  listings,
  allSellers = [],
  onSelectListing,
  isListingBoostActive = () => false,
  searchQuery: externalSearchQuery,
  setSearchQuery: setExternalSearchQuery,
  selectedCategory: externalSelectedCategory,
  setSelectedCategory: setExternalSelectedCategory,
  currentSeller = null,
  savedListingIds = [],
  onToggleSave,
  followedSellerIds = [],
  onToggleFollow,
  onEditPress,
  onSellerPress,
  onPublishStory,
  myListings = [],
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  // Stack navigation overlays preserved on top of Search
  const [inlineDetailListing, setInlineDetailListing] = useState<any | null>(null);
  const [inlineSellerProfile, setInlineSellerProfile] = useState<any | null>(null);

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const [internalCategory, setInternalCategory] = useState('All');

  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = setExternalSearchQuery || setInternalSearchQuery;

  const selectedSearchCategory =
    externalSelectedCategory !== undefined ? externalSelectedCategory : internalCategory;
  const setSelectedSearchCategory = setExternalSelectedCategory || setInternalCategory;

  const [activeResultTab, setActiveResultTab] = useState<ResultTab>('all');
  const [sortBy, setSortBy] = useState<SortOption>('relevant');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [showFilterSheet, setShowFilterSheet] = useState(false);

  // Persisted recent searches
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Live remote Supabase results + broader Explore discovery pool merged with local data
  const [explorePool, setExplorePool] = useState<any[]>([]);
  const [exploreSeed, setExploreSeed] = useState<number>(() => sessionExploreSeed);
  const [refreshingExplore, setRefreshingExplore] = useState(false);
  const [remoteListings, setRemoteListings] = useState<any[]>([]);
  const [remoteSellers, setRemoteSellers] = useState<SellerProfile[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const searchSeqRef = useRef(0);
  const prevVisibleRef = useRef(false);
  const hasFetchedExplorePoolRef = useRef(false);
  const lastExploreSellerIdRef = useRef<string | undefined>(
    currentSeller?.id ? String(currentSeller.id) : undefined
  );
  const [isMounted, setIsMounted] = useState(visible);
  const slideAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Keep excluded blocked seller IDs synced live
  const [excludedSellerIds, setExcludedSellerIds] = useState<string[]>(
    () => getCachedBlockedRelation(currentSeller?.id).excludedIds
  );

  useEffect(() => {
    setExcludedSellerIds(getCachedBlockedRelation(currentSeller?.id).excludedIds);
    const unsubscribe = subscribeToBlockChanges((state) => {
      setExcludedSellerIds(state.excludedIds);
    });
    return unsubscribe;
  }, [currentSeller?.id]);

  const excludedSet = useMemo(() => new Set(excludedSellerIds.map(String)), [excludedSellerIds]);

  // Fetch broader Explore pool (48 active items across sellers)
  const fetchExplorePool = useCallback(async () => {
    try {
      let query = supabase
        .from('listings')
        .select(
          '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
        )
        .neq('status', 'sold')
        .order('created_at', { ascending: false })
        .limit(48);

      if (currentSeller?.id) {
        query = query.neq('seller_id', String(currentSeller.id));
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        setExplorePool(data);
      }
    } catch {}
  }, [currentSeller?.id]);

  // Hydrate recent searches & fetch Explore pool once per session/account
  useEffect(() => {
    const sellerKey = currentSeller?.id ? String(currentSeller.id) : undefined;
    if (lastExploreSellerIdRef.current !== sellerKey) {
      lastExploreSellerIdRef.current = sellerKey;
      hasFetchedExplorePoolRef.current = false;
    }

    if (visible) {
      if (!prevVisibleRef.current && !hasFetchedExplorePoolRef.current) {
        hasFetchedExplorePoolRef.current = true;
        void fetchExplorePool();
      }
      prevVisibleRef.current = true;
      AsyncStorage.getItem(RECENT_SEARCHES_KEY)
        .then((raw) => {
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setRecentSearches(
              parsed.map((item) => String(item).trim()).filter(Boolean).slice(0, MAX_RECENT_SEARCHES)
            );
          }
        })
        .catch(() => {});
    } else {
      prevVisibleRef.current = false;
    }
  }, [visible, fetchExplorePool, currentSeller?.id]);

  // Right-to-left slide mount & exit animation
  useEffect(() => {
    if (visible) {
      setIsMounted(true);
      slideAnim.stopAnimation();
      slideAnim.setValue(0);
      Animated.timing(slideAnim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (isMounted) {
      Keyboard.dismiss();
      slideAnim.stopAnimation();
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsMounted(false);
          setInlineDetailListing(null);
          setInlineSellerProfile(null);
          setShowFilterSheet(false);
        }
      });
    }
  }, [visible, slideAnim, isMounted]);

  const handleRefreshExplore = useCallback(async () => {
    triggerHaptic();
    setRefreshingExplore(true);
    sessionExploreSeed = Date.now();
    setExploreSeed(sessionExploreSeed);
    await fetchExplorePool();
    setRefreshingExplore(false);
  }, [fetchExplorePool]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setActiveResultTab('all');
    }
  }, [searchQuery]);

  // Close open stacked detail/profile if its seller was blocked
  useEffect(() => {
    if (
      inlineSellerProfile?.id &&
      excludedSet.has(String(inlineSellerProfile.id))
    ) {
      setInlineSellerProfile(null);
    }
    if (inlineDetailListing) {
      const sid = String(inlineDetailListing.seller_id || inlineDetailListing.sellers?.id || '');
      if (sid && excludedSet.has(sid)) {
        setInlineDetailListing(null);
      }
    }
  }, [excludedSet, inlineSellerProfile, inlineDetailListing]);

  const saveRecentSearchTerm = useCallback((termRaw: string) => {
    const clean = termRaw.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      void AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeRecentSearchTerm = useCallback((term: string) => {
    triggerHaptic();
    setRecentSearches((prev) => {
      const next = prev.filter((t) => t !== term);
      void AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    triggerHaptic();
    setRecentSearches([]);
    void AsyncStorage.removeItem(RECENT_SEARCHES_KEY).catch(() => {});
  }, []);

  // Debounced live Supabase query (searches full database, not just cached page 1)
  useEffect(() => {
    if (!visible) return;
    const trimmed = searchQuery.trim();
    const safeTerm = sanitizePostgrestTerm(trimmed);
    const hasCategory = selectedSearchCategory && selectedSearchCategory !== 'All';

    if (trimmed.length < 2 && !hasCategory) {
      setRemoteListings([]);
      setRemoteSellers([]);
      setIsSearchingRemote(false);
      return;
    }

    const requestId = ++searchSeqRef.current;
    setIsSearchingRemote(true);

    const timer = setTimeout(async () => {
      try {
        let listingsQuery = supabase
          .from('listings')
          .select(
            '*, sellers:seller_id (id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, followers_count, following_count, bio, category)'
          )
          .order('created_at', { ascending: false })
          .limit(40);

        if (hasCategory) {
          const matchedCat = findCanonicalCategory(selectedSearchCategory);
          if (matchedCat) {
            const safeLabel = sanitizePostgrestTerm(matchedCat.label);
            const clauses = [`category.eq.${matchedCat.id}`];
            if (safeLabel) {
              clauses.push(`category.ilike.%${safeLabel}%`);
            }
            const subIds = matchedCat.subcategories.map((s) => s.id).filter(Boolean);
            if (subIds.length > 0) {
              clauses.push(`subcategory.in.(${subIds.join(',')})`);
            }
            listingsQuery = listingsQuery.or(clauses.join(','));
          } else {
            const safeCat = sanitizePostgrestTerm(selectedSearchCategory);
            if (safeCat) {
              listingsQuery = listingsQuery.or(
                `category.ilike.%${safeCat}%,subcategory.ilike.%${safeCat}%`
              );
            }
          }
        }

        if (safeTerm.length >= 2) {
          listingsQuery = listingsQuery.or(
            `title.ilike.%${safeTerm}%,description.ilike.%${safeTerm}%,category.ilike.%${safeTerm}%,subcategory.ilike.%${safeTerm}%,location.ilike.%${safeTerm}%`
          );
        }

        const sellerPromise =
          safeTerm.length >= 2
            ? supabase
                .from('sellers')
                .select(
                  'id, full_name, avatar_url, location, is_verified, phone, whatsapp_phone, rating_score, reviews_count, followers_count, following_count, bio, category, created_at'
                )
                .or(
                  `full_name.ilike.%${safeTerm}%,location.ilike.%${safeTerm}%,category.ilike.%${safeTerm}%`
                )
                .limit(20)
            : Promise.resolve({ data: [], error: null } as any);

        const [listingsRes, sellersRes] = await Promise.all([listingsQuery, sellerPromise]);

        if (searchSeqRef.current !== requestId) return;

        if (!listingsRes.error && Array.isArray(listingsRes.data)) {
          setRemoteListings(listingsRes.data);
        }
        if (!sellersRes.error && Array.isArray(sellersRes.data)) {
          setRemoteSellers(sellersRes.data);
        }
      } catch {
        // Silently rely on local feed data if offline
      } finally {
        if (searchSeqRef.current === requestId) {
          setIsSearchingRemote(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
    };
  }, [visible, searchQuery, selectedSearchCategory]);

  // Merge local feed + broader Explore pool + remote search hits without duplicates, excluding blocked sellers
  const mergedListings = useMemo(() => {
    const map = new Map<string, any>();
    const addItems = (list: any[]) => {
      for (const item of list || []) {
        if (!item?.id) continue;
        const sid = String(item.seller_id || item.sellers?.id || '');
        if (sid && excludedSet.has(sid)) continue;
        const key = String(item.id);
        if (!map.has(key)) {
          map.set(key, item);
        }
      }
    };
    addItems(listings);
    addItems(explorePool);
    addItems(remoteListings);
    return Array.from(map.values());
  }, [listings, explorePool, remoteListings, excludedSet]);

  // Merge local directory + seller objects from listings + remote seller hits
  const mergedSellers = useMemo(() => {
    const map = new Map<string, SellerProfile>();
    const addSeller = (raw: any) => {
      if (!raw?.id) return;
      const sid = String(raw.id);
      if (excludedSet.has(sid)) return;
      const existing = map.get(sid);
      map.set(sid, {
        ...(existing || {}),
        ...raw,
        full_name: sanitizeDisplayName(raw.full_name || existing?.full_name, 'Nia Seller'),
      });
    };

    for (const s of allSellers) addSeller(s);
    for (const l of mergedListings) {
      if (l?.sellers?.id) addSeller(l.sellers);
    }
    for (const s of remoteSellers) addSeller(s);

    return Array.from(map.values());
  }, [allSellers, mergedListings, remoteSellers, excludedSet]);

  const hasQuery = searchQuery.trim().length > 0;
  const hasNonCategoryFilters = sortBy !== 'relevant' || verifiedOnly;
  const hasActiveFilters = hasNonCategoryFilters || selectedSearchCategory !== 'All';
  const isExploreMode = !hasQuery && !hasActiveFilters;
  const showCategoryStrip = !hasQuery || activeResultTab !== 'shops';

  // Filtered & sorted products (Explore mode hides own posts & sold items)
  const productResults = useMemo(() => {
    const myId = currentSeller?.id ? String(currentSeller.id) : '';
    let result = isExploreMode
      ? mergedListings.filter((l) => {
          const sid = String(l.seller_id || l.sellers?.id || '');
          const isOwn = Boolean(myId && sid === myId);
          const isSold = String(l.status || '').toLowerCase() === 'sold';
          return !isOwn && !isSold;
        })
      : [...mergedListings];

    if (selectedSearchCategory && selectedSearchCategory !== 'All') {
      result = result.filter((l) => listingMatchesCategory(l, selectedSearchCategory));
    }

    if (verifiedOnly) {
      result = result.filter((l) => Boolean(l.sellers?.is_verified));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (l) =>
          l.title?.toLowerCase().includes(q) ||
          l.description?.toLowerCase().includes(q) ||
          l.category?.toLowerCase().includes(q) ||
          l.subcategory?.toLowerCase().includes(q) ||
          l.location?.toLowerCase().includes(q) ||
          l.sellers?.full_name?.toLowerCase().includes(q)
      );
    }

    if (sortBy === 'newest') {
      result.sort((a, b) => {
        const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
        return tb - ta;
      });
    } else if (sortBy === 'price_asc') {
      result.sort((a, b) => {
        const pa = parsePriceNum(a);
        const pb = parsePriceNum(b);
        if (pa <= 0 && pb > 0) return 1;
        if (pb <= 0 && pa > 0) return -1;
        return pa - pb;
      });
    } else if (sortBy === 'price_desc') {
      result.sort((a, b) => parsePriceNum(b) - parsePriceNum(a));
    } else if (isExploreMode) {
      // Explore mode: fresh session shuffle + anti-cluster by seller & category + spaced boosts
      return buildExploreFeed(result, {
        userId: currentSeller?.id || 'guest',
        refreshSeed: exploreSeed,
        isBoostActive: (item) => isListingBoostActive(item),
        boostInterval: 5,
      });
    } else {
      // Active search / filtered Recommended: prioritize boosted items, then newest
      result.sort((a, b) => {
        const ab = isListingBoostActive(a) ? 1 : 0;
        const bb = isListingBoostActive(b) ? 1 : 0;
        if (ab !== bb) return bb - ab;
        const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
        return tb - ta;
      });
    }

    return result;
  }, [
    mergedListings,
    isExploreMode,
    exploreSeed,
    currentSeller?.id,
    selectedSearchCategory,
    verifiedOnly,
    searchQuery,
    sortBy,
    isListingBoostActive,
  ]);

  // Track sellers with at least one active listing for Suggested Users ranking
  const activeListingSellerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of mergedListings) {
      if (String(item?.status || '').toLowerCase() === 'sold') continue;
      const sid = item?.seller_id || item?.sellers?.id;
      if (sid) ids.add(String(sid));
    }
    return ids;
  }, [mergedListings]);

  // Featured users for Explore strip (excludes self & blocked; ranks verified/photo/active
  // sellers first while keeping users without profile pictures included and discoverable)
  const featuredShops = useMemo(() => {
    const myId = currentSeller?.id ? String(currentSeller.id) : '';
    const eligible = mergedSellers.filter((s) => String(s.id) !== myId);
    const hasAvatar = (s: SellerProfile) =>
      Boolean(s.avatar_url && String(s.avatar_url).trim().length > 0);
    const hasActivePost = (s: SellerProfile) => activeListingSellerIds.has(String(s.id));

    const verifiedWithAvatar: SellerProfile[] = [];
    const verifiedNoAvatar: SellerProfile[] = [];
    const photoAndActive: SellerProfile[] = [];
    const photoOnly: SellerProfile[] = [];
    const activeNoPhoto: SellerProfile[] = [];
    const otherNoPhoto: SellerProfile[] = [];

    for (const s of eligible) {
      const verified = Boolean(s.is_verified);
      const avatar = hasAvatar(s);
      const active = hasActivePost(s);
      if (verified && avatar) {
        verifiedWithAvatar.push(s);
      } else if (verified) {
        verifiedNoAvatar.push(s);
      } else if (avatar && active) {
        photoAndActive.push(s);
      } else if (avatar) {
        photoOnly.push(s);
      } else if (active) {
        activeNoPhoto.push(s);
      } else {
        otherNoPhoto.push(s);
      }
    }

    return [
      ...seededShuffle(verifiedWithAvatar, exploreSeed + 7),
      ...seededShuffle(verifiedNoAvatar, exploreSeed + 11),
      ...seededShuffle(photoAndActive, exploreSeed + 19),
      ...seededShuffle(photoOnly, exploreSeed + 29),
      ...seededShuffle(activeNoPhoto, exploreSeed + 37),
      ...seededShuffle(otherNoPhoto, exploreSeed + 43),
    ].slice(0, 18);
  }, [mergedSellers, currentSeller?.id, exploreSeed, activeListingSellerIds]);

  // Matching shops for Search Results
  const shopResults = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    let list = [...mergedSellers];

    if (verifiedOnly) {
      list = list.filter((s) => Boolean(s.is_verified));
    }

    if (q) {
      list = list.filter(
        (s) =>
          s.full_name?.toLowerCase().includes(q) ||
          s.location?.toLowerCase().includes(q) ||
          s.category?.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      const av = a.is_verified ? 1 : 0;
      const bv = b.is_verified ? 1 : 0;
      if (av !== bv) return bv - av;
      return Number(b.followers_count || 0) - Number(a.followers_count || 0);
    });
  }, [mergedSellers, searchQuery, verifiedOnly]);

  const handleOpenProduct = (item: any) => {
    triggerHaptic();
    if (searchQuery.trim().length >= 2) {
      saveRecentSearchTerm(searchQuery);
    }
    setInlineDetailListing(item);
    onSelectListing?.(item);
  };

  const handleOpenShop = (shop: SellerProfile) => {
    triggerHaptic();
    if (searchQuery.trim().length >= 2) {
      saveRecentSearchTerm(searchQuery);
    }
    if (currentSeller?.id && String(shop.id) === String(currentSeller.id)) {
      onClose();
      onSellerPress?.(shop);
      return;
    }
    setInlineSellerProfile(shop);
  };

  const handleResetFilters = () => {
    triggerHaptic();
    setSelectedSearchCategory('All');
    setSortBy('relevant');
    setVerifiedOnly(false);
  };

  const handleModalRequestClose = () => {
    if (showFilterSheet) {
      setShowFilterSheet(false);
    } else if (inlineSellerProfile) {
      setInlineSellerProfile(null);
    } else if (inlineDetailListing) {
      setInlineDetailListing(null);
    } else {
      Keyboard.dismiss();
      onClose();
    }
  };

  const handleModalRequestCloseRef = useRef(handleModalRequestClose);
  handleModalRequestCloseRef.current = handleModalRequestClose;

  const hasInnerOverlayRef = useRef(false);
  hasInnerOverlayRef.current = Boolean(
    showFilterSheet || inlineSellerProfile || inlineDetailListing
  );

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleModalRequestCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const edgeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !hasInnerOverlayRef.current &&
        gestureState.x0 <= 28 &&
        gestureState.dx > 10 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
      onPanResponderMove: (_, gestureState) => {
        const progress = Math.max(
          0,
          Math.min(1, 1 - gestureState.dx / SCREEN_WIDTH)
        );
        slideAnim.setValue(progress);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SCREEN_WIDTH * 0.28 || gestureState.vx > 0.65) {
          Keyboard.dismiss();
          triggerHaptic();
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) {
              setIsMounted(false);
              setInlineDetailListing(null);
              setInlineSellerProfile(null);
              setShowFilterSheet(false);
              onCloseRef.current();
            }
          });
        } else {
          Animated.timing(slideAnim, {
            toValue: 1,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.timing(slideAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const renderProductCard = (item: any) => {
    const isVideo = item.media_type === 'video' || Boolean(item.video_url);
    const hasMultiple = !isVideo && Array.isArray(item.images) && item.images.length > 1;
    const isBoosted = isListingBoostActive(item);
    const isSold = String(item.status || '').toLowerCase() === 'sold';
    const thumb = getListingThumb(item);
    const priceLabel = formatTzsPrice(item);

    return (
      <TouchableOpacity
        key={String(item.id)}
        style={styles.exploreGridTile}
        onPress={() => handleOpenProduct(item)}
        activeOpacity={0.88}
      >
        <Image
          source={{ uri: thumb }}
          style={styles.exploreTileImage}
          contentFit="cover"
          cachePolicy="memory-disk"
        />

        {!isSold && isBoosted && (
          <View style={styles.exploreBoostBadge}>
            <Ionicons name="flash" size={11} color="#FFFFFF" />
          </View>
        )}

        {isVideo ? (
          <View style={styles.exploreVideoBadge}>
            <Ionicons name="play" size={12} color="#FFFFFF" style={{ marginLeft: 1 }} />
          </View>
        ) : hasMultiple ? (
          <View style={styles.exploreMultiBadge}>
            <Ionicons name="copy-outline" size={12} color="#FFFFFF" />
          </View>
        ) : null}

        {!isSold && priceLabel ? (
          <View style={styles.explorePricePill}>
            <Text style={styles.explorePriceText} numberOfLines={1}>
              {priceLabel}
            </Text>
          </View>
        ) : null}

        {isSold && (
          <View style={styles.exploreSoldOverlay}>
            <View style={styles.exploreSoldPill}>
              <Text style={styles.exploreSoldText}>SOLD</Text>
            </View>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderShopRow = (shop: SellerProfile) => {
    const sid = String(shop.id);
    const isMe = currentSeller?.id && String(currentSeller.id) === sid;
    const isFollowing = followedSellerIds.includes(sid);
    const displayName = sanitizeDisplayName(shop.full_name, 'Nia Seller');
    const subParts = [
      shop.location ? String(shop.location).split(',')[0].trim() : '',
      shop.category || '',
    ].filter(Boolean);

    return (
      <TouchableOpacity
        key={sid}
        style={styles.shopRow}
        onPress={() => handleOpenShop(shop)}
        activeOpacity={0.8}
      >
        {shop.avatar_url ? (
          <Image
            source={{ uri: shop.avatar_url }}
            style={styles.shopRowAvatar}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <DefaultUserAvatar size={46} style={{ marginRight: 12 }} />
        )}

        <View style={styles.shopRowInfo}>
          <View style={styles.shopRowNameLine}>
            <Text style={styles.shopRowName} numberOfLines={1}>
              {displayName}
            </Text>
            {Boolean(shop.is_verified) && (
              <Image
                source={require('../../assets/black-badge.png')}
                style={[
                  styles.verifiedBadge,
                  colors.logoTint ? { tintColor: colors.logoTint } : undefined,
                ]}
                contentFit="contain"
              />
            )}
          </View>
          <Text style={styles.shopRowMeta} numberOfLines={1}>
            {subParts.length > 0 ? subParts.join(' · ') : 'Nia User'}
          </Text>
        </View>

        {!isMe && onToggleFollow && (
          <TouchableOpacity
            style={[styles.shopFollowBtn, isFollowing && styles.shopFollowBtnActive]}
            onPress={(e) => {
              e.stopPropagation?.();
              triggerHaptic();
              onToggleFollow(sid, displayName);
            }}
            activeOpacity={0.82}
          >
            <Text style={[styles.shopFollowText, isFollowing && styles.shopFollowTextActive]}>
              {isFollowing ? 'Following' : 'Follow'}
            </Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  const visibleShopsInAll = shopResults.slice(0, 4);

  if (!isMounted) return null;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, { opacity: slideAnim }]}
      />
      <Animated.View
        {...edgeSwipeResponder.panHandlers}
        style={[
          styles.pageContainer,
          {
            transform: [
              {
                translateX: slideAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [SCREEN_WIDTH, 0],
                }),
              },
            ],
          },
        ]}
      >
        <StatusBar style={colors.statusBar} />
        <View
          style={[
            styles.safeArea,
            {
              paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48),
            },
          ]}
        >
        {/* 1. TOP SEARCH BAR + FILTER BUTTON */}
        <View style={[styles.topBar, !hasQuery && !showCategoryStrip && styles.topBarWithBorder]}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              Keyboard.dismiss();
              triggerHaptic();
              onClose();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="arrow-back" size={23} color={colors.textPrimary} />
          </TouchableOpacity>

          <View style={styles.inputWrap}>
            <Ionicons name="search" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={styles.textInput}
              placeholder="Search products, users, locations..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              onSubmitEditing={() => {
                if (searchQuery.trim().length >= 2) {
                  saveRecentSearchTerm(searchQuery);
                }
              }}
            />
            {isSearchingRemote && (
              <ActivityIndicator
                size="small"
                color={colors.textMuted}
                style={{ marginRight: searchQuery.length > 0 ? 6 : 0 }}
              />
            )}
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic();
                  setSearchQuery('');
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[styles.filterIconBtn, hasActiveFilters && styles.filterIconBtnActive]}
            onPress={() => {
              triggerHaptic();
              setShowFilterSheet(true);
            }}
            activeOpacity={0.8}
            accessibilityLabel="Sort and filter"
          >
            <Ionicons
              name="options-outline"
              size={20}
              color={hasActiveFilters ? colors.primaryText : colors.textPrimary}
            />
            {hasActiveFilters && <View style={styles.filterActiveDot} />}
          </TouchableOpacity>
        </View>

        {/* 2. SEGMENTED RESULT TABS WHEN SEARCHING */}
        {hasQuery && (
          <View style={styles.tabsBar}>
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'products', label: `Products (${productResults.length})` },
                { key: 'shops', label: `Users (${shopResults.length})` },
              ] as Array<{ key: ResultTab; label: string }>
            ).map((tab) => {
              const active = activeResultTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.tabBtn, active && styles.tabBtnActive]}
                  onPress={() => {
                    triggerHaptic();
                    setActiveResultTab(tab.key);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* 3. 1-TAP HORIZONTAL CATEGORY STRIP */}
        {showCategoryStrip && (
          <View
            style={[
              styles.categoryStripWrap,
              !hasQuery && styles.categoryStripWithBorder,
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.categoryStripContent}
            >
              <TouchableOpacity
                style={[
                  styles.stripCategoryPill,
                  selectedSearchCategory === 'All' && styles.stripCategoryPillActive,
                ]}
                onPress={() => {
                  triggerHaptic();
                  setSelectedSearchCategory('All');
                }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="apps-outline"
                  size={13}
                  color={
                    selectedSearchCategory === 'All'
                      ? colors.primaryText
                      : colors.textSecondary
                  }
                  style={{ marginRight: 5 }}
                />
                <Text
                  style={[
                    styles.stripCategoryPillText,
                    selectedSearchCategory === 'All' && styles.stripCategoryPillTextActive,
                  ]}
                >
                  All
                </Text>
              </TouchableOpacity>

              {CANONICAL_CATEGORIES.map((cat) => {
                const matched = findCanonicalCategory(selectedSearchCategory);
                const isSelected = matched?.id === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.stripCategoryPill,
                      isSelected && styles.stripCategoryPillActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedSearchCategory(isSelected ? 'All' : cat.id);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={cat.icon as keyof typeof Ionicons.glyphMap}
                      size={13}
                      color={isSelected ? colors.primaryText : colors.textSecondary}
                      style={{ marginRight: 5 }}
                    />
                    <Text
                      style={[
                        styles.stripCategoryPillText,
                        isSelected && styles.stripCategoryPillTextActive,
                      ]}
                    >
                      {getShortCategoryLabel(cat.label)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* 4. MAIN SCROLL BODY */}
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshingExplore}
              onRefresh={handleRefreshExplore}
              tintColor={colors.textPrimary}
              colors={[colors.textPrimary]}
            />
          }
        >
          {/* RECENT SEARCHES IN EXPLORE MODE */}
          {isExploreMode && recentSearches.length > 0 && (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Recent</Text>
                <TouchableOpacity onPress={clearAllRecentSearches} activeOpacity={0.7}>
                  <Text style={styles.sectionActionText}>Clear</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.recentChipsRow}
                keyboardShouldPersistTaps="handled"
              >
                {recentSearches.map((term) => (
                  <View key={term} style={styles.recentChip}>
                    <TouchableOpacity
                      style={styles.recentChipMain}
                      onPress={() => {
                        triggerHaptic();
                        setSearchQuery(term);
                      }}
                      activeOpacity={0.75}
                    >
                      <Ionicons
                        name="time-outline"
                        size={13}
                        color={colors.textMuted}
                        style={{ marginRight: 5 }}
                      />
                      <Text style={styles.recentChipText} numberOfLines={1}>
                        {term}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => removeRecentSearchTerm(term)}
                      hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
                    >
                      <Ionicons name="close" size={13} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* FEATURED USERS STRIP IN EXPLORE MODE */}
          {isExploreMode && featuredShops.length > 0 && (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Suggested Users</Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.shopsStripContent}
                keyboardShouldPersistTaps="handled"
              >
                {featuredShops.map((shop) => {
                  const sid = String(shop.id);
                  const displayName = sanitizeDisplayName(shop.full_name, 'User');
                  return (
                    <TouchableOpacity
                      key={sid}
                      style={styles.shopBubbleCard}
                      onPress={() => handleOpenShop(shop)}
                      activeOpacity={0.82}
                    >
                      <View style={styles.shopBubbleAvatarWrap}>
                        {shop.avatar_url ? (
                          <Image
                            source={{ uri: shop.avatar_url }}
                            style={styles.shopBubbleAvatar}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <DefaultUserAvatar size={60} />
                        )}
                        {Boolean(shop.is_verified) && (
                          <View style={styles.shopBubbleBadgeWrap}>
                            <Image
                              source={require('../../assets/black-badge.png')}
                              style={[
                                styles.shopBubbleBadge,
                                colors.logoTint ? { tintColor: colors.logoTint } : undefined,
                              ]}
                              contentFit="contain"
                            />
                          </View>
                        )}
                      </View>
                      <Text
                        style={styles.shopBubbleName}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {displayName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* ACTIVE FILTER CHIPS WHEN SORT OR VERIFIED FILTER APPLIED */}
          {!isExploreMode && hasNonCategoryFilters && (
            <View style={styles.activeSummaryRow}>
              {sortBy !== 'relevant' && (
                <TouchableOpacity
                  style={styles.summaryPill}
                  onPress={() => {
                    triggerHaptic();
                    setSortBy('relevant');
                  }}
                >
                  <Text style={styles.summaryPillText}>{SORT_LABELS[sortBy]}</Text>
                  <Ionicons name="close" size={13} color={colors.textPrimary} style={{ marginLeft: 4 }} />
                </TouchableOpacity>
              )}
              {verifiedOnly && (
                <TouchableOpacity
                  style={styles.summaryPill}
                  onPress={() => {
                    triggerHaptic();
                    setVerifiedOnly(false);
                  }}
                >
                  <Text style={styles.summaryPillText}>Verified Only</Text>
                  <Ionicons name="close" size={13} color={colors.textPrimary} style={{ marginLeft: 4 }} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={handleResetFilters}
                style={styles.summaryResetBtn}
                activeOpacity={0.7}
              >
                <Text style={styles.summaryResetText}>Reset</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* MATCHING SHOPS SECTION (WHEN SEARCHING IN 'ALL' OR 'SHOPS') */}
          {hasQuery &&
            (activeResultTab === 'all' || activeResultTab === 'shops') &&
            shopResults.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Users</Text>
                  {activeResultTab === 'all' && shopResults.length > 4 && (
                    <TouchableOpacity
                      onPress={() => {
                        triggerHaptic();
                        setActiveResultTab('shops');
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.sectionActionText}>
                        See all ({shopResults.length})
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.shopsListCard}>
                  {(activeResultTab === 'shops' ? shopResults : visibleShopsInAll).map(
                    (shop, idx) => (
                      <View
                        key={String(shop.id)}
                        style={idx > 0 ? styles.shopRowDivider : undefined}
                      >
                        {renderShopRow(shop)}
                      </View>
                    )
                  )}
                </View>
              </View>
            )}

          {/* SHOPS TAB EMPTY STATE */}
          {hasQuery && activeResultTab === 'shops' && shopResults.length === 0 && (
            <View style={styles.emptyBox}>
              <Ionicons name="person-outline" size={44} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No Users Found</Text>
              <Text style={styles.emptySub}>
                No users matched &quot;{searchQuery.trim()}&quot;.
                {verifiedOnly ? ' Try turning off Verified Only.' : ''}
              </Text>
              {hasActiveFilters && (
                <TouchableOpacity style={styles.emptyActionBtn} onPress={handleResetFilters}>
                  <Text style={styles.emptyActionBtnText}>Reset Filters</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* PRODUCTS GRID SECTION */}
          {(!hasQuery || activeResultTab === 'all' || activeResultTab === 'products') && (
            <View style={styles.sectionBlock}>
              {(isExploreMode || (hasQuery && activeResultTab === 'all' && productResults.length > 0)) && (
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>
                    {isExploreMode ? 'Suggested Products' : 'Products'}
                  </Text>
                  {!isExploreMode && productResults.length > 0 && (
                    <Text style={styles.countMetaText}>{productResults.length} items</Text>
                  )}
                </View>
              )}

              {productResults.length === 0 ? (
                (!hasQuery || activeResultTab === 'products' || shopResults.length === 0) && (
                  <View style={styles.emptyBox}>
                    <Ionicons name="search-outline" size={44} color={colors.textMuted} />
                    <Text style={styles.emptyTitle}>No Listings Found</Text>
                    <Text style={styles.emptySub}>
                      Try different keywords, another category, or reset your filters.
                    </Text>
                    {(selectedSearchCategory !== 'All' || hasActiveFilters) && (
                      <TouchableOpacity
                        style={styles.emptyActionBtn}
                        onPress={handleResetFilters}
                      >
                        <Text style={styles.emptyActionBtnText}>Reset Filters</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )
              ) : (
                <View style={styles.productsGrid}>
                  {productResults.map((item) => renderProductCard(item))}
                </View>
              )}
            </View>
          )}
        </ScrollView>

        {/* INLINE FILTERS SHEET (Never nested Modal) */}
        {showFilterSheet && (
          <View style={[StyleSheet.absoluteFill, styles.sheetOverlay]}>
            <TouchableWithoutFeedback onPress={() => setShowFilterSheet(false)}>
              <View style={styles.sheetBackdrop} />
            </TouchableWithoutFeedback>
            <View
              style={[
                styles.sheetCard,
                { paddingBottom: Math.max(insets.bottom, 20) + 8 },
              ]}
            >
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeaderRow}>
                <Text style={styles.sheetTitle}>Filters</Text>
                {hasActiveFilters && (
                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic();
                      setSelectedSearchCategory('All');
                      setSortBy('relevant');
                      setVerifiedOnly(false);
                    }}
                  >
                    <Text style={styles.sheetResetText}>Reset</Text>
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView
                style={styles.sheetScroll}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.sheetSectionLabel}>Category</Text>
                <View style={styles.filterCategoryGrid}>
                  <TouchableOpacity
                    style={[
                      styles.categoryPill,
                      selectedSearchCategory === 'All' && styles.categoryPillActive,
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedSearchCategory('All');
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="apps-outline"
                      size={14}
                      color={
                        selectedSearchCategory === 'All'
                          ? colors.primaryText
                          : colors.textSecondary
                      }
                      style={{ marginRight: 5 }}
                    />
                    <Text
                      style={[
                        styles.categoryPillText,
                        selectedSearchCategory === 'All' && styles.categoryPillTextActive,
                      ]}
                    >
                      All
                    </Text>
                  </TouchableOpacity>

                  {CANONICAL_CATEGORIES.map((cat) => {
                    const matched = findCanonicalCategory(selectedSearchCategory);
                    const isSelected = matched?.id === cat.id;
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        style={[styles.categoryPill, isSelected && styles.categoryPillActive]}
                        onPress={() => {
                          triggerHaptic();
                          setSelectedSearchCategory(cat.id);
                        }}
                        activeOpacity={0.8}
                      >
                        <Ionicons
                          name={cat.icon as keyof typeof Ionicons.glyphMap}
                          size={14}
                          color={isSelected ? colors.primaryText : colors.textSecondary}
                          style={{ marginRight: 5 }}
                        />
                        <Text
                          style={[
                            styles.categoryPillText,
                            isSelected && styles.categoryPillTextActive,
                          ]}
                        >
                          {getShortCategoryLabel(cat.label)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sheetSectionLabel, { marginTop: 16 }]}>Sort By</Text>
                {(Object.keys(SORT_LABELS) as SortOption[]).map((opt) => {
                  const selected = sortBy === opt;
                  return (
                    <TouchableOpacity
                      key={opt}
                      style={[styles.sortOptionRow, selected && styles.sortOptionRowActive]}
                      onPress={() => {
                        triggerHaptic();
                        setSortBy(opt);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.sortOptionText,
                          selected && styles.sortOptionTextActive,
                        ]}
                      >
                        {SORT_LABELS[opt]}
                      </Text>
                      <Ionicons
                        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                        size={20}
                        color={selected ? colors.textPrimary : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}

                <Text style={[styles.sheetSectionLabel, { marginTop: 14 }]}>Account Trust</Text>
                <TouchableOpacity
                  style={[styles.sortOptionRow, verifiedOnly && styles.sortOptionRowActive]}
                  onPress={() => {
                    triggerHaptic();
                    setVerifiedOnly((prev) => !prev);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.verifiedToggleLeft}>
                    <Image
                      source={require('../../assets/black-badge.png')}
                      style={[
                        styles.verifiedBadge,
                        { marginLeft: 0, marginRight: 8 },
                        colors.logoTint ? { tintColor: colors.logoTint } : undefined,
                      ]}
                      contentFit="contain"
                    />
                    <Text
                      style={[
                        styles.sortOptionText,
                        verifiedOnly && styles.sortOptionTextActive,
                      ]}
                    >
                      Verified Users Only
                    </Text>
                  </View>
                  <Ionicons
                    name={verifiedOnly ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={verifiedOnly ? colors.textPrimary : colors.textMuted}
                  />
                </TouchableOpacity>
              </ScrollView>

              <TouchableOpacity
                style={styles.sheetApplyBtn}
                onPress={() => {
                  triggerHaptic();
                  setShowFilterSheet(false);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.sheetApplyBtnText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* INLINE PRODUCT DETAILS PAGE */}
        {inlineDetailListing && (
          <ListingDetailModal
            inline={true}
            visible={!!inlineDetailListing}
            listing={inlineDetailListing}
            onClose={() => setInlineDetailListing(null)}
            currentSeller={currentSeller || null}
            isListingBoostActive={isListingBoostActive}
            savedListingIds={savedListingIds}
            onToggleSave={onToggleSave}
            followedSellerIds={followedSellerIds}
            onToggleFollow={onToggleFollow}
            onEditPress={(listing) => {
              setInlineDetailListing(null);
              onEditPress?.(listing);
            }}
            onSellerPress={(targetSeller) => {
              setInlineDetailListing(null);
              if (
                targetSeller?.id &&
                currentSeller?.id &&
                String(targetSeller.id) === String(currentSeller.id)
              ) {
                onClose();
                onSellerPress?.(targetSeller);
              } else if (targetSeller) {
                setInlineSellerProfile(targetSeller);
              }
            }}
            onPublishStory={onPublishStory}
            myListings={myListings}
            allListings={mergedListings}
          />
        )}

        {/* INLINE SELLER SHOP PROFILE */}
        {inlineSellerProfile && (
          <PublicProfileModal
            inline={true}
            visible={!!inlineSellerProfile}
            onClose={() => setInlineSellerProfile(null)}
            seller={inlineSellerProfile}
            currentSeller={currentSeller || null}
            sellerListings={mergedListings.filter(
              (l) => String(l.seller_id || l.sellers?.id) === String(inlineSellerProfile.id)
            )}
            allListings={mergedListings}
            allSellers={mergedSellers}
            isFollowing={followedSellerIds.includes(String(inlineSellerProfile.id))}
            followedSellerIds={followedSellerIds}
            onToggleFollow={(sid, sname) => onToggleFollow?.(sid, sname)}
            onOpenListingDetail={(item) => {
              setInlineSellerProfile(null);
              handleOpenProduct(item);
            }}
            onSelectSeller={(nextSeller) => {
              setInlineSellerProfile(nextSeller);
            }}
            onSellerBlocked={() => {
              setInlineSellerProfile(null);
            }}
          />
        )}

        {visible && <VoiceCallModalPortal zIndex={500} />}
        </View>
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 260,
      elevation: 260,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.32)',
    },
    pageContainer: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.bg,
    },
    safeArea: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingBottom: 10,
      gap: 10,
    },
    topBarWithBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inputWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 22,
      paddingHorizontal: 13,
      height: 42,
    },
    textInput: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      paddingVertical: 0,
    },
    filterIconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    filterIconBtnActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    filterActiveDot: {
      position: 'absolute',
      top: 7,
      right: 7,
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: '#EF4444',
    },
    categoryStripWrap: {
      backgroundColor: colors.bg,
      paddingTop: 2,
      paddingBottom: 10,
    },
    categoryStripWithBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    categoryStripContent: {
      paddingHorizontal: SECTION_HORIZONTAL_PADDING,
      gap: 8,
    },
    stripCategoryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stripCategoryPillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    stripCategoryPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    stripCategoryPillTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    filterCategoryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    categoryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    categoryPillActive: {
      backgroundColor: colors.primaryBg,
      borderColor: colors.primaryBg,
    },
    categoryPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    categoryPillTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    tabsBar: {
      flexDirection: 'row',
      paddingHorizontal: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      backgroundColor: colors.bg,
    },
    tabBtn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 11,
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
    },
    tabBtnActive: {
      borderBottomColor: colors.textPrimary,
    },
    tabText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    tabTextActive: {
      color: colors.textPrimary,
      fontWeight: '800',
    },
    scrollContent: {
      paddingTop: 14,
    },
    sectionBlock: {
      marginBottom: 18,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: SECTION_HORIZONTAL_PADDING,
      marginBottom: 10,
    },
    sectionTitle: {
      fontSize: 15.5,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.2,
    },
    sectionActionText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    countMetaText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    recentChipsRow: {
      paddingHorizontal: SECTION_HORIZONTAL_PADDING,
      gap: 8,
    },
    recentChip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingLeft: 11,
      paddingRight: 9,
      paddingVertical: 6,
      gap: 6,
      maxWidth: 180,
    },
    recentChipMain: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
    },
    recentChipText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    shopsStripContent: {
      paddingHorizontal: SECTION_HORIZONTAL_PADDING,
      gap: 14,
    },
    shopBubbleCard: {
      width: 76,
      alignItems: 'center',
    },
    shopBubbleAvatarWrap: {
      position: 'relative',
      width: 66,
      height: 66,
      borderRadius: 33,
      padding: 2,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
    },
    shopBubbleAvatar: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.surface,
    },
    shopBubbleBadgeWrap: {
      position: 'absolute',
      right: -1,
      bottom: -1,
      width: 19,
      height: 19,
      borderRadius: 9.5,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shopBubbleBadge: {
      width: 14,
      height: 14,
    },
    shopBubbleName: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    activeSummaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      paddingHorizontal: SECTION_HORIZONTAL_PADDING,
      marginBottom: 14,
      gap: 8,
    },
    summaryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    summaryPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    summaryResetBtn: {
      paddingHorizontal: 6,
      paddingVertical: 4,
    },
    summaryResetText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.danger,
    },
    shopsListCard: {
      marginHorizontal: SECTION_HORIZONTAL_PADDING,
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      overflow: 'hidden',
    },
    shopRowDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    shopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    shopRowAvatar: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.surface,
      marginRight: 12,
    },
    shopRowInfo: {
      flex: 1,
      marginRight: 10,
    },
    shopRowNameLine: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    shopRowName: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    verifiedBadge: {
      width: 15,
      height: 15,
      marginLeft: 5,
    },
    shopRowMeta: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    shopFollowBtn: {
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 999,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shopFollowBtnActive: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    shopFollowText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    shopFollowTextActive: {
      color: colors.textPrimary,
    },
    productsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: 0,
      columnGap: EXPLORE_GRID_GAP,
      rowGap: EXPLORE_GRID_GAP,
    },
    exploreGridTile: {
      width: EXPLORE_TILE_WIDTH,
      aspectRatio: 0.8,
      backgroundColor: colors.surface,
      position: 'relative',
      overflow: 'hidden',
      borderRadius: 0,
    },
    exploreTileImage: {
      width: '100%',
      height: '100%',
    },
    exploreBoostBadge: {
      position: 'absolute',
      top: 6,
      left: 6,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: 'rgba(0, 0, 0, 0.58)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    exploreVideoBadge: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: 'rgba(0, 0, 0, 0.62)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    exploreMultiBadge: {
      position: 'absolute',
      top: 6,
      right: 6,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      borderRadius: 4,
      padding: 3,
    },
    explorePricePill: {
      position: 'absolute',
      bottom: 6,
      left: 6,
      maxWidth: '90%',
      backgroundColor: 'rgba(0, 0, 0, 0.58)',
      paddingHorizontal: 6,
      paddingVertical: 2.5,
      borderRadius: 5,
    },
    explorePriceText: {
      color: '#FFFFFF',
      fontSize: 10.5,
      fontWeight: '700',
      letterSpacing: -0.1,
    },
    exploreSoldOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.36)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    exploreSoldPill: {
      backgroundColor: 'rgba(15, 23, 42, 0.9)',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 5,
    },
    exploreSoldText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.8,
    },
    emptyBox: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 56,
      paddingHorizontal: 24,
    },
    emptyTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 12,
      marginBottom: 6,
    },
    emptySub: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
    },
    emptyActionBtn: {
      marginTop: 16,
      paddingVertical: 10,
      paddingHorizontal: 20,
      backgroundColor: colors.primaryBg,
      borderRadius: 999,
    },
    emptyActionBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primaryText,
    },
    sheetOverlay: {
      zIndex: 9000,
      elevation: 9000,
      justifyContent: 'flex-end',
    },
    sheetBackdrop: {
      flex: 1,
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.65)' : 'rgba(0, 0, 0, 0.4)',
    },
    sheetCard: {
      maxHeight: '85%',
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopWidth: isDark ? 1 : 0,
      borderColor: colors.border,
    },
    sheetScroll: {
      flexGrow: 0,
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: 14,
    },
    sheetHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    sheetTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sheetResetText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.danger,
    },
    sheetSectionLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 8,
    },
    sortOptionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      marginBottom: 8,
    },
    sortOptionRowActive: {
      borderColor: colors.textPrimary,
      backgroundColor: colors.cardBg,
    },
    sortOptionText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    sortOptionTextActive: {
      color: colors.textPrimary,
      fontWeight: '700',
    },
    verifiedToggleLeft: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    sheetApplyBtn: {
      marginTop: 12,
      height: 46,
      borderRadius: 14,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetApplyBtnText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
  });
