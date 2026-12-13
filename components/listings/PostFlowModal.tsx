import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  StyleSheet,
  Alert,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { MainCategoryItem, SubcategoryItem } from '../../lib/commerce/taxonomy';
import { Step1MediaPicker } from './Step1MediaPicker';
import { Step2BasicInfo } from './Step2BasicInfo';
import { Step3DynamicSpecs } from './Step3DynamicSpecs';
import { MusicTrack } from '../../lib/media/musicService';
import { CreateStoryModal } from '../feed/CreateStoryModal';
import { StoryItem } from '../feed/StoryViewerModal';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';

interface PostFlowModalProps {
  visible: boolean;
  onClose: () => void;
  seller: any;
  onPostCreated: (newListing: any) => void;
  initialMode?: 'post' | 'story';
  sellerListings?: any[];
  onStoryCreated?: (story: StoryItem) => void;
  inline?: boolean;
}

export const PostFlowModal: React.FC<PostFlowModalProps> = ({
  visible,
  onClose,
  seller,
  onPostCreated,
  initialMode = 'post',
  sellerListings = [],
  onStoryCreated,
  inline = false,
}) => {
  // Strictly isolated creation flow: 'post' (Product Listing) | 'story' (24h Story)
  const mode: 'post' | 'story' = initialMode;
  const [storyMediaUri, setStoryMediaUri] = useState<string | null>(null);
  const [storyMediaType, setStoryMediaType] = useState<'image' | 'video'>('image');

  // Post Flow Stage: 1 = Camera / Gallery, 2 = Basic Info, 3 = Dynamic Specs & Price
  const [stage, setStage] = useState<1 | 2 | 3>(1);

  // Post Form State
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [selectedVideoUri, setSelectedVideoUri] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<MainCategoryItem | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubcategoryItem | null>(null);
  const [location, setLocation] = useState<string>(seller?.location || '');
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<MusicTrack | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  const hasUnsavedPostWork =
    mode === 'post' &&
    (selectedPhotos.length > 0 ||
      Boolean(selectedVideoUri) ||
      title.trim().length > 0 ||
      Boolean(selectedCategory) ||
      Boolean(selectedMusicTrack) ||
      stage > 1);

  useEffect(() => {
    if (visible) {
      setStage(1);
      setStoryMediaUri(null);
      setStoryMediaType('image');
      setSelectedPhotos([]);
      setSelectedVideoUri(null);
      setTitle('');
      setSelectedCategory(null);
      setSelectedSubcategory(null);
      setSelectedMusicTrack(null);
      setShowDiscardDialog(false);
      setLocation(seller?.location || '');
    }
  }, [visible, initialMode, seller?.location]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    try {
      Haptics.impactAsync(style);
    } catch {}
  };

  const handleReset = () => {
    setStage(1);
    setStoryMediaUri(null);
    setStoryMediaType('image');
    setSelectedPhotos([]);
    setSelectedVideoUri(null);
    setTitle('');
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setLocation(seller?.location || '');
    setSelectedMusicTrack(null);
  };

  const handleClose = () => {
    setShowDiscardDialog(false);
    handleReset();
    onClose();
  };

  const handleRequestExit = () => {
    triggerHaptic();
    if (hasUnsavedPostWork) {
      setShowDiscardDialog(true);
    } else {
      handleClose();
    }
  };

  const handleCancelPost = () => {
    triggerHaptic();
    setShowDiscardDialog(true);
  };

  const handleProceedToStage2 = () => {
    if (selectedPhotos.length === 0 && !selectedVideoUri) {
      Alert.alert('Media Required', 'Please take or pick at least one photo or short video of your product.');
      return;
    }
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setStage(2);
  };

  const handleProceedToStage3 = () => {
    if (!title.trim()) {
      Alert.alert('Title Required', 'Please enter a title for your product.');
      return;
    }
    if (!selectedCategory) {
      Alert.alert('Category Required', 'Please select a main category.');
      return;
    }
    if (!selectedSubcategory) {
      Alert.alert('Subcategory Required', 'Please select a subcategory.');
      return;
    }
    if (!location.trim()) {
      Alert.alert('Location Required', 'Please select a location.');
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setStage(3);
  };

  if (!visible) return null;

  const flowBody = (
      <View style={styles.container}>
        {mode === 'story' ? (
          storyMediaUri ? (
            <CreateStoryModal
              inline={true}
              visible={true}
              initialMediaUri={storyMediaUri}
              initialMediaType={storyMediaType}
              onClose={handleClose}
              onBackToCamera={() => setStoryMediaUri(null)}
              currentSeller={seller}
              sellerListings={sellerListings}
              onPublishStory={(newStory) => {
                onStoryCreated?.(newStory);
              }}
            />
          ) : (
            <Step1MediaPicker
              selectedPhotos={[]}
              setSelectedPhotos={setSelectedPhotos}
              selectedVideoUri={null}
              onClose={handleClose}
              onNext={handleProceedToStage2}
              mode="story"
              onStoryMediaCaptured={(uri, mediaType) => {
                setStoryMediaType(mediaType || 'image');
                setStoryMediaUri(uri);
              }}
            />
          )
        ) : (
          <>
            {stage === 1 && (
              <Step1MediaPicker
                selectedPhotos={selectedPhotos}
                setSelectedPhotos={setSelectedPhotos}
                selectedVideoUri={selectedVideoUri}
                setSelectedVideoUri={setSelectedVideoUri}
                onClose={handleRequestExit}
                onNext={handleProceedToStage2}
                mode="post"
              />
            )}

            {stage === 2 && (
              <Step2BasicInfo
                selectedPhotos={selectedPhotos}
                selectedVideoUri={selectedVideoUri}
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
                onBack={() => {
                  triggerHaptic();
                  setStage(1);
                }}
                onCancel={handleCancelPost}
                onNext={handleProceedToStage3}
              />
            )}

            {stage === 3 && (
              <Step3DynamicSpecs
                selectedPhotos={selectedPhotos}
                selectedVideoUri={selectedVideoUri}
                title={title}
                selectedCategory={selectedCategory}
                selectedSubcategory={selectedSubcategory}
                location={location}
                seller={seller}
                selectedMusicTrack={selectedMusicTrack}
                onPostCreated={(newListing) => {
                  onPostCreated(newListing);
                }}
                onBack={() => {
                  triggerHaptic();
                  setStage(2);
                }}
                onClose={handleClose}
              />
            )}

            <CenteredConfirmDialog
              inline={true}
              visible={showDiscardDialog}
              title="Discard post?"
              message="If you leave now, your selected photos and details will be lost."
              iconName="trash-outline"
              iconColor="#EF4444"
              cancelText="Cancel"
              confirmText="Discard"
              isDestructive={true}
              onCancel={() => setShowDiscardDialog(false)}
              onConfirm={handleClose}
            />
          </>
        )}
      </View>
  );

  if (inline) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', zIndex: 400, elevation: 400 }]}>
        {flowBody}
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (showDiscardDialog) {
          setShowDiscardDialog(false);
        } else if (stage === 3) {
          triggerHaptic();
          setStage(2);
        } else {
          handleRequestExit();
        }
      }}
    >
      {flowBody}
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
});
