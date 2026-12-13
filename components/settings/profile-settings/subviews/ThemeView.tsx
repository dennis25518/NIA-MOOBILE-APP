import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { ThemeMode, useTheme } from '../../../../lib/core/themeContext';

interface ThemeViewProps {
  selectedTheme: ThemeMode;
  onSelectTheme: (theme: ThemeMode) => void;
}

export const ThemeView: React.FC<ThemeViewProps> = ({ selectedTheme, onSelectTheme }) => {
  const { colors } = useTheme();
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={styles.container}>
      {/* Light Mode (Default) */}
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.cardBg,
            borderColor: selectedTheme === 'light' ? colors.outlineStroke : colors.border,
          },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelectTheme('light');
        }}
        activeOpacity={0.75}
      >
        <View style={styles.row}>
          <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
            <Ionicons name="sunny" size={19} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Light Mode</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Crisp white canvas with black accents
            </Text>
          </View>
          {selectedTheme === 'light' ? (
            <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
          ) : (
            <View style={[styles.radioUnselected, { borderColor: colors.border }]} />
          )}
        </View>
      </TouchableOpacity>

      {/* Dark Mode */}
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.cardBg,
            borderColor: selectedTheme === 'dark' ? colors.outlineStroke : colors.border,
          },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelectTheme('dark');
        }}
        activeOpacity={0.75}
      >
        <View style={styles.row}>
          <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
            <Ionicons name="moon" size={19} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Dark Mode</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              OLED black canvas with white accents for night use
            </Text>
          </View>
          {selectedTheme === 'dark' ? (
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
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  radioUnselected: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
});
