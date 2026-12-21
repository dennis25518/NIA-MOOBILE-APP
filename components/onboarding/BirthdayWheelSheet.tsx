import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ThemeColors, useTheme } from '../../lib/core/themeContext';

const ITEM_HEIGHT = 44;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS; // 220
const WHEEL_PAD_Y = ITEM_HEIGHT * 2; // 88

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

interface WheelColumnProps<T> {
  items: T[];
  selectedIndex: number;
  getLabel: (item: T) => string;
  onSelectIndex: (index: number) => void;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  colors: ThemeColors;
  flex?: number;
}

function WheelColumn<T>({
  items,
  selectedIndex,
  getLabel,
  onSelectIndex,
  scrollRef,
  colors,
  flex = 1,
}: WheelColumnProps<T>) {
  const lastIndexRef = useRef(selectedIndex);
  lastIndexRef.current = selectedIndex;

  const commitOffset = (offsetY: number) => {
    const raw = Math.round(offsetY / ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(items.length - 1, raw));
    if (clamped !== lastIndexRef.current) {
      lastIndexRef.current = clamped;
      Haptics.selectionAsync().catch(() => {});
      onSelectIndex(clamped);
    }
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    commitOffset(e.nativeEvent.contentOffset.y);
  };

  const handleScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const vy = e.nativeEvent.velocity?.y ?? 0;
    if (Math.abs(vy) < 0.05) {
      commitOffset(e.nativeEvent.contentOffset.y);
    }
  };

  return (
    <View style={[styles.wheelColumn, { flex }]}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        bounces={false}
        nestedScrollEnabled
        onMomentumScrollEnd={handleMomentumEnd}
        onScrollEndDrag={handleScrollEndDrag}
        contentContainerStyle={{ paddingVertical: WHEEL_PAD_Y }}
      >
        {items.map((item, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <TouchableOpacity
              key={`${idx}-${getLabel(item)}`}
              style={styles.wheelItem}
              activeOpacity={0.7}
              onPress={() => {
                if (idx !== lastIndexRef.current) {
                  lastIndexRef.current = idx;
                  Haptics.selectionAsync().catch(() => {});
                  onSelectIndex(idx);
                }
                scrollRef.current?.scrollTo({
                  y: idx * ITEM_HEIGHT,
                  animated: true,
                });
              }}
            >
              <Text
                style={[
                  styles.wheelItemText,
                  {
                    color: isSelected ? colors.textPrimary : colors.textMuted,
                    fontWeight: isSelected ? '800' : '500',
                    fontSize: isSelected ? 18 : 16,
                  },
                ]}
                numberOfLines={1}
              >
                {getLabel(item)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

interface BirthdayWheelSheetProps {
  visible: boolean;
  initialMonth?: number | null;
  initialDay?: number | null;
  initialYear?: number | null;
  onCancel: () => void;
  onConfirm: (month: number, day: number, year: number) => void;
}

export const BirthdayWheelSheet: React.FC<BirthdayWheelSheetProps> = ({
  visible,
  initialMonth,
  initialDay,
  initialYear,
  onCancel,
  onConfirm,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const arr: number[] = [];
    for (let y = currentYear; y >= 1920; y--) {
      arr.push(y);
    }
    return arr;
  }, [currentYear]);

  const [month, setMonth] = useState<number>(1);
  const [day, setDay] = useState<number>(1);
  const [year, setYear] = useState<number>(2000);

  const monthScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const dayScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const yearScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const maxDays = useMemo(() => getDaysInMonth(year, month), [year, month]);
  const days = useMemo(() => {
    const arr: number[] = [];
    for (let d = 1; d <= maxDays; d++) {
      arr.push(d);
    }
    return arr;
  }, [maxDays]);

  useEffect(() => {
    if (!visible) return;
    const targetYear =
      initialYear && initialYear >= 1920 && initialYear <= currentYear
        ? initialYear
        : Math.min(2000, currentYear);
    const targetMonth =
      initialMonth && initialMonth >= 1 && initialMonth <= 12 ? initialMonth : 1;
    const targetMaxDay = getDaysInMonth(targetYear, targetMonth);
    const targetDay =
      initialDay && initialDay >= 1
        ? Math.min(initialDay, targetMaxDay)
        : 1;

    setYear(targetYear);
    setMonth(targetMonth);
    setDay(targetDay);

    const yearIdx = Math.max(0, years.indexOf(targetYear));
    const timer = setTimeout(() => {
      monthScrollRef.current?.scrollTo({
        y: (targetMonth - 1) * ITEM_HEIGHT,
        animated: false,
      });
      dayScrollRef.current?.scrollTo({
        y: (targetDay - 1) * ITEM_HEIGHT,
        animated: false,
      });
      yearScrollRef.current?.scrollTo({
        y: yearIdx * ITEM_HEIGHT,
        animated: false,
      });
    }, 30);

    return () => clearTimeout(timer);
  }, [visible, initialMonth, initialDay, initialYear, currentYear, years]);

  useEffect(() => {
    if (day > maxDays) {
      setDay(maxDays);
      dayScrollRef.current?.scrollTo({
        y: (maxDays - 1) * ITEM_HEIGHT,
        animated: true,
      });
    }
  }, [maxDays, day]);

  const formattedPreview = `${MONTH_NAMES[month - 1]} ${Math.min(day, maxDays)}, ${year}`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <TouchableWithoutFeedback onPress={onCancel}>
          <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]} />
        </TouchableWithoutFeedback>

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
              borderTopWidth: isDark ? 1 : StyleSheet.hairlineWidth,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          <View
            style={[
              styles.header,
              { borderBottomColor: colors.borderSubtle },
            ]}
          >
            <TouchableOpacity
              onPress={onCancel}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
            >
              <Text style={[styles.cancelText, { color: colors.textSecondary }]}>
                Cancel
              </Text>
            </TouchableOpacity>

            <Text
              style={[styles.headerTitle, { color: colors.textPrimary }]}
              numberOfLines={1}
            >
              {formattedPreview}
            </Text>

            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onConfirm(month, Math.min(day, maxDays), year);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
            >
              <Text style={[styles.doneText, { color: colors.textPrimary }]}>
                Done
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.wheelLabelsRow}>
            <Text style={[styles.wheelLabel, { flex: 1.5, color: colors.textMuted }]}>
              Month
            </Text>
            <Text style={[styles.wheelLabel, { flex: 0.85, color: colors.textMuted }]}>
              Day
            </Text>
            <Text style={[styles.wheelLabel, { flex: 1, color: colors.textMuted }]}>
              Year
            </Text>
          </View>

          <View style={styles.wheelsContainer}>
            {/* Highlight Band Behind Active Row */}
            <View
              pointerEvents="none"
              style={[
                styles.selectionBand,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />

            <WheelColumn
              items={MONTH_NAMES}
              selectedIndex={month - 1}
              getLabel={(m) => m}
              onSelectIndex={(idx) => setMonth(idx + 1)}
              scrollRef={monthScrollRef}
              colors={colors}
              flex={1.5}
            />

            <WheelColumn
              items={days}
              selectedIndex={Math.min(day, maxDays) - 1}
              getLabel={(d) => String(d)}
              onSelectIndex={(idx) => setDay(idx + 1)}
              scrollRef={dayScrollRef}
              colors={colors}
              flex={0.85}
            />

            <WheelColumn
              items={years}
              selectedIndex={Math.max(0, years.indexOf(year))}
              getLabel={(y) => String(y)}
              onSelectIndex={(idx) => setYear(years[idx])}
              scrollRef={yearScrollRef}
              colors={colors}
              flex={1}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    marginHorizontal: 8,
    flexShrink: 1,
    textAlign: 'center',
  },
  doneText: {
    fontSize: 15.5,
    fontWeight: '800',
  },
  wheelLabelsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 2,
  },
  wheelLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  wheelsContainer: {
    height: WHEEL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    position: 'relative',
  },
  selectionBand: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: WHEEL_PAD_Y,
    height: ITEM_HEIGHT,
    borderRadius: 12,
    borderWidth: 1,
  },
  wheelColumn: {
    height: WHEEL_HEIGHT,
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  wheelItemText: {
    textAlign: 'center',
  },
});
