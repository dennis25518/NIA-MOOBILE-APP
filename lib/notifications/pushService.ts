import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from '../core/supabase';
import { sanitizeDisplayName } from '../core/textNormalize';

const PUSH_TOKEN_STORAGE_KEY = '@nia_expo_push_token_v1';
const FALLBACK_EAS_PROJECT_ID = 'fd47690c-c299-42a3-969a-da07811e975d';

export type PushNotificationType =
  | 'order'
  | 'follower'
  | 'review'
  | 'wallet'
  | 'boost'
  | 'verification'
  | 'call'
  | 'live'
  | 'new_post'
  | 'system';

export interface NotificationTapPayload {
  type?: PushNotificationType | string;
  route?: 'notifications' | 'wallet' | 'profile' | 'listing' | 'order' | 'live' | string;
  listingId?: string;
  sellerId?: string;
  recipientSellerId?: string;
  orderId?: string;
  orderStatus?: 'pending' | 'confirmed' | 'completed' | 'declined' | string;
  callId?: string;
  liveStreamId?: string;
  reference?: string;
  actorName?: string;
  actorAvatar?: string | null;
  actorPhone?: string | null;
  listingImage?: string | null;
  listingTitle?: string | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  priceTzs?: number | null;
  coinsAmount?: number | null;
  rating?: number | null;
  reviewId?: string;
  reviewComment?: string | null;
}

export interface InAppNotificationRow {
  id: string;
  recipient_id: string;
  actor_id?: string | null;
  type: PushNotificationType | string;
  title: string;
  body: string;
  data?: NotificationTapPayload | Record<string, any>;
  is_read: boolean;
  created_at: string;
}

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
} catch {}

const ANDROID_CHANNEL_MAP: Record<
  'orders' | 'wallet' | 'social' | 'calls' | 'default',
  string
> = {
  calls: 'calls_v2',
  orders: 'orders_v2',
  wallet: 'wallet_v2',
  social: 'social_v2',
  default: 'default_v2',
};

export const setupAndroidNotificationChannels = async (): Promise<void> => {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_MAP.orders, {
      name: 'Orders & Buyer Leads',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#0F172A',
      sound: 'nia_notif.wav',
    });

    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_MAP.wallet, {
      name: 'Wallet & Nia Coins',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#059669',
      sound: 'nia_notif.wav',
    });

    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_MAP.social, {
      name: 'Followers & Reviews',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'nia_notif.wav',
    });

    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_MAP.calls, {
      name: 'In-App Voice Calls',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 600, 400, 600, 400, 600],
      lightColor: '#059669',
      sound: 'incoming_ring.wav',
    });

    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_MAP.default, {
      name: 'General Updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'nia_notif.wav',
    });
  } catch {}
};

export const registerDevicePushToken = async (sellerId: string): Promise<string | null> => {
  if (!sellerId || !Device.isDevice) return null;

  try {
    await setupAndroidNotificationChannels();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ||
      Constants.easConfig?.projectId ||
      FALLBACK_EAS_PROJECT_ID;

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    const pushToken = tokenResponse?.data?.trim();
    if (!pushToken) return null;

    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, pushToken).catch(() => {});

    const deviceName = Device.modelName || Device.deviceName || null;
    const { error: rpcErr } = await supabase.rpc('register_push_token', {
      p_seller_id: String(sellerId),
      p_token: pushToken,
      p_platform: Platform.OS,
      p_device_name: deviceName,
    });

    if (rpcErr) {
      // Fallback if SQL migration RPC wasn't deployed yet
      try {
        await supabase.from('user_push_tokens').upsert(
          {
            seller_id: String(sellerId),
            expo_push_token: pushToken,
            platform: Platform.OS,
            device_name: deviceName,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'seller_id,expo_push_token' }
        );
      } catch {}
    }

    return pushToken;
  } catch (err) {
    // Graceful no-op in Expo Go or simulators missing FCM/APNs setup
    console.warn('[pushService] registration skipped:', (err as any)?.message || err);
    return null;
  }
};

export const unregisterDevicePushToken = async (sellerId?: string | null): Promise<void> => {
  try {
    const pushToken = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY);
    if (!pushToken) return;

    const { error: rpcErr } = await supabase.rpc('unregister_push_token', {
      p_seller_id: sellerId ? String(sellerId) : null,
      p_token: pushToken,
    });

    if (rpcErr && sellerId) {
      try {
        await supabase
          .from('user_push_tokens')
          .delete()
          .eq('seller_id', String(sellerId))
          .eq('expo_push_token', pushToken);
      } catch {}
    }

    if (!sellerId) {
      await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY).catch(() => {});
    }
  } catch {}
};

