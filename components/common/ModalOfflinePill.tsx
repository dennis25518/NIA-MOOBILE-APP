import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkOnline } from '../../lib/core/networkManager';

interface ModalOfflinePillProps {
  label?: string;
}

/**
 * Compact dark offline/reconnecting pill for full-screen modals (Live & Voice Calls)
 * that sit above the root NetworkStatusBanner.
 */
export const ModalOfflinePill: React.FC<ModalOfflinePillProps> = ({
  label = 'Poor or no connection · Reconnecting...',
}) => {
  const isOnline = useNetworkOnline();
  if (isOnline) return null;

  return (
    <View style={styles.pill} pointerEvents="none">
      <Ionicons name="cloud-offline-outline" size={14} color="#FCA5A5" />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    backgroundColor: 'rgba(127, 29, 29, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 8,
  },
  text: {
    color: '#FEE2E2',
    fontSize: 12,
    fontWeight: '700',
  },
});
