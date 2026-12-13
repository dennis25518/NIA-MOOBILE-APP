import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SellerProfile } from '../../../../types/marketplace';

interface ConnectorViewProps {
  currentSeller: SellerProfile | null;
}

type ConnectionState = 'disconnected' | 'pairing' | 'connected';

export const ConnectorView: React.FC<ConnectorViewProps> = ({ currentSeller }) => {
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [pairingCode, setPairingCode] = useState<string>('849210');
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [copiedPrompt, setCopiedPrompt] = useState<string | null>(null);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(style);
  };

  const handleStartConnect = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const randomCode = Math.floor(100000 + Math.random() * 900000).toString();
    setPairingCode(randomCode);
    setConnectionState('pairing');
  };

  const handleCopyCode = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleSimulateConnected = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setConnectionState('connected');
  };

  const handleDisconnect = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setConnectionState('disconnected');
    setIsCopied(false);
  };

  const handlePromptTap = (promptText: string) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setCopiedPrompt(promptText);
    setTimeout(() => setCopiedPrompt(null), 2500);
  };

  const digits = pairingCode.split('');

  return (
    <View style={styles.container}>
      {/* ── TOP HEADER & DETAIL PART ── */}
      <View style={styles.topHeaderSection}>
        <Text style={styles.mainTitle}>
          {connectionState === 'connected'
            ? 'Store Connected to ChatGPT'
            : connectionState === 'pairing'
            ? 'Enter Your Pairing Code'
            : 'Evaluate Your Store with ChatGPT'}
        </Text>
        <Text style={styles.mainSubtitle}>
          {connectionState === 'connected'
            ? 'ChatGPT is now connected to your Nia store for the next 24 hours. You can ask it anything about your performance and listings.'
            : connectionState === 'pairing'
            ? 'Open ChatGPT and type this 6-digit code to connect your Nia profile safely.'
            : 'Connect your store to ChatGPT to evaluate your listings, learn why buyers are or are not contacting you, and get advice to grow your sales.'}
        </Text>
      </View>

      {/* ─────────────────────────────────────────────────────────── */}
      {/* STATE 1: DISCONNECTED (EACH POINT IN ITS OWN SEPARATE CARD) */}
      {/* ─────────────────────────────────────────────────────────── */}
      {connectionState === 'disconnected' && (
        <View style={styles.flowWrapper}>
          {/* Point 1: Standalone Card */}
          <View style={styles.pointCard}>
            <View style={styles.pointIconWrap}>
              <Ionicons name="eye-outline" size={20} color="#000000" />
            </View>
            <View style={styles.pointTextContent}>
              <Text style={styles.pointTitle}>
                Track Your Views and Customer Inquiries
              </Text>
              <Text style={styles.pointDescription}>
                See how many buyers viewed your items, called your phone, or sent a message, and learn how to turn more visitors into buyers.
              </Text>
            </View>
          </View>

          {/* Point 2: Standalone Card */}
          <View style={styles.pointCard}>
            <View style={styles.pointIconWrap}>
              <Ionicons name="pricetag-outline" size={20} color="#000000" />
            </View>
            <View style={styles.pointTextContent}>
              <Text style={styles.pointTitle}>
                Compare Your Prices With Other Sellers
              </Text>
              <Text style={styles.pointDescription}>
                Find out if your product prices are too high or too low compared to other shops and sellers in Tanzania.
              </Text>
            </View>
          </View>

          {/* Point 3: Standalone Card */}
          <View style={styles.pointCard}>
            <View style={styles.pointIconWrap}>
              <Ionicons name="trending-up-outline" size={20} color="#000000" />
            </View>
            <View style={styles.pointTextContent}>
              <Text style={styles.pointTitle}>
                Find Out What Buyers Want To Buy
              </Text>
              <Text style={styles.pointDescription}>
                Discover which products buyers are searching for most right now so you can restock items that sell quickly.
              </Text>
            </View>
          </View>

          {/* Connect Button */}
          <TouchableOpacity
            style={styles.connectButton}
            onPress={handleStartConnect}
            activeOpacity={0.85}
          >
            <Text style={styles.connectButtonText}>Connect to ChatGPT</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ─────────────────────────────────────────────────────────── */}
      {/* STATE 2: PAIRING FLOW (EACH SECTION IN ITS OWN CARD)       */}
      {/* ─────────────────────────────────────────────────────────── */}
      {connectionState === 'pairing' && (
        <View style={styles.flowWrapper}>
          {/* Card 1: 6-Digit Code */}
          <View style={styles.codeCard}>
            <Text style={styles.codeCardLabel}>Your 6-Digit Code</Text>
            <View style={styles.digitsRow}>
              {digits.map((digit, index) => (
                <View key={index} style={styles.digitBox}>
                  <Text style={styles.digitNumber}>{digit}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.copyCodeButton, isCopied && styles.copyCodeButtonSuccess]}
              onPress={handleCopyCode}
              activeOpacity={0.8}
            >
              <Ionicons
                name={isCopied ? 'checkmark' : 'copy-outline'}
                size={16}
                color={isCopied ? '#15803D' : '#000000'}
                style={{ marginRight: 6 }}
              />
              <Text style={[styles.copyCodeButtonText, isCopied && { color: '#15803D' }]}>
                {isCopied ? 'Code Copied' : 'Copy Code'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Card 2: Simple Steps */}
          <View style={styles.stepsCard}>
            <Text style={styles.stepsCardTitle}>How to complete connection</Text>

            <View style={styles.simpleStepItem}>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>1</Text>
              </View>
              <Text style={styles.simpleStepText}>Open ChatGPT on your phone or computer</Text>
            </View>

            <View style={styles.simpleStepItem}>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>2</Text>
              </View>
              <Text style={styles.simpleStepText}>Enter this 6-digit code when prompted</Text>
            </View>

            <View style={styles.simpleStepItem}>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>3</Text>
              </View>
              <Text style={styles.simpleStepText}>ChatGPT will start reviewing your store</Text>
            </View>
          </View>

          {/* Action Row */}
          <View style={styles.pairingButtonsRow}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={handleDisconnect}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.simulateConnectedButton}
              onPress={handleSimulateConnected}
              activeOpacity={0.85}
            >
              <Text style={styles.simulateConnectedButtonText}>Simulate Connected</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ─────────────────────────────────────────────────────────── */}
      {/* STATE 3: CONNECTED VIEW                                     */}
      {/* ─────────────────────────────────────────────────────────── */}
      {connectionState === 'connected' && (
        <View style={styles.flowWrapper}>
          {/* Card 1: Active Connection Card */}
          <View style={styles.activeSessionCard}>
            <View style={styles.activeSessionHeader}>
              <View style={styles.activeGreenDot} />
              <Text style={styles.activeSessionTitle}>Connection Active</Text>
            </View>
            <Text style={styles.activeSessionSub}>
              ChatGPT has read-only access to your store metrics for the next 24 hours. Your private customer chats and banking info remain private.
            </Text>
          </View>

          {/* Card 2: Sample Questions */}
          <View style={styles.questionsCard}>
            <Text style={styles.questionsCardTitle}>Try asking ChatGPT</Text>

            {[
              'Why are people looking at my products but not calling me?',
              'How do my prices compare to other shops in Dar es Salaam?',
              'What products should I restock this month to make more sales?',
            ].map((questionText, qIdx) => (
              <TouchableOpacity
                key={qIdx}
                style={styles.questionItem}
                onPress={() => handlePromptTap(questionText)}
                activeOpacity={0.75}
              >
                <Ionicons name="chatbubble-outline" size={16} color="#000000" style={{ marginRight: 10, marginTop: 1 }} />
                <Text style={styles.questionItemText}>{questionText}</Text>
              </TouchableOpacity>
            ))}

            {copiedPrompt && (
              <Text style={styles.questionCopiedNotice}>Question copied to clipboard</Text>
            )}
          </View>

          {/* Disconnect Button */}
          <TouchableOpacity
            style={styles.disconnectButton}
            onPress={handleDisconnect}
            activeOpacity={0.8}
          >
            <Text style={styles.disconnectButtonText}>Disconnect ChatGPT</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 4,
    paddingBottom: 40,
  },

  /* Top Header & Detail Part */
  topHeaderSection: {
    marginBottom: 20,
    marginTop: 4,
  },
  mainTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#000000',
    letterSpacing: -0.4,
    marginBottom: 8,
  },
  mainSubtitle: {
    fontSize: 14,
    color: '#64748B',
    lineHeight: 21,
  },

  flowWrapper: {
    gap: 14,
  },

  /* Point Card (Each Point in Its Own Standalone Box) */
  pointCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 4,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  pointIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    marginTop: 2,
  },
  pointTextContent: {
    flex: 1,
  },
  pointTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 5,
    letterSpacing: -0.2,
  },
  pointDescription: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 19,
  },

  /* Primary Connect Button */
  connectButton: {
    height: 50,
    backgroundColor: '#000000',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  connectButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },

  /* Pairing State Cards */
  codeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    alignItems: 'center',
  },
  codeCardLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 16,
  },
  digitsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 18,
  },
  digitBox: {
    width: 44,
    height: 52,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitNumber: {
    fontSize: 22,
    fontWeight: '800',
    color: '#000000',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  copyCodeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  copyCodeButtonSuccess: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  copyCodeButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000',
  },

  /* Steps Card */
  stepsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
  },
  stepsCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 14,
  },
  simpleStepItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  simpleStepText: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
    flex: 1,
  },

  /* Pairing Buttons Row */
  pairingButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  cancelButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  simulateConnectedButton: {
    flex: 1.5,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  simulateConnectedButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Connected State */
  activeSessionCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 16,
  },
  activeSessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  activeGreenDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#16A34A',
    marginRight: 8,
  },
  activeSessionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#166534',
  },
  activeSessionSub: {
    fontSize: 13,
    color: '#15803D',
    lineHeight: 18,
  },

  questionsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
  },
  questionsCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 12,
  },
  questionItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 8,
  },
  questionItemText: {
    fontSize: 13,
    color: '#1E293B',
    lineHeight: 18,
    flex: 1,
    fontWeight: '500',
  },
  questionCopiedNotice: {
    fontSize: 12,
    color: '#16A34A',
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 6,
  },
  disconnectButton: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  disconnectButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#DC2626',
  },
});