export const registerDevicePushTokensForAccounts = async (
  sellerIds: string[]
): Promise<void> => {
  const uniqueIds = Array.from(
    new Set((sellerIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0 || !Device.isDevice) return;

  try {
    await setupAndroidNotificationChannels();
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    if (existingStatus !== 'granted') return;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ||
      Constants.easConfig?.projectId ||
      FALLBACK_EAS_PROJECT_ID;

    let pushToken = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY).catch(() => null);
    if (!pushToken) {
      const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
      pushToken = tokenResponse?.data?.trim() || null;
      if (pushToken) {
        await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, pushToken).catch(() => {});
      }
    }
    if (!pushToken) return;

    const deviceName = Device.modelName || Device.deviceName || null;
    await Promise.all(
      uniqueIds.map(async (sid) => {
        try {
          const { error: rpcErr } = await supabase.rpc('register_push_token', {
            p_seller_id: sid,
            p_token: pushToken,
            p_platform: Platform.OS,
            p_device_name: deviceName,
          });
          if (rpcErr) {
            await supabase.from('user_push_tokens').upsert(
              {
                seller_id: sid,
                expo_push_token: pushToken,
                platform: Platform.OS,
                device_name: deviceName,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'seller_id,expo_push_token' }
            );
          }
        } catch {}
      })
    );
  } catch {}
};

export const sendPushNotification = async (params: {
  recipientSellerId: string;
  actorSellerId?: string | null;
  allowSelf?: boolean;
  type: PushNotificationType;
  title: string;
  body: string;
  channelId?: 'orders' | 'wallet' | 'social' | 'calls' | 'default';
  sound?: string;
  data?: NotificationTapPayload;
  saveInApp?: boolean;
}): Promise<void> => {
  const recipient = String(params.recipientSellerId || '').trim();
  const actor = params.actorSellerId ? String(params.actorSellerId).trim() : null;
  if (!recipient || !params.title || !params.body) return;
  if (!params.allowSelf && actor && actor === recipient) return;

  const logicalChannel = params.channelId || 'default';
  const resolvedChannelId = ANDROID_CHANNEL_MAP[logicalChannel] || 'default_v2';
  const resolvedSound =
    params.sound ||
    (params.type === 'call' && params.saveInApp === false
      ? 'incoming_ring.wav'
      : 'nia_notif.wav');

  try {
    await supabase.functions.invoke('send-push-notification', {
      body: {
        recipient_seller_id: recipient,
        actor_seller_id: actor,
        allow_self: Boolean(params.allowSelf),
        type: params.type,
        title: params.title,
        body: params.body,
        channel_id: resolvedChannelId,
        sound: resolvedSound,
        data: params.data || {},
        save_in_app: params.saveInApp !== false,
      },
    });
  } catch {}
};

export const fetchInAppNotifications = async (
  sellerId: string,
  limit = 40
): Promise<InAppNotificationRow[]> => {
  if (!sellerId) return [];
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('recipient_id', String(sellerId))
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return data as InAppNotificationRow[];
  } catch {
    return [];
  }
};

export const markInAppNotificationsRead = async (sellerId: string): Promise<void> => {
  if (!sellerId) return;
  try {
    await supabase.rpc('mark_notifications_read', {
      p_recipient_id: String(sellerId),
    });
  } catch {}
};

/**
 * Ephemeral one-time push alert to followers when a seller posts a new listing
 * (saveInApp: false — never saved to public.notifications or the Notifications tab).
 */
export const notifyFollowersNewPost = async (params: {
  seller: any;
  listingId: string;
  listingTitle: string;
  listingImage?: string | null;
  priceTzs?: number | null;
}): Promise<void> => {
  const { seller, listingId, listingTitle, listingImage = null, priceTzs = null } = params;
  const sellerId = String(seller?.id || '').trim();
  if (!sellerId || !listingId) return;

  try {
    const sellerName = sanitizeDisplayName(seller?.full_name, 'Nia Seller');
    const { data: followers, error } = await supabase
      .from('seller_follows')
      .select('follower_id')
      .eq('following_id', sellerId)
      .limit(200);

    if (error || !Array.isArray(followers) || followers.length === 0) return;

    const cleanTitle = String(listingTitle || 'New listing').trim();
    const formattedPrice =
      typeof priceTzs === 'number' && Number.isFinite(priceTzs) && priceTzs > 0
        ? `${Math.round(priceTzs).toLocaleString('en-US')} TZS`
        : null;
    const bodyText = formattedPrice
      ? `${cleanTitle} · ${formattedPrice}`
      : `${cleanTitle} · Tap to view`;

    const followerIds = Array.from(
      new Set(
        followers
          .map((row: any) => String(row?.follower_id || '').trim())
          .filter((fid) => fid && fid !== sellerId)
      )
    );

    for (let i = 0; i < followerIds.length; i += 10) {
      const batch = followerIds.slice(i, i + 10);
      await Promise.all(
        batch.map((recipientSellerId) =>
          sendPushNotification({
            recipientSellerId,
            actorSellerId: sellerId,
            type: 'new_post',
            channelId: 'social',
            sound: 'nia_notif.wav',
            saveInApp: false,
            title: `${sellerName} posted a new item`,
            body: bodyText,
            data: {
              type: 'new_post',
              route: 'listing',
              listingId: String(listingId),
              sellerId,
              actorName: sellerName,
              actorAvatar: seller?.avatar_url || null,
              listingTitle: cleanTitle,
              listingImage,
              priceTzs: typeof priceTzs === 'number' ? priceTzs : null,
            },
          })
        )
      );
    }
  } catch {}
};
