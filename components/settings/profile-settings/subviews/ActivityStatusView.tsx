import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../../lib/core/themeContext';

interface ActivityStatusViewProps {
  showOnlineStatus: boolean;
  onSelect: (show: boolean) => void;
}

export const ActivityStatusView: React.FC<ActivityStatusViewProps> = ({
  showOnlineStatus,
  onSelect,
}) => {
  const { colors } = useTheme();
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={styles.container}>
      {/* On */}
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.cardBg,
            borderColor: showOnlineStatus ? colors.outlineStroke : colors.border,
          },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelect(true);
        }}
        activeOpacity={0.75}
      >
        <View style={styles.row}>
          <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
            <Ionicons name="radio-button-on" size={19} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Everybody</Text>
          </View>
          {showOnlineStatus ? (
            <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
          ) : (
            <View style={[styles.radioUnselected, { borderColor: colors.border }]} />
          )}
        </View>
      </TouchableOpacity>

      {/* Off */}
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.cardBg,
            borderColor: !showOnlineStatus ? colors.outlineStroke : colors.border,
          },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelect(false);
        }}
        activeOpacity={0.75}
      >
        <View style={styles.row}>
          <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
            <Ionicons name="radio-button-off" size={19} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Nobody</Text>
          </View>
          {!showOnlineStatus ? (
            <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
          ) : (
            <View style={[styles.radioUnselected, { borderColor: colors.border }]} />
          )}
        </View>
      </TouchableOpacity>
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
    borderWidth: 1.5,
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
    fontSize: 15,
    fontWeight: '700',
  },
  radioUnselected: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
});
