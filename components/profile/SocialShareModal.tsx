import React, { useState, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Dimensions,
  Platform,
  Linking,
  Share,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export interface SocialShareModalProps {
  visible: boolean;
  onClose: () => void;
  seller: {
    id?: string;
    full_name?: string;
    avatar_url?: string;
    is_verified?: boolean;
    [key: string]: any;
  } | null;
}

export const SocialShareModal: React.FC<SocialShareModalProps> = ({
  visible,
  onClose,
  seller,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [copied, setCopied] = useState(false);

  if (!visible || !seller) return null;

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const shareUrl = `https://nia.co.tz/store/${seller.id?.slice(0, 8) || 'seller'}`;
  const shareText = `Check out ${seller.full_name || 'this seller'}'s profile on Nia: ${shareUrl}`;

  const handleCopyLink = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Clipboard.setStringAsync(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.warn('Failed to copy link', e);
    }
  };

  const handleWhatsAppShare = async () => {
    triggerHaptic();
    const appUrl = `whatsapp://send?text=${encodeURIComponent(shareText)}`;
    const webUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
    try {
      const canOpen = await Linking.canOpenURL(appUrl);
      if (canOpen) {
        await Linking.openURL(appUrl);
      } else {
        await Linking.openURL(webUrl);
      }
    } catch {
      Linking.openURL(webUrl);
    }
    onClose();
  };

  const handleInstagramShare = async () => {
    triggerHaptic();
    // Copy link first so user can paste it in bio / stories / DM
    try {
      await Clipboard.setStringAsync(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}

    const instaUrl = 'instagram://app';
    try {
      const canOpen = await Linking.canOpenURL(instaUrl);
      if (canOpen) {
        await Linking.openURL(instaUrl);
      } else {
        await Linking.openURL('https://instagram.com');
      }
    } catch {
      Linking.openURL('https://instagram.com');
    }
    onClose();
  };

  const handleTwitterShare = async () => {
    triggerHaptic();
    const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
    try {
      await Linking.openURL(tweetUrl);
    } catch (e) {
      console.warn('Cannot open Twitter', e);
    }
    onClose();
  };

  const handleFacebookShare = async () => {
    triggerHaptic();
    const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
    try {
      await Linking.openURL(fbUrl);
    } catch (e) {
      console.warn('Cannot open Facebook', e);
    }
    onClose();
  };

  const handleNativeMore = async () => {
    triggerHaptic();
    try {
      await Share.share({
        title: `${seller.full_name || 'Nia'} Store`,
        message: shareText,
        url: shareUrl,
      });
    } catch (e) {
      console.warn('Native share error', e);
    }
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.sheetContainer,
                { paddingBottom: Math.max(insets.bottom, 24) },
              ]}
            >
              {/* Drag Pill */}
              <View style={styles.dragPillContainer}>
                <View style={styles.dragPill} />
              </View>

              {/* Title & Close button */}
              <View style={styles.headerRow}>
                <Text style={styles.headerTitle}>Share profile</Text>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => {
                    triggerHaptic();
                    onClose();
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {/* Profile Card Preview */}
              <View style={styles.profilePreviewCard}>
                <Image
                  source={{
                    uri:
                      seller.avatar_url ||
                      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
                  }}
                  style={styles.profileAvatar}
                  contentFit="cover"
                  transition={200}
                />
                <View style={styles.profileInfoCol}>
                  <View style={styles.nameRow}>
                    <Text style={styles.profileName} numberOfLines={1}>
                      {seller.full_name || 'Seller'}
                    </Text>
                    {seller.is_verified && (
                      <Image
                        source={require('../../assets/black-badge.png')}
                        style={styles.verifiedBadge}
                        contentFit="contain"
                        tintColor={colors.logoTint}
                      />
                    )}
                  </View>
                  <Text style={styles.profileUrl} numberOfLines={1}>
                    {shareUrl.replace('https://', '')}
                  </Text>
                </View>
              </View>

              {/* Social Channels Row */}
              <View style={styles.socialChannelsGrid}>
                {/* WhatsApp */}
                <TouchableOpacity
                  style={styles.channelItem}
                  onPress={handleWhatsAppShare}
                  activeOpacity={0.75}
                >
                  <View style={[styles.channelIconBox, { backgroundColor: '#25D366' }]}>
                    <Ionicons name="logo-whatsapp" size={26} color="#FFFFFF" />
                  </View>
                  <Text style={styles.channelLabel}>WhatsApp</Text>
                </TouchableOpacity>

                {/* Instagram */}
                <TouchableOpacity
                  style={styles.channelItem}
                  onPress={handleInstagramShare}
                  activeOpacity={0.75}
                >
                  <View style={[styles.channelIconBox, { backgroundColor: '#E1306C' }]}>
                    <Ionicons name="logo-instagram" size={26} color="#FFFFFF" />
                  </View>
                  <Text style={styles.channelLabel}>Instagram</Text>
                </TouchableOpacity>

                {/* X / Twitter */}
                <TouchableOpacity
                  style={styles.channelItem}
                  onPress={handleTwitterShare}
                  activeOpacity={0.75}
                >
                  <View style={[styles.channelIconBox, { backgroundColor: '#000000' }]}>
                    <Ionicons name="logo-twitter" size={24} color="#FFFFFF" />
                  </View>
                  <Text style={styles.channelLabel}>X</Text>
                </TouchableOpacity>

                {/* Facebook */}
                <TouchableOpacity
                  style={styles.channelItem}
                  onPress={handleFacebookShare}
                  activeOpacity={0.75}
                >
                  <View style={[styles.channelIconBox, { backgroundColor: '#1877F2' }]}>
                    <Ionicons name="logo-facebook" size={26} color="#FFFFFF" />
                  </View>
                  <Text style={styles.channelLabel}>Facebook</Text>
                </TouchableOpacity>
              </View>

              {/* Quick Link Actions */}
              <View style={styles.actionsRow}>
                {/* Copy Link Button */}
                <TouchableOpacity
                  style={[styles.actionBtn, copied && styles.actionBtnCopied]}
                  onPress={handleCopyLink}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={copied ? 'checkmark-circle' : 'link-outline'}
                    size={18}
                    color={copied ? colors.success : colors.textPrimary}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      copied && styles.actionBtnTextCopied,
                    ]}
                  >
                    {copied ? 'Link Copied!' : 'Copy Link'}
                  </Text>
                </TouchableOpacity>

                {/* More Options */}
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={handleNativeMore}
                  activeOpacity={0.8}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={colors.textPrimary} />
                  <Text style={styles.actionBtnText}>More</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.1,
        shadowRadius: 16,
      },
      android: {
        elevation: 12,
      },
    }),
  },
  dragPillContainer: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  dragPill: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.border,
  },
  profileInfoCol: {
    flex: 1,
    marginLeft: 12,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginRight: 4,
  },
  verifiedBadge: {
    width: 14,
    height: 14,
  },
  profileUrl: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '500',
  },
  socialChannelsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 10,
    marginBottom: 16,
  },
  channelItem: {
    alignItems: 'center',
  },
  channelIconBox: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  channelLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  actionBtnCopied: {
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.success,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  actionBtnTextCopied: {
    color: colors.success,
  },
});
