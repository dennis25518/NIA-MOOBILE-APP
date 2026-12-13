import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

interface LanguageViewProps {
  selectedLanguage: 'en' | 'sw';
  onSelectLanguage: (lang: 'en' | 'sw') => void;
}

export const LanguageView: React.FC<LanguageViewProps> = ({ selectedLanguage, onSelectLanguage }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={styles.container}>
      {/* English */}
      <TouchableOpacity
        style={[
          styles.card,
          { borderColor: selectedLanguage === 'en' ? colors.outlineStroke : colors.border },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelectLanguage('en');
        }}
        activeOpacity={0.7}
      >
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Text style={{ fontSize: 18 }}>🇬🇧</Text>
          </View>
          <Text style={styles.title}>English</Text>
          {selectedLanguage === 'en' ? (
            <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
          ) : (
            <View style={styles.radioUnselected} />
          )}
        </View>
      </TouchableOpacity>

      {/* Kiswahili */}
      <TouchableOpacity
        style={[
          styles.card,
          { borderColor: selectedLanguage === 'sw' ? colors.outlineStroke : colors.border },
        ]}
        onPress={() => {
          triggerHaptic();
          onSelectLanguage('sw');
        }}
        activeOpacity={0.7}
      >
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Text style={{ fontSize: 18 }}>🇹🇿</Text>
          </View>
          <Text style={styles.title}>Kiswahili</Text>
          {selectedLanguage === 'sw' ? (
            <Ionicons name="checkmark-circle" size={22} color={colors.textPrimary} />
          ) : (
            <View style={styles.radioUnselected} />
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      paddingBottom: 36,
      paddingTop: 4,
    },
    card: {
      backgroundColor: colors.cardBg,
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
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    title: {
      flex: 1,
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    radioUnselected: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
  });
