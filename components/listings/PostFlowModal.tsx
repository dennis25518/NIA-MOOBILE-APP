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
import { Step2QuickPostForm } from './Step2QuickPostForm';
import { CustomGalleryPicker } from './CustomGalleryPicker';
import { MediaPreviewScreen } from './MediaPreviewScreen';
import { MusicTrack } from '../../lib/media/musicService';
import { CreateStoryModal } from '../feed/CreateStoryModal';
import { StoryItem } from '../feed/StoryViewerModal';
import { CenteredConfirmDialog } from '../common/CenteredConfirmDialog';

interface PostFlowModalProps {
  visible: boolean;
  onClose: () => void;
  seller: any;
  onPostCreated: (newListing: any) => void;
  initialMode?: 'post' | 'video' | 'story';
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
  // Strictly isolated creation flow: 'post' (Photo Post) | 'video' (Video / Reel) | 'story' (24h Story)
  const mode: 'post' | 'video' | 'story' = initialMode;
  const mediaKind: 'photo' | 'video' = mode === 'video' ? 'video' : 'photo';
  const [storyMediaUri, setStoryMediaUri] = useState<string | null>(null);
  const [storyMediaType, setStoryMediaType] = useState<'image' | 'video'>('image');

  // Post Flow Stage: gallery -> preview -> details (or camera -> preview -> details)
  const [postStage, setPostStage] = useState<'gallery' | 'preview' | 'camera' | 'details'>('gallery');
  const [galleryAdditive, setGalleryAdditive] = useState(false);
  const [mediaOrigin, setMediaOrigin] = useState<'gallery' | 'camera'>('gallery');

  // Post Form State
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [selectedVideoUri, setSelectedVideoUri] = useState<string | null>(null);
  const [videoCoverUri, setVideoCoverUri] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<MainCategoryItem | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<SubcategoryItem | null>(null);
  const [location, setLocation] = useState<string>(seller?.location || '');
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<MusicTrack | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  const hasUnsavedPostWork =
    mode !== 'story' &&
    (selectedPhotos.length > 0 ||
      Boolean(selectedVideoUri) ||
      title.trim().length > 0 ||
      Boolean(selectedCategory) ||
      Boolean(selectedMusicTrack) ||
      postStage !== 'gallery');

  useEffect(() => {
    if (visible) {
      setPostStage('gallery');
      setGalleryAdditive(false);
      setMediaOrigin('gallery');
      setStoryMediaUri(null);
      setStoryMediaType('image');
      setSelectedPhotos([]);
      setSelectedVideoUri(null);
      setVideoCoverUri(null);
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
    setPostStage('gallery');
    setGalleryAdditive(false);
    setMediaOrigin('gallery');
    setStoryMediaUri(null);
    setStoryMediaType('image');
    setSelectedPhotos([]);
    setSelectedVideoUri(null);
    setVideoCoverUri(null);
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

  const handleProceedToPreview = () => {
    if (selectedPhotos.length === 0 && !selectedVideoUri) {
      Alert.alert('Media Required', 'Please take or pick at least one photo or short video of your product.');
      return;
    }
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setPostStage('preview');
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
              onNext={handleProceedToPreview}
              mode="story"
              onStoryMediaCaptured={(uri, mediaType) => {
                setStoryMediaType(mediaType || 'image');
                setStoryMediaUri(uri);
              }}
            />
          )
        ) : (
          <>
            {postStage === 'gallery' && (
              <CustomGalleryPicker
                visible={visible && postStage === 'gallery'}
                mediaFilter={mediaKind}
                existingPhotos={selectedPhotos}
                existingVideoUri={selectedVideoUri}
                additiveMode={galleryAdditive}
                onClose={handleRequestExit}
                onOpenCamera={() => {
                  triggerHaptic();
                  setGalleryAdditive(false);
                  setMediaOrigin('camera');
                  setPostStage('camera');
                }}
                onConfirmMedia={({ photos, videoUri, additive }) => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  if (mode === 'video' && videoUri) {
                    // Strictly separate Video Post: video only (cover banner managed separately)
                    setSelectedVideoUri(videoUri);
                    setVideoCoverUri((prev) =>
                      videoUri !== selectedVideoUri ? null : prev
                    );
                    setSelectedPhotos([]);
                  } else if (additive) {
                    setSelectedVideoUri(null);
                    setVideoCoverUri(null);
                    setSelectedPhotos((prev) => {
                      const merged = [...prev];
                      for (const p of photos) {
                        if (!merged.includes(p) && merged.length < 10) {
                          merged.push(p);
                        }
                      }
                      return merged;
                    });
                  } else {
                    setSelectedVideoUri(null);
                    setVideoCoverUri(null);
                    setSelectedPhotos(photos.slice(0, 10));
                  }
                  setGalleryAdditive(false);
                  setMediaOrigin('gallery');
                  setPostStage('preview');
                }}
              />
            )}

            {postStage === 'camera' && (
              <Step1MediaPicker
                selectedPhotos={selectedPhotos}
                setSelectedPhotos={setSelectedPhotos}
                selectedVideoUri={selectedVideoUri}
                setSelectedVideoUri={setSelectedVideoUri}
                onClose={handleRequestExit}
                lockedMediaKind={mediaKind}
                onOpenGallery={() => {
                  triggerHaptic();
                  setGalleryAdditive(false);
                  setMediaOrigin('gallery');
                  setPostStage('gallery');
                }}
                onNext={() => {
                  if (mode === 'video') {
                    setSelectedPhotos([]);
                  } else {
                    setSelectedVideoUri(null);
                  }
                  setMediaOrigin('camera');
                  handleProceedToPreview();
                }}
                mode="post"
              />
            )}

            {postStage === 'preview' && (
              <MediaPreviewScreen
                visible={visible && postStage === 'preview'}
                selectedPhotos={selectedPhotos}
                setSelectedPhotos={setSelectedPhotos}
                selectedVideoUri={selectedVideoUri}
                setSelectedVideoUri={setSelectedVideoUri}
                selectedMusicTrack={selectedMusicTrack}
                onSelectMusicTrack={setSelectedMusicTrack}
                allowAddPhotos={mode === 'post'}
                onBack={() => {
                  triggerHaptic();
                  setGalleryAdditive(false);
                  setPostStage(mediaOrigin);
                }}
                onAddMoreMedia={() => {
                  triggerHaptic();
                  setGalleryAdditive(true);
                  setPostStage('gallery');
                }}
                onNext={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
                  setPostStage('details');
                }}
              />
            )}

            {postStage === 'details' && (
              <Step2QuickPostForm
                selectedPhotos={selectedPhotos}
                selectedVideoUri={selectedVideoUri}
                videoCoverUri={videoCoverUri}
                onChangeVideoCoverUri={setVideoCoverUri}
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
                seller={seller}
                onBack={() => {
                  triggerHaptic();
                  setPostStage('preview');
                }}
                onCancel={handleCancelPost}
                onPostCreated={onPostCreated}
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
        } else if (postStage === 'details') {
          triggerHaptic();
          setPostStage('preview');
        } else if (postStage === 'preview') {
          triggerHaptic();
          setGalleryAdditive(false);
          setPostStage(mediaOrigin);
        } else if (postStage === 'camera') {
          triggerHaptic();
          setGalleryAdditive(false);
          setMediaOrigin('gallery');
          setPostStage('gallery');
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
