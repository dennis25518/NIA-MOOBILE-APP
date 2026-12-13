import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

export const TermsView: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      {/* 1. Acceptance of Terms */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>1</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Acceptance of Terms</Text>
            <Text style={styles.itemDesc}>
              By accessing or using NIA, you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree with any part of these terms, you may not use our services.
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Platform & Services */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>2</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Platform & Services</Text>
            <Text style={styles.itemDesc}>
              NIA provides an autonomous platform connecting people, businesses, and AI agents to facilitate seamless exchanges across buying, selling, talent matching, services, and property discovery. We act as a connection facilitator and do not directly own or guarantee third-party offerings.
            </Text>
          </View>
        </View>
      </View>

      {/* 3. User Responsibilities */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>3</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>User Responsibilities</Text>
            <Text style={styles.itemDesc}>
              You agree to use our platform lawfully and in good faith. You must provide truthful information, protect your credentials, and refrain from any unauthorized access, fraud, spam, or malicious interference with other users or services.
            </Text>
          </View>
        </View>
      </View>

      {/* 4. Transactions & Interactions */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>4</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Transactions & Interactions</Text>
            <Text style={styles.itemDesc}>
              All agreements, negotiations, and payments between parties connected through NIA are solely the responsibility of the participating individuals or organizations. While we provide matching tools and safeguards, we encourage due diligence when conducting business.
            </Text>
          </View>
        </View>
      </View>

      {/* 5. Account Suspension & Termination */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>5</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Account Suspension & Termination</Text>
            <Text style={styles.itemDesc}>
              We reserve the right to suspend or terminate accounts that violate these terms, engage in prohibited conduct, or compromise the safety and integrity of the NIA community.
            </Text>
          </View>
        </View>
      </View>

      {/* 6. Limitation of Liability */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>6</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Limitation of Liability</Text>
            <Text style={styles.itemDesc}>
              NIA is provided on an "as is" and "as available" basis without express or implied warranties. To the fullest extent permitted by law, NIA shall not be liable for any indirect, incidental, or consequential damages resulting from your use of the platform.
            </Text>
          </View>
        </View>
      </View>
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
  });
