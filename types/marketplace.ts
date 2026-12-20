/**
 * NIA MOBILE — Marketplace Types & Domain Models
 * Unified peer-to-peer collective marketplace data structures.
 */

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

export interface SellerProfile {
  id: string;
  full_name?: string;
  business_name?: string;
  phone?: string;
  whatsapp?: string;
  avatar_url?: string;
  cover_url?: string;
  bio?: string;
  category?: string | null;
  location?: string;
  date_of_birth?: string | null;
  gender?: string | null;
  followers_count?: number;
  following_count?: number;
  onboarding_completed?: boolean;
  verified?: boolean;
  is_verified?: boolean;
  rating?: number;
  total_reviews?: number;
  coins_balance?: number;
  last_seen_at?: string | null;
  show_online_status?: boolean;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface ListingSpecification {
  condition?: string;
  brand?: string;
  model?: string;
  storage?: string;
  ram?: string;
  color?: string;
  batteryHealth?: string;
  screenSize?: string;
  transmission?: string;
  fuelType?: string;
  mileage?: string;
  year?: string;
  size?: string;
  gender?: string;
  [key: string]: any;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  previewUrl: string;
  artwork: string;
  durationMillis?: number;
  collectionName?: string;
  genre?: string;
  startTimeSec?: number;
  clipDurationSec?: number;
}

export interface Listing {
  id: string;
  seller_id: string;
  title: string;
  price: number | string;
  original_price?: number | string | null;
  description: string;
  category: string;
  subcategory?: string;
  images: string[];
  location?: string;
  condition?: string;
  specifications?: ListingSpecification;
  is_boosted?: boolean;
  boost_tier?: 'standard' | 'featured' | 'turbo' | null;
  boost_expires_at?: string | null;
  views_count?: number;
  inquiries_count?: number;
  status?: 'active' | 'sold' | 'draft' | 'archived';
  music_track?: MusicTrack | null;
  created_at?: string;
  updated_at?: string;
  seller?: SellerProfile;
  [key: string]: any;
}

export interface CoinPackage {
  id: string;
  name: string;
  coins: number;
  bonus: number;
  priceTzs: string;
  priceNum: number;
  tag: string | null;
  highlight: boolean;
  utilityDesc: string;
}

export type WalletCurrency = 'TZS' | 'KES' | 'UGX' | 'RWF' | 'BIF' | 'NGN' | 'USD';

export interface CurrencyConfig {
  code: WalletCurrency;
  name: string;
  country: string;
  flag: string;
  symbol: string;
}

export interface PaymentNetwork {
  id: string;
  logo: any;
}

export interface RecentCoinActivity {
  id: string;
  type: 'topup' | 'boost' | 'verification';
  title: string;
  coins: string;
  date: string;
  isPositive: boolean;
}

export interface ReportReason {
  id: string;
  label: string;
  icon: string;
}

export interface SupabaseLocationItem {
  id: string;
  name: string;
  ward?: string | null;
  district?: string | null;
  region?: string | null;
  is_popular_hub?: boolean | null;
}

export const DURATION_OPTIONS = ['7 days', '14 days', '30 days', '60 days', '90 days'] as const;
export type DurationOption = (typeof DURATION_OPTIONS)[number];

export const CATEGORIES = [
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

export const REPORT_REASONS: ReportReason[] = [
  { id: 'scam', label: 'Fraud, Scam or Suspicious Seller', icon: 'alert-circle-outline' },
  { id: 'price', label: 'Misleading Price or Fake Discount', icon: 'pricetag-outline' },
  { id: 'counterfeit', label: 'Counterfeit or Fake Replica', icon: 'shield-outline' },
  { id: 'prohibited', label: 'Prohibited, Illegal or Stolen Item', icon: 'ban-outline' },
  { id: 'wrong_info', label: 'Wrong Photos, Category or Condition', icon: 'images-outline' },
  { id: 'duplicate', label: 'Duplicate or Spam Listing', icon: 'copy-outline' },
  { id: 'other', label: 'Other Issue', icon: 'chatbox-ellipses-outline' },
];

export const RATING_TAG_OPTIONS = [
  '⚡ Fast Response',
  '📦 Accurate Item',
  '🤝 Polite & Helpful',
  '🚚 Smooth Delivery',
  '💰 Fair Price',
  '🛡️ Trusted Seller',
];

export const RATING_LABELS: Record<number, string> = {
  5: 'Excellent! Highly recommended',
  4: 'Good! Satisfied with the service',
  3: 'Average / Fair experience',
  2: 'Disappointing / Below expectations',
  1: 'Poor / Terrible experience',
};

export const COIN_EXCHANGE_CONFIG = {
  TZS_PER_COIN: 10,
  MIN_RECHARGE_COINS: 500,
  MIN_RECHARGE_TZS: 5000,
  BOOST_24H_COINS: 200,
  BOOST_3D_COINS: 500,
  BOOST_7D_COINS: 1000,
  VERIFICATION_COINS: 1500,
  RATE_PER_COIN: {
    TZS: 10,
    KES: 0.5,
    UGX: 14,
    RWF: 5.2,
    BIF: 11,
    NGN: 6,
    USD: 0.004,
  } as Record<WalletCurrency, number>,
};

export const COIN_PACKAGES: CoinPackage[] = [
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

export const SUPPORTED_WALLET_CURRENCIES: CurrencyConfig[] = [
  { code: 'TZS', name: 'Tanzanian Shilling', country: 'Tanzania', flag: '🇹🇿', symbol: 'TSh' },
  { code: 'KES', name: 'Kenyan Shilling', country: 'Kenya', flag: '🇰🇪', symbol: 'KSh' },
  { code: 'UGX', name: 'Ugandan Shilling', country: 'Uganda', flag: '🇺🇬', symbol: 'USh' },
  { code: 'RWF', name: 'Rwandan Franc', country: 'Rwanda', flag: '🇷🇼', symbol: 'FRw' },
  { code: 'BIF', name: 'Burundian Franc', country: 'Burundi', flag: '🇧🇮', symbol: 'FBu' },
  { code: 'NGN', name: 'Nigerian Naira', country: 'Nigeria', flag: '🇳🇬', symbol: '₦' },
  { code: 'USD', name: 'US Dollar', country: 'United States', flag: '🇺🇸', symbol: '$' },
];
