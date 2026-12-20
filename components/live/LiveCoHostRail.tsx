import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import {
  LiveGuestRecord,
  MAX_LIVE_COHOSTS,
} from '../../lib/live/liveStreamService';
import { getNativeLiveKitVideoView } from '../../lib/live/liveVideoEngine';
import { sanitizeDisplayName } from '../../lib/core/textNormalize';
import { DefaultUserAvatar } from '../common/DefaultUserAvatar';

interface LiveCoHostRailProps {
  isHost: boolean;
  activeGuests: LiveGuestRecord[];
  pendingRequestCount?: number;
  myGuestStatus?: LiveGuestRecord['status'] | null;
  remoteVideoTracks?: Record<string, any>;
  localVideoTrack?: any | null;
  currentUserId?: string;
  showTopAction?: boolean;
  stackBottomUp?: boolean;
  onPressTopAction: () => void;
  onPressGuestTile?: (guest: LiveGuestRecord) => void;
}

export const LiveCoHostRail: React.FC<LiveCoHostRailProps> = ({
  isHost,
  activeGuests,
  pendingRequestCount = 0,
  myGuestStatus = null,
  remoteVideoTracks = {},
  localVideoTrack = null,
  currentUserId,
  showTopAction = true,
  stackBottomUp = true,
  onPressTopAction,
  onPressGuestTile,
}) => {
  const NativeVideoView = useMemo(() => getNativeLiveKitVideoView(), []);
  const visibleGuests = activeGuests.slice(0, MAX_LIVE_COHOSTS);
  const showTopTile =
    showTopAction &&
    (isHost ||
      (myGuestStatus !== 'active' &&
        (visibleGuests.length < MAX_LIVE_COHOSTS || Boolean(myGuestStatus))));

  if (!showTopTile && visibleGuests.length === 0) {
    return null;
  }

  return (
    <View
      style={[
        styles.rail,
        { flexDirection: stackBottomUp ? 'column-reverse' : 'column' },
      ]}
      pointerEvents="box-none"
    >
      {showTopTile && (
        <TouchableOpacity
          style={[
            styles.topActionTile,
            myGuestStatus === 'invited' && styles.topActionTileInvited,
          ]}
          onPress={onPressTopAction}
          activeOpacity={0.82}
        >
          {isHost ? (
            <>
              <Ionicons name="people" size={20} color="#FFFFFF" />
              <Text style={styles.topActionLabel}>Co-Host</Text>
              {pendingRequestCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{pendingRequestCount}</Text>
                </View>
              )}
            </>
          ) : myGuestStatus === 'invited' ? (
            <>
              <Ionicons name="videocam" size={18} color="#FFFFFF" />
              <Text style={styles.topActionLabel}>Invited</Text>
            </>
          ) : myGuestStatus === 'requested' ? (
            <>
              <Ionicons name="time-outline" size={18} color="#FFFFFF" />
              <Text style={styles.topActionLabel}>Requested</Text>
            </>
          ) : (
            <>
              <Ionicons name="add" size={22} color="#FFFFFF" />
              <Text style={styles.topActionLabel}>Request</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {visibleGuests.map((guest) => {
        const isMe =
          Boolean(currentUserId) &&
          String(currentUserId) === String(guest.guest_seller_id);
        const track = isMe
          ? localVideoTrack
          : remoteVideoTracks[String(guest.guest_seller_id)];
        const showLiveCam = Boolean(
          NativeVideoView && track && guest.camera_enabled
        );

        return (
          <TouchableOpacity
            key={guest.guest_seller_id}
            style={[styles.guestTile, isMe && styles.guestTileMe]}
            onPress={() => onPressGuestTile?.(guest)}
            activeOpacity={0.82}
          >
            {showLiveCam && NativeVideoView ? (
              <NativeVideoView
                style={styles.guestVideo}
                videoTrack={track}
                mirror={isMe}
                objectFit="cover"
                zOrder={1}
              />
            ) : guest.guest_avatar ? (
              <Image
                source={{ uri: guest.guest_avatar }}
                style={styles.guestAvatar}
                contentFit="cover"
              />
            ) : (
              <DefaultUserAvatar size={36} />
            )}

            <View style={styles.guestFooter}>
              <Text style={styles.guestName} numberOfLines={1}>
                {sanitizeDisplayName(guest.guest_name, 'Guest').split(' ')[0]}
              </Text>
              {!guest.mic_enabled && (
                <Ionicons name="mic-off" size={10} color="#F87171" />
              )}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  rail: {
    alignItems: 'center',
    gap: 6,
  },
  topActionTile: {
    width: 66,
    height: 54,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    position: 'relative',
  },
  topActionTileInvited: {
    backgroundColor: '#059669',
    borderColor: '#34D399',
  },
  topActionLabel: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 2,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#0F172A',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  guestTile: {
    width: 66,
    height: 66,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestTileMe: {
    borderColor: '#38BDF8',
    borderWidth: 1.5,
  },
  guestVideo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  guestAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginBottom: 10,
  },
  guestFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.62)',
    paddingHorizontal: 4,
    paddingVertical: 2.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  guestName: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    flexShrink: 1,
  },
});
