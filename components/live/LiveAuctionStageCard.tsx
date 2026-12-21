import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { sanitizeDisplayName, sanitizeListingTitle } from '../../lib/core/textNormalize';
import {
  computeNextMinBid,
  formatAuctionCountdown,
  formatLiveTzs,
  LiveAuctionRecord,
} from '../../lib/live/liveAuctionService';
import { SlideToBidBar } from './SlideToBidBar';

interface LiveAuctionStageCardProps {
  auction: LiveAuctionRecord;
  isHost: boolean;
  currentUserId?: string | null;
  remainingSec: number;
  antiSnipeFlash?: boolean;
  submittingBid?: boolean;
  onConfirmBid?: (amount: number) => void;
  onPressCustomBid?: () => void;
  onPressBuyNow?: () => void;
  onPressConfirmWinner?: () => void;
  onHostEndAuction?: () => void;
  onHostCancel?: () => void;
  onHostNextItem?: () => void;
}

export const LiveAuctionStageCard: React.FC<LiveAuctionStageCardProps> = ({
  auction,
  isHost,
  currentUserId,
  remainingSec,
  antiSnipeFlash = false,
  submittingBid = false,
  onConfirmBid,
  onPressCustomBid,
  onPressBuyNow,
  onPressConfirmWinner,
  onHostEndAuction,
  onHostCancel,
  onHostNextItem,
}) => {
  const isAuction = auction.mode === 'auction';
  const isSold = auction.status === 'sold';
  const isUnsold = auction.status === 'unsold';
  const isWinner =
    Boolean(currentUserId) &&
    Boolean(auction.highest_bidder_id) &&
    String(auction.highest_bidder_id) === String(currentUserId);
  const isLeading = isAuction && auction.status === 'active' && isWinner;
  const isUrgent = isAuction && auction.status === 'active' && remainingSec <= 5;
  const nextMinBid = computeNextMinBid(auction);

  // SOLD BANNER
  if (isSold) {
    return (
      <View style={[styles.card, styles.soldCard]}>
        <View style={styles.topRow}>
          <View style={styles.soldIconCircle}>
            <Ionicons name="trophy" size={18} color="#111827" />
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.soldBadgeText}>
              {isAuction ? 'SOLD!' : 'SOLD OUT'}
            </Text>
            <Text style={styles.soldTitle} numberOfLines={1}>
              {sanitizeListingTitle(auction.title, 'Live Item')}
            </Text>
            <Text style={styles.soldMeta} numberOfLines={1}>
              {auction.highest_bidder_name
                ? `${sanitizeDisplayName(auction.highest_bidder_name, 'Buyer')} · ${formatLiveTzs(auction.current_price_tzs)}`
                : formatLiveTzs(auction.current_price_tzs)}
            </Text>
          </View>

          {isHost && onHostNextItem ? (
            <TouchableOpacity style={styles.lightActionBtn} onPress={onHostNextItem}>
              <Text style={styles.lightActionText}>Next</Text>
            </TouchableOpacity>
          ) : isWinner && onPressConfirmWinner ? (
            <TouchableOpacity style={styles.winnerActionBtn} onPress={onPressConfirmWinner}>
              <Text style={styles.winnerActionText}>Confirm</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  }

  // UNSOLD BANNER
  if (isUnsold) {
    return (
      <View style={styles.card}>
        <View style={styles.topRow}>
          <View style={styles.thumbPlaceholder}>
            <Ionicons name="time-outline" size={18} color="#94A3B8" />
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.itemTitle} numberOfLines={1}>
              {sanitizeListingTitle(auction.title, 'Live Item')}
            </Text>
            <Text style={styles.subText}>Ended with no bids</Text>
          </View>
          {isHost && onHostNextItem && (
            <TouchableOpacity style={styles.lightActionBtn} onPress={onHostNextItem}>
              <Text style={styles.lightActionText}>Next Item</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  // ACTIVE BUY IT NOW
  if (!isAuction) {
    return (
      <View style={styles.card}>
        <View style={styles.topRow}>
          {auction.image_url ? (
            <Image
              source={{ uri: auction.image_url }}
              style={styles.thumb}
              contentFit="cover"
            />
          ) : (
            <View style={styles.thumbPlaceholder}>
              <Ionicons name="bag-handle" size={18} color="#FFFFFF" />
            </View>
          )}

          <View style={styles.infoCol}>
            <Text style={styles.itemTitle} numberOfLines={1}>
              {sanitizeListingTitle(auction.title, 'Flash Deal')}
            </Text>
            <View style={styles.priceMetaRow}>
              <Text style={styles.currentPriceText}>
                {formatLiveTzs(auction.current_price_tzs)}
              </Text>
              <View style={styles.stockPill}>
                <Text style={styles.stockPillText}>
                  {auction.quantity_remaining} left
                </Text>
              </View>
            </View>
          </View>

          {isHost ? (
            <View style={styles.hostBtnGroup}>
              {onHostNextItem && (
                <TouchableOpacity style={styles.subtleBtn} onPress={onHostNextItem}>
                  <Text style={styles.subtleBtnText}>Swap</Text>
                </TouchableOpacity>
              )}
              {onHostCancel && (
                <TouchableOpacity
                  onPress={onHostCancel}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={19} color="rgba(255,255,255,0.75)" />
                </TouchableOpacity>
              )}
            </View>
          ) : (
            onPressBuyNow && (
              <TouchableOpacity
                style={styles.buyNowBtn}
                onPress={onPressBuyNow}
                activeOpacity={0.85}
              >
                <Text style={styles.buyNowBtnText}>Buy Now</Text>
              </TouchableOpacity>
            )
          )}
        </View>
      </View>
    );
  }

  // ACTIVE LIVE AUCTION
  return (
    <View style={[styles.card, isUrgent && styles.cardUrgent]}>
      <View style={styles.topRow}>
        {auction.image_url ? (
          <Image
            source={{ uri: auction.image_url }}
            style={styles.thumb}
            contentFit="cover"
          />
        ) : (
          <View style={styles.thumbPlaceholder}>
            <Ionicons name="flash" size={18} color="#FFFFFF" />
          </View>
        )}

        <View style={styles.infoCol}>
          <Text style={styles.itemTitle} numberOfLines={1}>
            {sanitizeListingTitle(auction.title, 'Auction Item')}
          </Text>
          <View style={styles.priceMetaRow}>
            <Text style={styles.currentPriceText}>
              {formatLiveTzs(auction.current_price_tzs)}
            </Text>
            <Text style={styles.bidCountText}>
              {auction.bids_count} {auction.bids_count === 1 ? 'bid' : 'bids'}
            </Text>
          </View>
          <Text style={styles.leaderText} numberOfLines={1}>
            {auction.bids_count > 0 && auction.highest_bidder_name
              ? `Leading: ${sanitizeDisplayName(auction.highest_bidder_name, 'Buyer')}`
              : 'Starting bid · Slide to open!'}
          </Text>
        </View>

        <View style={styles.timerCol}>
          <View style={[styles.timerPill, isUrgent && styles.timerPillUrgent]}>
            <Text style={[styles.timerText, isUrgent && styles.timerTextUrgent]}>
              {formatAuctionCountdown(remainingSec)}
            </Text>
          </View>
          {antiSnipeFlash && (
            <Text style={styles.antiSnipeFlashText}>+5s</Text>
          )}
        </View>
      </View>

      {isHost ? (
        <View style={styles.hostAuctionFooter}>
          <TouchableOpacity
            style={styles.hostEndBtn}
            onPress={onHostEndAuction}
            activeOpacity={0.85}
          >
            <Text style={styles.hostEndBtnText}>End & Award</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.hostCancelBtn}
            onPress={onHostCancel}
            activeOpacity={0.8}
          >
            <Text style={styles.hostCancelBtnText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      ) : (
        onConfirmBid && (
          <View style={styles.sliderWrap}>
            <SlideToBidBar
              nextBidAmount={nextMinBid}
              isLeading={isLeading}
              leadingAmount={auction.current_price_tzs}
              submitting={submittingBid}
              disabled={remainingSec <= 0}
              onConfirmBid={onConfirmBid}
              onPressCustomBid={onPressCustomBid}
            />
          </View>
        )
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    padding: 10,
    marginBottom: 8,
  },
  cardUrgent: {
    borderColor: '#EF4444',
  },
  soldCard: {
    backgroundColor: 'rgba(6, 78, 59, 0.92)',
    borderColor: 'rgba(52, 211, 153, 0.55)',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: '#1E293B',
  },
  thumbPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  priceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 2,
  },
  currentPriceText: {
    fontSize: 14.5,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  bidCountText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.72)',
  },
  leaderText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 1,
  },
  subText: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 2,
  },
  timerCol: {
    alignItems: 'center',
  },
  timerPill: {
    minWidth: 52,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerPillUrgent: {
    backgroundColor: '#EF4444',
  },
  timerText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  timerTextUrgent: {
    color: '#FFFFFF',
  },
  antiSnipeFlashText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 2,
  },
  sliderWrap: {
    marginTop: 10,
  },
  hostAuctionFooter: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 9,
  },
  hostEndBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostEndBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
  },
  hostCancelBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostCancelBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stockPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  stockPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  buyNowBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyNowBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  hostBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subtleBtn: {
    paddingHorizontal: 11,
    height: 30,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtleBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  soldBadgeText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  soldTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  soldMeta: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#D1FAE5',
    marginTop: 1,
  },
  lightActionBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightActionText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  winnerActionBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerActionText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#111827',
  },
});
