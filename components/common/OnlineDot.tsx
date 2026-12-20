import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';

interface OnlineDotProps {
  size?: number;
  borderColor?: string;
  borderWidth?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Crisp circular green presence badge positioned at the bottom-right corner
 * of a relative avatar wrapper.
 */
export const OnlineDot: React.FC<OnlineDotProps> = ({
  size = 12,
  borderColor = '#FFFFFF',
  borderWidth = 2,
  style,
}) => (
  <View
    pointerEvents="none"
    style={[
      {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#22C55E',
        borderWidth,
        borderColor,
      },
      style,
    ]}
  />
);
