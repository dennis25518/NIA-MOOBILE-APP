import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

export const HelpView: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={styles.container}>
      {/* 1. FREQUENT QUESTIONS */}
      <Text style={styles.sectionLabel}>Frequent Questions</Text>

      {/* Q1 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="help-circle-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>How does Nia work?</Text>
            <Text style={styles.itemDesc}>
              Nia is a direct classifieds marketplace connecting local buyers and sellers. Merchants post their inventory, and buyers discover products nearby. Both parties connect directly via Call or WhatsApp, meet in public, inspect the item, and conclude payment in person.
            </Text>
          </View>
        </View>
      </View>

      {/* Q2 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="card-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Does Nia handle payments or delivery?</Text>
            <Text style={styles.itemDesc}>
              No. Nia does not hold money in escrow or collect delivery fees. Transactions and exchanges occur directly between the buyer and seller. Never send or accept advance deposits before physically inspecting goods.
            </Text>
          </View>
        </View>
      </View>

      {/* Q3 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="flash-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>How do Coins and Boosts work?</Text>
            <Text style={styles.itemDesc}>
              Nia Coins are used to activate Listing Boosts. A boosted item receives priority placement at the top of category feeds and search results for 24 hours or 3 days, increasing buyer calls and leads up to 4x.
            </Text>
          </View>
        </View>
      </View>

      {/* Q4 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="checkmark-circle-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>How do I get the Verified Merchant badge?</Text>
            <Text style={styles.itemDesc}>
              The black verified badge is granted to verified sellers with a confirmed business phone, physical commercial hub in Tanzania, and positive listing history. Check your current status under Tools → Verification.
            </Text>
          </View>
        </View>
      </View>

      {/* Q5 */}
      <View style={[styles.card, { marginBottom: 16 }]}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="flag-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>How do I report fraud or suspicious ads?</Text>
            <Text style={styles.itemDesc}>
              Tap the report flag on any product page, or contact our Trust & Safety support team below with the seller's phone number and listing link. Our moderation team reviews flagged items immediately.
            </Text>
          </View>
        </View>
      </View>

      {/* 2. CONTACT SUPPORT */}
      <Text style={styles.sectionLabel}>Contact Support</Text>

      {/* Location Card */}
      <View style={styles.card}>
        <View style={styles.rowCenter}>
          <View style={styles.iconCircle}>
            <Ionicons name="location-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Location</Text>
            <Text style={styles.itemDesc}>Dar es Salaam, Tanzania</Text>
          </View>
        </View>
      </View>

      {/* Office Hours Card */}
      <View style={styles.card}>
        <View style={styles.rowCenter}>
          <View style={styles.iconCircle}>
            <Ionicons name="time-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Office Hours</Text>
            <Text style={styles.itemDesc}>
              Monday – Saturday, 8:00 AM – 8:00 PM (EAT)
            </Text>
          </View>
        </View>
      </View>

      {/* Chat on WhatsApp Button */}
      <TouchableOpacity
        style={styles.chatButton}
        onPress={() => {
          triggerHaptic();
          Linking.openURL(
            'https://wa.me/255625997791?text=Hello%20Nia%20Support,%20I%20need%20assistance%20with...'
          );
        }}
        activeOpacity={0.8}
      >
        <Ionicons name="logo-whatsapp" size={18} color="#22C55E" style={{ marginRight: 8 }} />
        <Text style={styles.chatButtonText}>Chat on WhatsApp</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      paddingBottom: 36,
    },
    sectionLabel: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 8,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    card: {
      backgroundColor: colors.cardBg,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 12,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    rowCenter: {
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
      marginTop: 1,
    },
    itemTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 4,
    },
    itemDesc: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 18.5,
    },
    chatButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryBg,
      borderRadius: 14,
      paddingVertical: 13,
      paddingHorizontal: 16,
      marginTop: 2,
    },
    chatButtonText: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
