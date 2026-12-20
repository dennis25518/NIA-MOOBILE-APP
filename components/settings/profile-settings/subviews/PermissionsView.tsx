import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  useCameraPermissions,
  useMicrophonePermissions,
} from 'expo-camera';
import * as Contacts from 'expo-contacts';
import * as Notifications from 'expo-notifications';
import * as MediaLibrary from 'expo-media-library';
import { useTheme } from '../../../../lib/core/themeContext';
import { ContactsDisclosureModal } from '../../../common/ContactsDisclosureModal';

type PermissionKey = 'camera' | 'contacts' | 'microphone' | 'notifications' | 'photos';

interface PermissionSnapshot {
  granted: boolean;
  canAskAgain: boolean;
  limited?: boolean;
}

const DEFAULT_SNAPSHOT: PermissionSnapshot = {
  granted: false,
  canAskAgain: true,
  limited: false,
};

export const PermissionsView: React.FC = () => {
  const { colors } = useTheme();
  const [camPermission, requestCamPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const [contactsStatus, setContactsStatus] = useState<PermissionSnapshot>(DEFAULT_SNAPSHOT);
  const [notifStatus, setNotifStatus] = useState<PermissionSnapshot>(DEFAULT_SNAPSHOT);
  const [photosStatus, setPhotosStatus] = useState<PermissionSnapshot>(DEFAULT_SNAPSHOT);
  const [showContactsDisclosure, setShowContactsDisclosure] = useState(false);

  const triggerHaptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const refreshAsyncPermissions = useCallback(async () => {
    try {
      const [c, n, p] = await Promise.all([
        Contacts.getPermissionsAsync(),
        Notifications.getPermissionsAsync(),
        MediaLibrary.getPermissionsAsync(),
      ]);

      setContactsStatus({
        granted: c.status === 'granted',
        canAskAgain: c.canAskAgain ?? true,
      });
      setNotifStatus({
        granted: n.status === 'granted',
        canAskAgain: n.canAskAgain ?? true,
      });
      setPhotosStatus({
        granted: p.status === 'granted' || p.accessPrivileges === 'limited',
        canAskAgain: p.canAskAgain ?? true,
        limited: p.accessPrivileges === 'limited',
      });
    } catch {}
  }, []);

  useEffect(() => {
    void refreshAsyncPermissions();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshAsyncPermissions();
      }
    });
    return () => sub.remove();
  }, [refreshAsyncPermissions]);

  const cameraSnap: PermissionSnapshot = {
    granted: Boolean(camPermission?.granted),
    canAskAgain: camPermission?.canAskAgain ?? true,
  };
  const micSnap: PermissionSnapshot = {
    granted: Boolean(micPermission?.granted),
    canAskAgain: micPermission?.canAskAgain ?? true,
  };

  const handlePressRow = async (key: PermissionKey, snap: PermissionSnapshot) => {
    triggerHaptic();
    if (!snap.granted && snap.canAskAgain) {
      try {
        if (key === 'camera') {
          await requestCamPermission();
          return;
        }
        if (key === 'microphone') {
          await requestMicPermission();
          return;
        }
        if (key === 'contacts') {
          setShowContactsDisclosure(true);
          return;
        } else if (key === 'notifications') {
          await Notifications.requestPermissionsAsync();
        } else if (key === 'photos') {
          await MediaLibrary.requestPermissionsAsync();
        }
        await refreshAsyncPermissions();
        return;
      } catch {}
    }
    Linking.openSettings().catch(() => {});
  };

  const formatStatusLabel = (snap: PermissionSnapshot) => {
    if (snap.limited) return 'Limited';
    return snap.granted ? 'Allowed' : 'Not allowed';
  };

  const rows: Array<{
    key: PermissionKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    snap: PermissionSnapshot;
  }> = [
    { key: 'camera', label: 'Camera', icon: 'camera', snap: cameraSnap },
    { key: 'contacts', label: 'Contacts', icon: 'people', snap: contactsStatus },
    { key: 'microphone', label: 'Microphone', icon: 'mic', snap: micSnap },
    { key: 'notifications', label: 'Notifications', icon: 'notifications', snap: notifStatus },
    { key: 'photos', label: 'Photos', icon: 'images', snap: photosStatus },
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
          onPress={() => void handlePressRow(item.key, item.snap)}
          activeOpacity={0.75}
        >
          <View style={styles.row}>
            <View style={[styles.iconCircle, { backgroundColor: colors.iconBg }]}>
              <Ionicons name={item.icon} size={20} color={colors.textPrimary} />
            </View>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{item.label}</Text>
            <Text
              style={[
                styles.statusText,
                {
                  color: item.snap.granted ? colors.textSecondary : colors.textMuted,
                },
              ]}
            >
              {formatStatusLabel(item.snap)}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </View>
        </TouchableOpacity>
      ))}

      <ContactsDisclosureModal
        visible={showContactsDisclosure}
        onCancel={() => setShowContactsDisclosure(false)}
        onAccept={() => {
          setShowContactsDisclosure(false);
          void (async () => {
            try {
              await Contacts.requestPermissionsAsync();
              await refreshAsyncPermissions();
            } catch {}
          })();
        }}
      />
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
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    marginRight: 6,
  },
});
