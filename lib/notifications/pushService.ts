import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from '../core/supabase';

const PUSH_TOKEN_STORAGE_KEY = '@nia_expo_push_token_v1';
const FALLBACK_EAS_PROJECT_ID = 'fd47690c-c299-42a3-969a-da07811e975d';

export type PushNotificationType =
  | 'order'
  | 'follower'
  | 'review'
  | 'wallet'
  | 'boost'
  | 'verification'
  | 'system';

export interface NotificationTapPayload {
  type?: PushNotificationType | string;
  route?: 'notifications' | 'wallet' | 'profile' | 'listing' | string;
  listingId?: string;
  sellerId?: string;
  orderId?: string;
  reference?: string;
  actorName?: string;
  actorAvatar?: string | null;
  actorPhone?: string | null;
  listingImage?: string | null;
  listingTitle?: string | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  priceTzs?: number | null;
  rating?: number | null;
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

export const setupAndroidNotificationChannels = async (): Promise<void> => {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'Orders & Buyer Leads',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#0F172A',
      sound: 'default',
    });

    await Notifications.setNotificationChannelAsync('wallet', {
      name: 'Wallet & Nia Coins',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#059669',
      sound: 'default',
    });

    await Notifications.setNotificationChannelAsync('social', {
      name: 'Followers & Reviews',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    });

    await Notifications.setNotificationChannelAsync('default', {
      name: 'General Updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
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

    await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY).catch(() => {});
  } catch {}
};

export const sendPushNotification = async (params: {
  recipientSellerId: string;
  actorSellerId?: string | null;
  allowSelf?: boolean;
  type: PushNotificationType;
  title: string;
  body: string;
  channelId?: 'orders' | 'wallet' | 'social' | 'default';
  data?: NotificationTapPayload;
  saveInApp?: boolean;
}): Promise<void> => {
  const recipient = String(params.recipientSellerId || '').trim();
  const actor = params.actorSellerId ? String(params.actorSellerId).trim() : null;
  if (!recipient || !params.title || !params.body) return;
  if (!params.allowSelf && actor && actor === recipient) return;

  try {
    await supabase.functions.invoke('send-push-notification', {
      body: {
        recipient_seller_id: recipient,
        actor_seller_id: actor,
        allow_self: Boolean(params.allowSelf),
        type: params.type,
        title: params.title,
        body: params.body,
        channel_id: params.channelId || 'default',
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
