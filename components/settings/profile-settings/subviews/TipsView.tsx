import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

export const TipsView: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  return (
    <View style={styles.container}>
      {/* 1. GOLDEN RULES */}
      <Text style={styles.sectionLabel}>Golden Rules</Text>

      {/* Rule 1 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>1</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Always Meet in Public</Text>
            <Text style={styles.itemDesc}>
              Meet in busy, well-lit public locations such as shopping malls, cafes, or transit hubs during daylight hours. Never meet in secluded or private areas.
            </Text>
          </View>
        </View>
      </View>

      {/* Rule 2 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>2</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Check & Verify Goods in Person</Text>
            <Text style={styles.itemDesc}>
              Physically examine the item before completing any deal. Test electronic devices thoroughly, verify condition, check genuine accessories, and confirm all details match the listing.
            </Text>
          </View>
        </View>
      </View>

      {/* Rule 3 */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>3</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>No Advance Payments</Text>
            <Text style={styles.itemDesc}>
              Never send advance deposits, commitment fees, shipping costs, or reservation payments before you have physically inspected and verified the goods in your hands.
            </Text>
          </View>
        </View>
      </View>

      {/* Rule 4 */}
      <View style={[styles.card, { marginBottom: 16 }]}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>4</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Verify Payments in Your Account</Text>
            <Text style={styles.itemDesc}>
              Never rely on SMS alerts or screenshot receipts presented by the buyer. Open your official banking or mobile money app to confirm funds have actually cleared before releasing items.
            </Text>
          </View>
        </View>
      </View>

      {/* 2. HOW TO SELL */}
      <Text style={styles.sectionLabel}>How to Sell</Text>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="camera-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Clear Daylight Photos & Details</Text>
            <Text style={styles.itemDesc}>
              Take clear, well-lit photos from multiple angles. Accurately specify brand, model, storage, and genuine condition so buyers know exactly what to expect.
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="pricetag-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Realistic & Transparent Pricing</Text>
            <Text style={styles.itemDesc}>
              Set competitive market prices in Tanzanian Shillings (TZS) without hidden fees to attract serious buyers quickly.
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Respond Promptly</Text>
            <Text style={styles.itemDesc}>
              Answer calls and WhatsApp inquiries as quickly as possible. Responsive sellers establish trust and close sales faster.
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, { marginBottom: 16 }]}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-checkmark-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Safe Handover & No Overpayments</Text>
            <Text style={styles.itemDesc}>
              Hand over the product only once full payment is verified. Never accept deals where the buyer claims to have sent excess funds and requests a refund.
            </Text>
          </View>
        </View>
      </View>

      {/* 3. HOW TO BUY */}
      <Text style={styles.sectionLabel}>How to Buy</Text>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="search-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Browse & Compare</Text>
            <Text style={styles.itemDesc}>
              Search listings in your commercial area, compare seller ratings, and review product descriptions carefully before reaching out.
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="call-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Contact Seller Directly</Text>
            <Text style={styles.itemDesc}>
              Use the in-app Call or WhatsApp button to confirm item availability and clarify any specific questions about the item.
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="eye-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Inspect in Person</Text>
            <Text style={styles.itemDesc}>
              Meet in a safe public place to thoroughly test the device, inspect accessories, and check for any physical flaws before concluding.
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, { marginBottom: 16 }]}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="card-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Pay Only When Satisfied</Text>
            <Text style={styles.itemDesc}>
              Complete payment only when you are 100% satisfied with the item in your hands. Never send funds or deposits prior to inspection.
            </Text>
          </View>
        </View>
      </View>

      {/* 4. SAFETY & REPORTING */}
      <Text style={styles.sectionLabel}>Safety & Reporting</Text>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="flag-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>In-App Product Reporting</Text>
            <Text style={styles.itemDesc}>
              Every product details page includes seller ratings, reviews, and a direct Report option. If you see a fraudulent listing, clone product, or suspicious seller, tap the report flag directly on that product.
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, { marginBottom: 14 }]}>
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-outline" size={17} color={colors.textPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Zero Tolerance for Fraud</Text>
            <Text style={styles.itemDesc}>
              Our trust & safety team reviews every reported listing immediately and permanently bans offending accounts to maintain a scam-free marketplace.
            </Text>
          </View>
        </View>
      </View>

      {/* Direct Contact Button */}
      <TouchableOpacity
        style={styles.supportButton}
        onPress={() => {
          triggerHaptic();
          Linking.openURL(
            'https://wa.me/255625997791?text=Hello%20Nia%20Trust%20and%20Safety,%20I%20would%20like%20to%20report%20an%20issue'
          );
        }}
        activeOpacity={0.7}
      >
        <Ionicons name="logo-whatsapp" size={18} color="#059669" style={{ marginRight: 8 }} />
        <Text style={styles.supportButtonText}>Contact Trust & Safety Team</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      paddingBottom: 32,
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
    numberCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.iconBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
      marginTop: 1,
    },
    numberText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.textPrimary,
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
    supportButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    supportButtonText: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
  });
