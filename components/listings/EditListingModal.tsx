import React, { useState, useEffect } from 'react';
import { Modal, View, StyleSheet, Alert, BackHandler } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  CANONICAL_CATEGORIES,
  MainCategoryItem,
  SubcategoryItem,
} from '../../lib/commerce/taxonomy';
import { MusicTrack } from '../../lib/media/musicService';
import { Step2BasicInfo } from './Step2BasicInfo';
import { Step3DynamicSpecs } from './Step3DynamicSpecs';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';
import { useTheme } from '../../lib/core/themeContext';

export interface EditListingPayload {
  title: string;
  price_tzs: number;
  description: string;
  location: string;
  status: 'active' | 'sold';
  images: string[];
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
  const [stage, setStage] = useState<1 | 2>(1);
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MainCategoryItem | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubcategoryItem | null>(null);
  const [location, setLocation] = useState('');
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<MusicTrack | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  useEffect(() => {
    if (visible && listing) {
      setStage(1);
      setShowDiscardDialog(false);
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

  const origLocation = listing?.location || listing?.sellers?.location || '';
  const origMusicId = (listing?.music_track || listing?.attributes?.music_track)?.id || null;
  const isDirty = Boolean(
    listing &&
      (title.trim() !== (listing.title || '').trim() ||
        location.trim() !== origLocation.trim() ||
        (selectedMusicTrack?.id || null) !== origMusicId ||
        stage === 2)
  );

  const handleRequestExit = () => {
    triggerHaptic();
    if (showDiscardDialog) {
      setShowDiscardDialog(false);
      return;
    }
    if (stage === 2) {
      setStage(1);
      return;
    }
    if (isDirty) {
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
  }, [visible, inline, stage, isDirty, showDiscardDialog]);

  if (!visible || !listing) return null;

  const handleNextToSpecs = () => {
    if (!title.trim()) {
      Alert.alert('Title Required', 'Please enter a title for your product.');
      return;
    }
    if (!location.trim()) {
      Alert.alert('Location Required', 'Please select a location.');
      return;
    }
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setStage(2);
  };

  const flowContent = (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {stage === 1 ? (
        <Step2BasicInfo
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
          onBack={handleRequestExit}
          onCancel={handleRequestExit}
          onNext={handleNextToSpecs}
        />
      ) : (
        <Step3DynamicSpecs
          selectedPhotos={selectedPhotos}
          title={title}
          selectedCategory={selectedCategory}
          selectedSubcategory={selectedSubcategory}
          location={location}
          seller={listing.sellers || { id: listing.seller_id }}
          selectedMusicTrack={selectedMusicTrack}
          onPostCreated={() => {}}
          onBack={() => {
            triggerHaptic();
            setStage(1);
          }}
          onClose={onClose}
          editMode={true}
          initialListing={listing}
          onSaveEdit={(payload) => onSave(payload)}
          onDeleteListing={onDelete ? () => onDelete(listing) : undefined}
        />
      )}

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
