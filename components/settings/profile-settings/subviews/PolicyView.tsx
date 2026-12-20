import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

export const PolicyView: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      {/* 1. Overview */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>1</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Overview</Text>
            <Text style={styles.itemDesc}>
              NIA connects people, businesses, and AI agents to facilitate seamless exchange. We value your trust and are committed to safeguarding your personal data and maintaining clear, transparent privacy practices.
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Information We Collect */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>2</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Information We Collect</Text>
            <Text style={styles.itemDesc}>
              We only collect information necessary to deliver our services. This includes your phone number, profile details, listings and media you upload, camera and microphone access when using calls or live video, and optional contacts sync if you choose to enable it.
            </Text>
          </View>
        </View>
      </View>

      {/* 3. How We Use Your Data */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>3</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>How We Use Your Data</Text>
            <Text style={styles.itemDesc}>
              Your data is used solely to facilitate connections, process your transactions, secure your account, and keep you informed. We never sell your personal information or share it with third parties for marketing purposes.
            </Text>
          </View>
        </View>
      </View>

      {/* 4. Data Protection */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>4</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Data Protection</Text>
            <Text style={styles.itemDesc}>
              We employ industry-standard encryption, strict access controls, and secure infrastructure to protect your personal data from unauthorized access, alteration, or disclosure.
            </Text>
          </View>
        </View>
      </View>

      {/* 5. Your Rights */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.numberCircle}>
            <Text style={styles.numberText}>5</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>Your Rights</Text>
            <Text style={styles.itemDesc}>
              You have full control over your information. You can review or update your details anytime, or permanently delete your account under Settings → Manage Account → Delete Account or by contacting our support team.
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
