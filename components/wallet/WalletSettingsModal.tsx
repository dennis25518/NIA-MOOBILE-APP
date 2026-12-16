import React, { useMemo } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  SUPPORTED_WALLET_CURRENCIES,
  WalletCurrency,
} from '../../types/marketplace';
import { ThemeColors, useTheme } from '../../lib/core/themeContext';
import { SlidePageOverlay } from '../common/SlidePageOverlay';

interface WalletSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  walletCurrency: WalletCurrency;
  onSelectCurrency: (currency: WalletCurrency) => void;
}

export const WalletSettingsModal: React.FC<WalletSettingsModalProps> = ({
  visible,
  onClose,
  walletCurrency,
  onSelectCurrency,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const triggerHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  return (
    <SlidePageOverlay visible={visible} onClose={onClose} zIndex={295}>
      <View style={styles.container}>
        <StatusBar style={colors.statusBar} />

        {/* Minimal Header Bar */}
        <View
          style={[
            styles.header,
            { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 52 : 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              triggerHaptic();
              onClose();
            }}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={23} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Currency</Text>
          <View style={styles.headerSideSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 16 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {SUPPORTED_WALLET_CURRENCIES.map((item, idx) => {
            const isSelected = walletCurrency === item.code;
            return (
              <TouchableOpacity
                key={item.code}
                style={[
                  styles.currencyRow,
                  idx < SUPPORTED_WALLET_CURRENCIES.length - 1 &&
                    styles.currencyRowDivider,
                ]}
                onPress={() => {
                  triggerHaptic();
                  onSelectCurrency(item.code);
                  onClose();
                }}
                activeOpacity={0.7}
              >
                <View style={styles.flagBox}>
                  <Text style={styles.flagEmoji}>{item.flag}</Text>
                </View>

                <View style={styles.currencyMeta}>
                  <Text style={styles.currencyName}>{item.name}</Text>
                  <Text style={styles.currencySub}>
                    {item.country} · {item.code} ({item.symbol})
                  </Text>
                </View>

                {isSelected && (
                  <View style={styles.selectedCheckCircle}>
                    <Ionicons
                      name="checkmark"
                      size={14}
                      color={colors.primaryText}
                    />
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </SlidePageOverlay>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 12,
      backgroundColor: colors.bg,
    },
    backBtn: {
      width: 40,
      height: 36,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    headerSideSpacer: {
      width: 40,
    },
    scrollContent: {
      paddingHorizontal: 18,
      paddingTop: 6,
    },
    currencyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 14,
    },
    currencyRowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    flagBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    flagEmoji: {
      fontSize: 20,
    },
    currencyMeta: {
      flex: 1,
      marginRight: 10,
    },
    currencyName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 2,
    },
    currencySub: {
      fontSize: 12.5,
      color: colors.textMuted,
    },
    selectedCheckCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.primaryBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
