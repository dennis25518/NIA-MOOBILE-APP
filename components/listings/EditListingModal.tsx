import React, { useState, useEffect } from 'react';
import { Modal, View, StyleSheet, BackHandler } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  CANONICAL_CATEGORIES,
  MainCategoryItem,
  SubcategoryItem,
} from '../../lib/commerce/taxonomy';
import { MusicTrack } from '../../lib/media/musicService';
import { Step2QuickPostForm } from './Step2QuickPostForm';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { useTheme } from '../../lib/core/themeContext';

export interface EditListingPayload {
  title: string;
  price_tzs: number;
  description: string;
  location: string;
  status: 'active' | 'sold';
  images: string[];
  thumbnail_url?: string;
  category?: string;
  subcategory?: string;
  condition?: string;
  is_negotiable?: boolean;
  attributes?: Record<string, any>;
  music_track?: MusicTrack | null;
}

interface EditListingModalProps {
  visible: boolean;
  listing: any | null;
  onClose: () => void;
  isSaving: boolean;
  onSave: (payload: EditListingPayload) => Promise<boolean> | void;
  onDelete?: (listing: any) => void;
  inline?: boolean;
}

function findMatchingCategory(rawCat?: string | null): MainCategoryItem | null {
  if (!rawCat) return null;
  const target = rawCat.trim().toLowerCase();
  return (
    CANONICAL_CATEGORIES.find(
      (c) =>
        c.id.toLowerCase() === target ||
        c.label.toLowerCase() === target ||
        c.swahiliLabel.toLowerCase() === target
    ) || null
  );
}

function findMatchingSubcategory(
  cat: MainCategoryItem | null,
  rawSub?: string | null
): SubcategoryItem | null {
  if (!cat || !rawSub) return null;
  const target = rawSub.trim().toLowerCase();
  return (
    cat.subcategories.find(
      (s) =>
        s.id.toLowerCase() === target ||
        s.label.toLowerCase() === target ||
        (s.swahiliLabel && s.swahiliLabel.toLowerCase() === target)
    ) || null
  );
}

/**
 * EditListingModal — Reuses the exact Post Flow components (Step2BasicInfo & Step3DynamicSpecs)
 * pixel-for-pixel so merchants keep the exact same visual layout, full-bleed hero photo header,
 * Choose Category taxonomy sheet with icons + Swahili labels, and Specifications screen.
 */
export const EditListingModal: React.FC<EditListingModalProps> = ({
  visible,
  listing,
  onClose,
  onSave,
  onDelete,
  inline = false,
}) => {
  const { colors } = useTheme();
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MainCategoryItem | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubcategoryItem | null>(null);
  const [location, setLocation] = useState('');
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<MusicTrack | null>(null);
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (visible && listing) {
      setShowDiscardDialog(false);
      setIsFormDirty(false);
      const imgs =
        Array.isArray(listing.images) && listing.images.length > 0
          ? listing.images
          : listing.image_url
          ? [listing.image_url]
          : [];
      setSelectedPhotos(imgs);
      setTitle(listing.title || '');

      const matchedCat = findMatchingCategory(listing.category);
      setSelectedCategory(matchedCat);
      setSelectedSubcategory(findMatchingSubcategory(matchedCat, listing.subcategory));

      setLocation(listing.location || listing.sellers?.location || '');
      setSelectedMusicTrack(listing.music_track || listing.attributes?.music_track || null);
    }
  }, [visible, listing]);

  const handleRequestExit = () => {
    triggerHaptic();
    if (showDiscardDialog) {
      setShowDiscardDialog(false);
      return;
    }
    if (isFormDirty) {
      setShowDiscardDialog(true);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!visible || !inline) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleRequestExit();
      return true;
    });
    return () => sub.remove();
  }, [visible, inline, isFormDirty, showDiscardDialog]);

  if (!visible || !listing) return null;

  const flowContent = (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <Step2QuickPostForm
        selectedPhotos={selectedPhotos}
        title={title}
        setTitle={setTitle}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        selectedSubcategory={selectedSubcategory}
        setSelectedSubcategory={setSelectedSubcategory}
        location={location}
        setLocation={setLocation}
        selectedMusicTrack={selectedMusicTrack}
        setSelectedMusicTrack={setSelectedMusicTrack}
        seller={listing.sellers || { id: listing.seller_id }}
        onBack={handleRequestExit}
        onCancel={handleRequestExit}
        onPostCreated={() => {}}
        onClose={onClose}
        editMode={true}
        initialListing={listing}
        onSaveEdit={(payload) => onSave(payload)}
        onDeleteListing={onDelete ? () => onDelete(listing) : undefined}
        onDirtyChange={setIsFormDirty}
      />

      <CenteredConfirmDialog
        inline={true}
        visible={showDiscardDialog}
        title="Discard changes?"
        message="If you leave now, your unsaved changes to this listing will be lost."
        iconName="trash-outline"
        iconColor="#EF4444"
        cancelText="Cancel"
        confirmText="Discard"
        isDestructive={true}
        onCancel={() => setShowDiscardDialog(false)}
        onConfirm={() => {
          setShowDiscardDialog(false);
          onClose();
        }}
      />
    </View>
  );

  if (inline) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 200 }]}>
        {flowContent}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleRequestExit}
    >
      {flowContent}
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
});
