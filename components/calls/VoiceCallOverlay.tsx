import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { VoiceCallRecord } from '../../lib/calls/voiceCallService';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';
import { ModalOfflinePill } from '../common/ModalOfflinePill';

export type CallConnectionState =
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'ended';

interface VoiceCallOverlayProps {
  call: VoiceCallRecord | null;
  direction: 'outgoing' | 'incoming' | null;
  connectionState: CallConnectionState;
  engineMode: 'livekit' | 'preview';
  isMuted: boolean;
  isSpeakerOn: boolean;
  durationSeconds: number;
  showNoAnswerFallback: boolean;
  zIndex?: number;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onFallbackToPhone: () => void;
}

const formatDuration = (totalSeconds: number): string => {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

/**
 * Screens 2 & 3 — Full-screen Soft Charcoal Voice Call experience for both
 * outgoing/active calls (Buyer & Seller) and incoming calls (Seller side with
 * prominent "Calling about" product card).
 */
export const VoiceCallOverlay: React.FC<VoiceCallOverlayProps> = ({
  call,
  direction,
  connectionState,
  engineMode,
  isMuted,
  isSpeakerOn,
  durationSeconds,
  showNoAnswerFallback,
  zIndex = 999,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleSpeaker,
  onFallbackToPhone,
}) => {
  const insets = useSafeAreaInsets();
  const pulseAnim = useRef(new Animated.Value(0)).current;

  const isRingingOrConnecting =
    connectionState === 'ringing' || connectionState === 'connecting';

  useEffect(() => {
    if (!call || !isRingingOrConnecting) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [call, isRingingOrConnecting, pulseAnim]);

  if (!call || !direction) return null;

  const isIncomingRinging =
    direction === 'incoming' && connectionState === 'ringing';

  const peerName =
    direction === 'outgoing'
      ? sanitizeDisplayName(call.callee_name, 'Nia Seller')
      : sanitizeDisplayName(call.caller_name, 'NIA Buyer');
  const peerAvatar =
    direction === 'outgoing' ? call.callee_avatar : call.caller_avatar;
  const peerVerified =
    direction === 'outgoing' ? Boolean(call.callee_verified) : false;
  const peerPhone =
    direction === 'outgoing' ? call.callee_phone : call.caller_phone;

  const productTitle = call.listing_title || null;
  const productPrice =
    call.listing_price_tzs && call.listing_price_tzs > 0
      ? `${call.listing_price_tzs.toLocaleString()} TZS`
      : null;
  const productImage = call.listing_image || null;

  const statusText = (() => {
    if (connectionState === 'connected') return formatDuration(durationSeconds);
    if (connectionState === 'connecting') return 'Connecting...';
    if (connectionState === 'ended') return 'Call ended';
    return direction === 'outgoing' ? 'Ringing...' : 'Incoming call...';
  })();

  const rippleScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.55],
  });
  const rippleOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [0.42, 0.14, 0],
  });

  return (
    <View
      style={[
        styles.container,
        {
          zIndex,
          elevation: zIndex,
          paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 36 : 48),
          paddingBottom: Math.max(insets.bottom, 28) + 12,
        },
      ]}
    >
      <StatusBar style="light" />

      {/* Top Section: Header + Product Context */}
      <View style={styles.topSection}>
        <View style={styles.headerBadgeRow}>
          <Ionicons
            name="mic"
            size={13}
            color="#10B981"
            style={{ marginRight: 6 }}
          />
          <Text style={styles.headerLabel}>
            {isIncomingRinging ? 'Incoming NIA Call' : 'NIA Voice · Free Call'}
          </Text>
        </View>

        {Boolean(productTitle) && (
          isIncomingRinging ? (
            <View style={styles.incomingProductCard}>
              {Boolean(productImage) && (
                <Image
                  source={{ uri: productImage! }}
                  style={styles.incomingProductThumb}
                  contentFit="cover"
                />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.incomingProductEyebrow}>Calling about</Text>
                <Text style={styles.incomingProductTitle} numberOfLines={1}>
                  {productTitle}
                  {productPrice ? ` · ${productPrice}` : ''}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.outgoingProductPill}>
              {Boolean(productImage) && (
                <Image
                  source={{ uri: productImage! }}
                  style={styles.outgoingProductThumb}
                  contentFit="cover"
                />
              )}
              <Text style={styles.outgoingProductText} numberOfLines={1}>
                {productTitle}
                {productPrice ? ` · ${productPrice}` : ''}
              </Text>
            </View>
          )
        )}
      </View>

      {/* Center Section: Peer Avatar + Pulse + Status */}
      <View style={styles.centerSection}>
        <View style={styles.avatarWrap}>
          {isRingingOrConnecting && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.pulseRing,
                {
                  transform: [{ scale: rippleScale }],
                  opacity: rippleOpacity,
                },
              ]}
            />
          )}

          {peerAvatar ? (
            <Image
              source={{ uri: peerAvatar }}
              style={styles.avatar}
              contentFit="cover"
            />
          ) : (
            <DefaultUserAvatar
              size={112}
              color="#F2F4F7"
              backgroundColor="#222630"
              style={styles.avatarFallbackBorder}
            />
          )}
        </View>

        <View style={styles.peerNameRow}>
          <Text style={styles.peerName} numberOfLines={1}>
            {peerName}
          </Text>
          {peerVerified && (
            <Image
              source={require('../../assets/black-badge.png')}
              style={styles.verifiedBadge}
              contentFit="contain"
              tintColor="#F2F4F7"
            />
          )}
        </View>

        <Text
          style={[
            styles.statusText,
            connectionState === 'connected' && styles.statusTextConnected,
          ]}
        >
          {statusText}
        </Text>

        <ModalOfflinePill label="No internet connection · Reconnecting call..." />

        {connectionState === 'connected' && engineMode === 'preview' && (
          <View style={styles.previewNoticePill}>
            <Text style={styles.previewNoticeText}>
              Expo Go Preview · Live audio activates in APK build
            </Text>
          </View>
        )}

        {direction === 'outgoing' &&
          connectionState === 'ringing' &&
          showNoAnswerFallback &&
          Boolean(peerPhone) && (
            <TouchableOpacity
              style={styles.fallbackPill}
              onPress={onFallbackToPhone}
              activeOpacity={0.82}
            >
              <Ionicons
                name="call-outline"
                size={15}
                color="#F2F4F7"
                style={{ marginRight: 7 }}
              />
              <Text style={styles.fallbackText}>
                No answer? Call using phone →
              </Text>
            </TouchableOpacity>
          )}
      </View>

      {/* Bottom Controls */}
      <View style={styles.bottomSection}>
        {isIncomingRinging ? (
          <View style={styles.incomingActionsRow}>
            <View style={styles.controlItem}>
              <TouchableOpacity
                style={[styles.circleActionBtn, styles.declineBtn]}
                onPress={onDecline}
                activeOpacity={0.85}
              >
                <Ionicons name="close" size={30} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Decline</Text>
            </View>

            <View style={styles.controlItem}>
              <TouchableOpacity
                style={[styles.circleActionBtn, styles.acceptBtn]}
                onPress={onAccept}
                activeOpacity={0.85}
              >
                <Ionicons name="call" size={28} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Accept</Text>
            </View>
          </View>
        ) : (
          <View style={styles.activeControlsRow}>
            <View style={styles.controlItem}>
              <TouchableOpacity
                style={[
                  styles.secondaryControlBtn,
                  isMuted && styles.secondaryControlBtnActive,
                ]}
                onPress={onToggleMute}
                activeOpacity={0.82}
              >
                <Ionicons
                  name={isMuted ? 'mic-off' : 'mic'}
                  size={24}
                  color={isMuted ? '#0F1115' : '#F2F4F7'}
                />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>
                {isMuted ? 'Muted' : 'Mute'}
              </Text>
            </View>

            <View style={styles.controlItem}>
              <TouchableOpacity
                style={[styles.circleActionBtn, styles.declineBtn]}
                onPress={onEnd}
                activeOpacity={0.85}
              >
                <Ionicons
                  name="call"
                  size={28}
                  color="#FFFFFF"
                  style={{ transform: [{ rotate: '135deg' }] }}
                />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>End</Text>
            </View>

            <View style={styles.controlItem}>
              <TouchableOpacity
                style={[
                  styles.secondaryControlBtn,
                  isSpeakerOn && styles.secondaryControlBtnActive,
                ]}
                onPress={onToggleSpeaker}
                activeOpacity={0.82}
              >
                <Ionicons
                  name={isSpeakerOn ? 'volume-high' : 'volume-medium-outline'}
                  size={24}
                  color={isSpeakerOn ? '#0F1115' : '#F2F4F7'}
                />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Speaker</Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#0F1115',
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  topSection: {
    alignItems: 'center',
  },
  headerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#1C2028',
    borderWidth: 1,
    borderColor: '#2B303B',
  },
  headerLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F2F4F7',
    letterSpacing: 0.2,
  },
  outgoingProductPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16191F',
    borderWidth: 1,
    borderColor: '#2B303B',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 14,
    maxWidth: '92%',
  },
  outgoingProductThumb: {
    width: 24,
    height: 24,
    borderRadius: 6,
    marginRight: 8,
    backgroundColor: '#222630',
  },
  outgoingProductText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#A6AEBC',
    flexShrink: 1,
  },
  incomingProductCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#181C24',
    borderWidth: 1,
    borderColor: '#2B303B',
    borderRadius: 16,
    padding: 12,
    marginTop: 16,
    width: '100%',
  },
  incomingProductThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    marginRight: 12,
    backgroundColor: '#222630',
  },
  incomingProductEyebrow: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#10B981',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  incomingProductTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F2F4F7',
    marginTop: 2,
  },
  centerSection: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrap: {
    width: 130,
    height: 130,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: '#10B981',
  },
  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 2,
    borderColor: '#2B303B',
    backgroundColor: '#222630',
  },
  avatarFallbackBorder: {
    borderWidth: 2,
    borderColor: '#2B303B',
  },
  peerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    maxWidth: '90%',
  },
  peerName: {
    fontSize: 23,
    fontWeight: '800',
    color: '#F2F4F7',
    flexShrink: 1,
  },
  verifiedBadge: {
    width: 17,
    height: 17,
    marginLeft: 6,
  },
  statusText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#A6AEBC',
    marginTop: 8,
  },
  statusTextConnected: {
    color: '#10B981',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  previewNoticePill: {
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#1C2028',
    borderWidth: 1,
    borderColor: '#2B303B',
  },
  previewNoticeText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#A6AEBC',
  },
  fallbackPill: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: '#222630',
    borderWidth: 1,
    borderColor: '#363D4B',
  },
  fallbackText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#F2F4F7',
  },
  bottomSection: {
    paddingBottom: 8,
  },
  incomingActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  activeControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  controlItem: {
    alignItems: 'center',
  },
  circleActionBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: {
    backgroundColor: '#EF4444',
  },
  acceptBtn: {
    backgroundColor: '#10B981',
  },
  secondaryControlBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#222630',
    borderWidth: 1,
    borderColor: '#2B303B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryControlBtnActive: {
    backgroundColor: '#F2F4F7',
    borderColor: '#F2F4F7',
  },
  controlLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#A6AEBC',
    marginTop: 8,
  },
});
