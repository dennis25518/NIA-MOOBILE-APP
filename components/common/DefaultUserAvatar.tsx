import React from 'react';
import { View, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/core/themeContext';

interface DefaultUserAvatarProps {
  /** Outer container diameter (defaults to 40) */
  size?: number;
  /** Optional explicit icon color override (defaults to theme textPrimary) */
  color?: string;
  /** Optional explicit background color override */
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Lightweight circular default user avatar using Ionicons `person-outline`
 * in a clean thin-bordered circle matching the Sync Contacts discovery card.
 * Used consistently across the entire app whenever a user has not uploaded a photo.
 */
export const DefaultUserAvatar: React.FC<DefaultUserAvatarProps> = ({
  size = 40,
  color,
  backgroundColor,
  style,
}) => {
  const { colors } = useTheme();
  const iconSize = Math.max(14, Math.round(size * 0.46));
  const isTransparent = backgroundColor === 'transparent';

  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: backgroundColor ?? colors.surfaceElevated,
          borderWidth: isTransparent ? 0 : 1,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <Ionicons
        name="person-outline"
        size={iconSize}
        color={color ?? colors.textPrimary}
      />
    </View>
  );
};
