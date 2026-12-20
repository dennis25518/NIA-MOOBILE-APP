import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../../lib/core/themeContext';

interface AboutViewProps {
  appVersion: string;
  onSelectSection: (section: 'help' | 'terms' | 'privacy') => void;
}

export const AboutView: React.FC<AboutViewProps> = ({
  appVersion,
  onSelectSection,
}) => {
  const { colors } = useTheme();
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const rows: Array<{
    key: 'help' | 'terms' | 'privacy';
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }> = [
    { key: 'help', label: 'Help & Support', icon: 'help-circle' },
    { key: 'terms', label: 'Terms', icon: 'document-text' },
    { key: 'privacy', label: 'Privacy Policy', icon: 'shield-checkmark' },
  ];

  return (
    <View style={styles.container}>
      {rows.map((item) => (
        <TouchableOpacity
          key={item.key}
          style={[
            styles.card,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
            },
          ]}
          onPress={() => {
            triggerHaptic();
            onSelectSection(item.key);
          }}
          activeOpacity={0.75}
        >
          <View style={styles.row}>
            <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
              <Ionicons name={item.icon} size={21} color={colors.textPrimary} />
            </View>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{item.label}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </View>
        </TouchableOpacity>
      ))}

      <Text style={[styles.versionFooter, { color: colors.textMuted }]}>
        NIA v{appVersion}
      </Text>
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
  versionFooter: {
    marginTop: 12,
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
  },
});
