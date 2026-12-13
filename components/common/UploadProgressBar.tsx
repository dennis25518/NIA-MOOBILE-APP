import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, ThemeColors } from '../../lib/core/themeContext';
import {
  dismissUploadJob,
  getUploadJobs,
  subscribeUploadJobs,
  UploadJob,
} from '../../lib/media/uploadQueue';

function isVideoUri(uri?: string | null): boolean {
  if (!uri) return false;
  const clean = uri.split('?')[0].toLowerCase();
  return clean.endsWith('.mp4') || clean.endsWith('.mov') || clean.endsWith('.webm');
}

interface UploadProgressBarProps {
  topInset?: number;
}

export const UploadProgressBar: React.FC<UploadProgressBarProps> = ({ topInset = 0 }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [jobs, setJobs] = useState<UploadJob[]>(() => getUploadJobs());

  useEffect(() => {
    return subscribeUploadJobs(setJobs);
  }, []);

  if (jobs.length === 0) return null;

  return (
    <View
      style={[
        styles.wrapper,
        topInset > 0 && { paddingTop: topInset, backgroundColor: '#000000' },
      ]}
    >
      {jobs.map((job) => {
        const showThumbImage =
          Boolean(job.thumbnailUri) && !isVideoUri(job.thumbnailUri);
        const clampedPct = Math.max(4, Math.min(100, Math.round(job.progress)));
        const fillColor =
          job.status === 'done'
            ? '#10B981'
            : job.status === 'error'
            ? '#EF4444'
            : colors.primaryBg;

        return (
          <View key={job.id} style={styles.banner}>
            <View style={styles.row}>
              {showThumbImage ? (
                <Image
                  source={{ uri: job.thumbnailUri! }}
                  style={styles.thumb}
                  contentFit="cover"
                />
              ) : (
                <View style={styles.iconThumb}>
                  <Ionicons
                    name={job.type === 'story' ? 'sparkles' : 'videocam'}
                    size={18}
                    color="#FFFFFF"
                  />
                </View>
              )}

              <View style={styles.center}>
                <Text
                  style={[
                    styles.stageText,
                    job.status === 'error' && { color: '#EF4444' },
                  ]}
                  numberOfLines={1}
                >
                  {job.stage}
                </Text>
                {job.status === 'error' && Boolean(job.error) && (
                  <Text style={styles.errorText} numberOfLines={1}>
                    {job.error}
                  </Text>
                )}
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      { width: `${clampedPct}%`, backgroundColor: fillColor },
                    ]}
                  />
                </View>
              </View>

              {job.status === 'uploading' && (
                <Text style={styles.pctText}>{Math.round(job.progress)}%</Text>
              )}

              {job.status === 'done' && (
                <Ionicons name="checkmark-circle" size={20} color="#10B981" />
              )}

              {job.status === 'error' && (
                <View style={styles.errorActions}>
                  {job.retry && (
                    <TouchableOpacity
                      style={styles.retryBtn}
                      onPress={job.retry}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.retryText}>Retry</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.closeBtn}
                    onPress={() => dismissUploadJob(job.id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrapper: {
      width: '100%',
      zIndex: 40,
    },
    banner: {
      backgroundColor: colors.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    thumb: {
      width: 36,
      height: 36,
      borderRadius: 8,
      backgroundColor: colors.iconBg,
    },
    iconThumb: {
      width: 36,
      height: 36,
      borderRadius: 8,
      backgroundColor: '#0F172A',
      alignItems: 'center',
      justifyContent: 'center',
    },
    center: {
      flex: 1,
      marginHorizontal: 10,
    },
    stageText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    errorText: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    track: {
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginTop: 6,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: 2,
    },
    pctText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
      minWidth: 34,
      textAlign: 'right',
    },
    errorActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    retryBtn: {
      backgroundColor: colors.primaryBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 12,
    },
    retryText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    closeBtn: {
      padding: 4,
    },
  });
