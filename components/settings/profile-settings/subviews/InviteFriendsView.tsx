import React, { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../../lib/core/themeContext';

const INVITE_URL = 'https://nia.co.tz';
const INVITE_MESSAGE =
  'Join me on NIA — discover local shops, live deals, and trusted sellers nearby: https://nia.co.tz';

export const InviteFriendsView: React.FC = () => {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const handleWhatsApp = async () => {
    triggerHaptic();
    const waUrl = `https://wa.me/?text=${encodeURIComponent(INVITE_MESSAGE)}`;
    try {
      await Linking.openURL(waUrl);
    } catch {
      void Share.share({ message: INVITE_MESSAGE }).catch(() => {});
    }
  };

  const handleCopyLink = async () => {
    triggerHaptic();
    try {
      await Clipboard.setStringAsync(INVITE_URL);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleMessages = async () => {
    triggerHaptic();
    const smsUrl =
      Platform.OS === 'ios'
        ? `sms:&body=${encodeURIComponent(INVITE_MESSAGE)}`
        : `sms:?body=${encodeURIComponent(INVITE_MESSAGE)}`;
    try {
      await Linking.openURL(smsUrl);
    } catch {
      void Share.share({ message: INVITE_MESSAGE }).catch(() => {});
    }
  };

  const handleShareVia = async () => {
    triggerHaptic();
    try {
      await Share.share({ message: INVITE_MESSAGE });
    } catch {}
  };

  const actions: Array<{
    key: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    rightLabel?: string;
    onPress: () => void;
  }> = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: 'logo-whatsapp',
      onPress: () => void handleWhatsApp(),
    },
    {
      key: 'copy',
      label: 'Copy invite link',
      icon: copied ? 'checkmark' : 'link',
      rightLabel: copied ? 'Copied' : undefined,
      onPress: () => void handleCopyLink(),
    },
    {
      key: 'messages',
      label: 'Messages',
      icon: 'chatbubble-ellipses',
      onPress: () => void handleMessages(),
    },
    {
      key: 'share',
      label: 'Share via...',
      icon: 'share-social',
      onPress: () => void handleShareVia(),
    },
  ];

  return (
    <View style={styles.container}>
      {actions.map((item) => (
        <TouchableOpacity
          key={item.key}
          style={[
            styles.card,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
            },
          ]}
          onPress={item.onPress}
          activeOpacity={0.75}
        >
          <View style={styles.row}>
            <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
              <Ionicons name={item.icon} size={20} color={colors.textPrimary} />
            </View>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{item.label}</Text>
            {item.rightLabel ? (
              <Text style={[styles.copiedLabel, { color: colors.textSecondary }]}>
                {item.rightLabel}
              </Text>
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            )}
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 36,
    paddingTop: 4,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  copiedLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
});
