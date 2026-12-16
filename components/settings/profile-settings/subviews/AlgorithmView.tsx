import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Platform,
} from 'react-native';
import { Ionicons, FontAwesome5 } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SellerProfile } from '../../../../types/marketplace';
import { CANONICAL_CATEGORIES } from '../../../../lib/commerce/taxonomy';
import { supabase } from '../../../../lib/core/supabase';
import { useTheme, ThemeColors } from '../../../../lib/core/themeContext';

export const ALGORITHM_PREFS_STORAGE_KEY = '@nia_algorithm_preferences';

export interface AlgorithmPreferences {
  location: string;
  hub: string;
  street: string;
  strictLocationOnly: boolean;
  selectedSubcategories: string[];
  selectedCategoryIds: string[];
  updatedAt?: string;
}

interface AlgorithmViewProps {
  currentSeller?: SellerProfile | null;
  onPreferencesSaved?: (prefs: AlgorithmPreferences) => void;
  onSellerUpdated?: (updated: any) => void;
  currentStep?: number;
  onStepChange?: (step: number) => void;
  onSavedStateChange?: (hasSaved: boolean) => void;
  resetSignal?: number;
}

function extractInitialAlgorithmState(seller?: SellerProfile | null): {
  hub: string;
  street: string;
  fieldId: string;
  subcategories: string[];
  hasConfig: boolean;
} {
  const defaultField = CANONICAL_CATEGORIES[0]?.id || 'electronics_technology';
  const dbCat = (seller as any)?.algorithm_category;
  const dbSubcats = (seller as any)?.algorithm_subcategories;
  const dbLoc = (seller as any)?.algorithm_location;

  let hub = '';
  let street = '';
  let hasConfig = false;

  if (dbLoc) {
    const parts = String(dbLoc)
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      street = parts[0];
      hub = parts[1];
    } else if (parts[0]) {
      hub = parts[0];
    }
    if (hub) hasConfig = true;
  }

  const subcategories = Array.isArray(dbSubcats) ? dbSubcats : [];
  if (subcategories.length > 0) {
    hasConfig = true;
  }

  return {
    hub,
    street,
    fieldId: dbCat ? String(dbCat) : defaultField,
    subcategories,
    hasConfig,
  };
}

// Commercial Hubs in Dar es Salaam
const POPULAR_HUBS = [
  'Ukonga',
  'Kariakoo',
  'Sinza',
  'Kinondoni',
  'Mwenge',
  'Mbezi',
  'Posta',
  'Ilala',
  'Temeke',
  'Tabata',
  'Mikocheni',
  'Tegeta',
  'Ubungo',
  'Masaki',
  'Kigamboni',
  'Kimara',
  'Goba',
  'Mbagala',
];

// Street Level Neighborhoods per Hub
const HUB_STREETS: Record<string, string[]> = {
  Ukonga: ['Banana', 'Mongola Ndege', 'Mazizini', 'Mombasa', 'Kivule', 'Dampo'],
  Kariakoo: ['Kongo Street', 'Aggrey', 'Mchikichi', 'Swahili', 'Livingstone', 'Msimbazi'],
  Sinza: ['Sinza Mori', 'Sinza Palestina', 'Sinza Kijiweni', 'Sinza Afrikasana', 'Sinza Mapambano'],
  Kinondoni: ['Kinondoni B', 'Manyanya', 'Morocco', 'Studio', 'Ada Estate', 'Mwananyamala'],
  Mwenge: ['TRA Mwenge', 'Mpakani', 'LITA', 'Kariakoo Ndogo', 'Bus Terminal'],
  Mbezi: ['Mbezi Louis', 'Mbezi Beach', 'Africana', 'Salasala', 'Jogoo', 'Kawe Beach'],
  Posta: ['Samora Avenue', 'Azikiwe', 'Clock Tower', 'Kivukoni', 'Ohio Street'],
  Ilala: ['Boma', 'Amana', 'Sharif Shamba', 'Bungoni', 'Karume', 'Mchikichini'],
  Temeke: ['Chang\'ombe', 'Duce', 'Mwembe Yanga', 'Tazara', 'Wailes', 'Keko'],
  Tabata: ['Tabata Bima', 'Segerea', 'Kinyerezi', 'Kisukuru', 'Chama', 'Liwiti'],
  Mikocheni: ['Mikocheni A', 'Mikocheni B', 'Regent Estate', 'Kawe', 'Coca Cola'],
  Tegeta: ['Tegeta Kibaoni', 'Wazo Hill', 'Namanga', 'Skanska', 'Mivumoni'],
  Ubungo: ['Ubungo Maji', 'Kibo Complex', 'Rivera', 'Msewe', 'Chuo Kikuu'],
  Masaki: ['Toure Drive', 'Haile Selassie', 'Slipway', 'Chole Road', 'Kahama'],
  Kigamboni: ['Ferry', 'Tuangoma', 'Kimbiji', 'Kibada', 'Geza Ulole'],
  Kimara: ['Kimara Mwisho', 'Kimara Korogwe', 'Kimara Baruti', 'Stop Over'],
  Goba: ['Goba Center', 'Kulata', 'Matosa', 'Kinzudi'],
  Mbagala: ['Mbagala Rangi Tatu', 'Mbagala Zakhem', 'Charambe', 'Kizuiani'],
};

// Guaranteed Single-Word Field Names
const SINGLE_WORD_CATEGORIES: Record<string, string> = {
  electronics_technology: 'Electronics',
  vehicles: 'Vehicles',
  home_furniture: 'Homes',
  property: 'Property',
  fashion: 'Fashion',
  beauty_personal_care: 'Beauty',
  commercial_equipment: 'Business',
  repair_construction: 'Building',
  services: 'Services',
  food_agriculture: 'Agriculture',
  animals_pets: 'Animals',
  leisure_activities: 'Sports',
  babies_kids: 'Babies',
  jobs_careers: 'Jobs',
};

const getCleanFieldName = (cat: { id: string; label: string }): string => {
  if (SINGLE_WORD_CATEGORIES[cat.id]) {
    return SINGLE_WORD_CATEGORIES[cat.id];
  }
  const firstWord = cat.label.split(/[,&\s/]+/)[0].trim();
  return firstWord || 'Other';
};

export const AlgorithmView: React.FC<AlgorithmViewProps> = ({
  currentSeller,
  onPreferencesSaved,
  onSellerUpdated,
  currentStep: controlledStep,
  onStepChange,
  onSavedStateChange,
  resetSignal = 0,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const initialSaved = useMemo(
    () => extractInitialAlgorithmState(currentSeller),
    [currentSeller]
  );
  // Steps: 0 = Overview / Explainer, 1 = Location, 2 = Items of interest
  const [internalStep, setInternalStep] = useState<number>(0);
  const currentStep = controlledStep !== undefined ? controlledStep : internalStep;
  const setCurrentStep = (next: number) => {
    if (onStepChange) {
      onStepChange(next);
    } else {
      setInternalStep(next);
    }
  };

  // Step 1: Location selections
  const [selectedHub, setSelectedHub] = useState<string>(initialSaved.hub);
  const [selectedStreet, setSelectedStreet] = useState<string>(initialSaved.street);
  const [locationSearch, setLocationSearch] = useState<string>('');

  // Step 2: Field & Items selections
  const [activeFieldId, setActiveFieldId] = useState<string>(initialSaved.fieldId);
  const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>(
    initialSaved.subcategories
  );
  const [itemSearch, setItemSearch] = useState<string>('');

  const [hasSavedConfig, setHasSavedConfig] = useState<boolean>(initialSaved.hasConfig);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const lastResetSignalRef = useRef<number>(resetSignal);
  const savedSnapshotRef = useRef({
    hub: initialSaved.hub,
    street: initialSaved.street,
    fieldId: initialSaved.fieldId,
    subcategories: initialSaved.subcategories,
  });

  useEffect(() => {
    onSavedStateChange?.(hasSavedConfig);
  }, [hasSavedConfig, onSavedStateChange]);

  useEffect(() => {
    if (currentStep === 0 && hasSavedConfig && !isSaved) {
      const snap = savedSnapshotRef.current;
      setSelectedHub(snap.hub);
      setSelectedStreet(snap.street);
      setActiveFieldId(snap.fieldId);
      setSelectedSubcategories(snap.subcategories);
      setLocationSearch('');
      setItemSearch('');
    }
  }, [currentStep, hasSavedConfig, isSaved]);

  const groupedInterests = useMemo(() => {
    const groups: Array<{ categoryName: string; items: string[] }> = [];
    const byCategory = new Map<string, string[]>();

    for (const label of selectedSubcategories) {
      const matchedCat = CANONICAL_CATEGORIES.find((c) =>
        c.subcategories.some((s) => s.label === label)
      );
      const groupName = matchedCat
        ? getCleanFieldName(matchedCat)
        : getCleanFieldName(
            CANONICAL_CATEGORIES.find((c) => c.id === activeFieldId) ||
              CANONICAL_CATEGORIES[0]
          );
      const existing = byCategory.get(groupName);
      if (existing) {
        existing.push(label);
      } else {
        byCategory.set(groupName, [label]);
      }
    }

    byCategory.forEach((items, categoryName) => {
      groups.push({ categoryName, items });
    });

    if (groups.length === 0) {
      const fallbackCat =
        CANONICAL_CATEGORIES.find((c) => c.id === activeFieldId) ||
        CANONICAL_CATEGORIES[0];
      if (fallbackCat) {
        groups.push({
          categoryName: getCleanFieldName(fallbackCat),
          items: [],
        });
      }
    }

    return groups;
  }, [selectedSubcategories, activeFieldId]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(style);
  };

  // Load existing saved configuration from Supabase sellers record first, then per-user cache
  useEffect(() => {
    const loadPreferences = async () => {
      try {
        const dbCat = (currentSeller as any)?.algorithm_category;
        const dbSubcats = (currentSeller as any)?.algorithm_subcategories;
        const dbLoc = (currentSeller as any)?.algorithm_location;

        if (dbLoc || (Array.isArray(dbSubcats) && dbSubcats.length > 0) || dbCat) {
          let nextHub = savedSnapshotRef.current.hub;
          let nextStreet = savedSnapshotRef.current.street;
          let nextField = savedSnapshotRef.current.fieldId;
          let nextSubcats = savedSnapshotRef.current.subcategories;

          if (dbLoc) {
            const parts = String(dbLoc).split(',').map((p) => p.trim()).filter(Boolean);
            if (parts.length >= 2) {
              nextStreet = parts[0];
              nextHub = parts[1];
            } else if (parts[0]) {
              nextHub = parts[0];
              nextStreet = '';
            }
            setSelectedStreet(nextStreet);
            setSelectedHub(nextHub);
            setHasSavedConfig(true);
          }
          if (dbCat) {
            nextField = String(dbCat);
            setActiveFieldId(nextField);
          }
          if (Array.isArray(dbSubcats) && dbSubcats.length > 0) {
            nextSubcats = dbSubcats;
            setSelectedSubcategories(nextSubcats);
            setHasSavedConfig(true);
          }
          savedSnapshotRef.current = {
            hub: nextHub,
            street: nextStreet,
            fieldId: nextField,
            subcategories: nextSubcats,
          };
          return;
        }

        const storageKey = currentSeller?.id
          ? `${ALGORITHM_PREFS_STORAGE_KEY}_${currentSeller.id}`
          : ALGORITHM_PREFS_STORAGE_KEY;
        const stored = await AsyncStorage.getItem(storageKey);
        if (stored) {
          const parsed: AlgorithmPreferences = JSON.parse(stored);
          let nextHub = '';
          let nextStreet = '';
          let nextField = activeFieldId;
          let nextSubcats: string[] = [];

          if (parsed.hub) {
            nextHub = parsed.hub;
            setSelectedHub(nextHub);
            setHasSavedConfig(true);
          }
          if (parsed.street) {
            nextStreet = parsed.street;
            setSelectedStreet(nextStreet);
          }
          if (Array.isArray(parsed.selectedCategoryIds) && parsed.selectedCategoryIds[0]) {
            nextField = parsed.selectedCategoryIds[0];
            setActiveFieldId(nextField);
          }
          if (Array.isArray(parsed.selectedSubcategories) && parsed.selectedSubcategories.length > 0) {
            nextSubcats = parsed.selectedSubcategories;
            setSelectedSubcategories(nextSubcats);
            setHasSavedConfig(true);
          }
          savedSnapshotRef.current = {
            hub: nextHub,
            street: nextStreet,
            fieldId: nextField,
            subcategories: nextSubcats,
          };
        }
      } catch (err) {
        console.warn('Failed to load algorithm preferences:', err);
      }
    };

    loadPreferences();
  }, [
    currentSeller?.id,
    (currentSeller as any)?.algorithm_category,
    (currentSeller as any)?.algorithm_location,
    (currentSeller as any)?.algorithm_subcategories,
  ]);

  // Filter hubs based on location search
  const filteredHubs = useMemo(() => {
    const q = locationSearch.trim().toLowerCase();
    if (!q) return POPULAR_HUBS;
    return POPULAR_HUBS.filter((h) => h.toLowerCase().includes(q));
  }, [locationSearch]);

  // Street level options for active hub or matching search
  const streetsForHub = useMemo(() => {
    const q = locationSearch.trim().toLowerCase();
    const list = selectedHub ? HUB_STREETS[selectedHub] || [] : [];
    if (!q) return list;
    return list.filter((s) => s.toLowerCase().includes(q));
  }, [selectedHub, locationSearch]);

  // Active Category Object
  const activeCategory = useMemo(() => {
    return CANONICAL_CATEGORIES.find((c) => c.id === activeFieldId) || CANONICAL_CATEGORIES[0];
  }, [activeFieldId]);

  // Filter items in active field based on itemSearch
  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return activeCategory.subcategories;
    return activeCategory.subcategories.filter((s) => s.label.toLowerCase().includes(q));
  }, [activeCategory, itemSearch]);

  // Count how many items are selected for a specific field
  const getFieldSelectedCount = (catId: string) => {
    const cat = CANONICAL_CATEGORIES.find((c) => c.id === catId);
    if (!cat) return 0;
    const labels = new Set(cat.subcategories.map((s) => s.label));
    return selectedSubcategories.filter((s) => labels.has(s)).length;
  };

  // Handle Hub Tap
  const handleSelectHub = (hub: string) => {
    triggerHaptic();
    setSelectedHub(hub);
    setSelectedStreet('');
  };

  // Handle Street Tap
  const handleSelectStreet = (street: string) => {
    triggerHaptic();
    setSelectedStreet((prev) => (prev === street ? '' : street));
  };

  // Handle Field Tap
  const handleSelectField = (fieldId: string) => {
    triggerHaptic();
    setActiveFieldId(fieldId);
  };

  // Handle Subcategory / Item Tap
  const handleToggleSubcategory = (subcatLabel: string) => {
    triggerHaptic();
    setSelectedSubcategories((prev) =>
      prev.includes(subcatLabel) ? prev.filter((s) => s !== subcatLabel) : [...prev, subcatLabel]
    );
  };

  // Save Preferences (Synced to Supabase public.sellers + per-user cache)
  const handleSave = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);

    const finalLocation = selectedStreet
      ? `${selectedStreet}, ${selectedHub}`
      : selectedHub || 'Dar es Salaam';

    const prefs: AlgorithmPreferences = {
      location: finalLocation,
      hub: selectedHub,
      street: selectedStreet,
      strictLocationOnly: true,
      selectedSubcategories,
      selectedCategoryIds: [activeFieldId],
      updatedAt: new Date().toISOString(),
    };

    try {
      if (currentSeller?.id) {
        const { error } = await supabase
          .from('sellers')
          .update({
            algorithm_category: activeFieldId || null,
            algorithm_subcategories: selectedSubcategories,
            algorithm_location: finalLocation,
            algorithm_strict_location: true,
            updated_at: new Date().toISOString(),
          })
          .eq('id', currentSeller.id);

        if (error) {
          console.warn('Supabase algorithm save warning:', error.message);
        }
      }

      const storageKey = currentSeller?.id
        ? `${ALGORITHM_PREFS_STORAGE_KEY}_${currentSeller.id}`
        : ALGORITHM_PREFS_STORAGE_KEY;
      await AsyncStorage.setItem(storageKey, JSON.stringify(prefs));
      savedSnapshotRef.current = {
        hub: selectedHub,
        street: selectedStreet,
        fieldId: activeFieldId,
        subcategories: [...selectedSubcategories],
      };
      setHasSavedConfig(true);
      setIsSaved(true);

      onSellerUpdated?.({
        algorithm_category: activeFieldId || null,
        algorithm_subcategories: selectedSubcategories,
        algorithm_location: finalLocation,
        algorithm_strict_location: true,
      });

      if (onPreferencesSaved) {
        onPreferencesSaved(prefs);
      }

      setTimeout(() => {
        setIsSaved(false);
        setCurrentStep(0);
      }, 1000);
    } catch (err) {
      console.warn('Could not save algorithm preferences:', err);
    }
  };

  // Reset/Clear Algorithm for User (Synced to Supabase public.sellers)
  const handleClearAlgorithm = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (currentSeller?.id) {
        await supabase
          .from('sellers')
          .update({
            algorithm_category: null,
            algorithm_subcategories: [],
            algorithm_location: null,
            algorithm_strict_location: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', currentSeller.id);
      }

      const storageKey = currentSeller?.id
        ? `${ALGORITHM_PREFS_STORAGE_KEY}_${currentSeller.id}`
        : ALGORITHM_PREFS_STORAGE_KEY;
      await AsyncStorage.removeItem(storageKey);
      setSelectedHub('');
      setSelectedStreet('');
      setSelectedSubcategories([]);
      savedSnapshotRef.current = {
        hub: '',
        street: '',
        fieldId: CANONICAL_CATEGORIES[0]?.id || 'electronics_technology',
        subcategories: [],
      };
      setHasSavedConfig(false);
      onSellerUpdated?.({
        algorithm_category: null,
        algorithm_subcategories: [],
        algorithm_location: null,
        algorithm_strict_location: false,
      });
      if (onPreferencesSaved) {
        onPreferencesSaved({
          location: '',
          hub: '',
          street: '',
          strictLocationOnly: false,
          selectedSubcategories: [],
          selectedCategoryIds: [],
        });
      }
    } catch {}
  };

  useEffect(() => {
    if (resetSignal > lastResetSignalRef.current) {
      lastResetSignalRef.current = resetSignal;
      void handleClearAlgorithm();
    }
  }, [resetSignal]);

  // =========================================================================
  // STEP 0: ACTIVE OVERVIEW (Returning Users) OR FIRST-TIME EXPLAINER
  // =========================================================================
  if (currentStep === 0 && hasSavedConfig) {
    return (
      <View style={styles.container}>
        {/* Location Section (No Card Borders, Full Left-to-Right Rows) */}
        <View style={styles.overviewSection}>
          <View style={styles.overviewSectionHeader}>
            <View style={styles.overviewLabelGroup}>
              <Ionicons name="location" size={18} color={colors.textPrimary} />
              <Text style={styles.overviewSectionLabel}>Location</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                triggerHaptic();
                setCurrentStep(1);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.65}
            >
              <Text style={styles.editLinkText}>Edit</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.overviewRow}>
            <Text style={styles.overviewRowLabel}>Commercial Hub</Text>
            <Text style={styles.overviewRowValue} numberOfLines={1}>
              {selectedHub || 'Any hub'}
            </Text>
          </View>

          <View style={styles.rowDivider} />

          <View style={styles.overviewRow}>
            <Text style={styles.overviewRowLabel}>Street Level</Text>
            <Text style={styles.overviewRowValue} numberOfLines={1}>
              {selectedStreet || 'All streets'}
            </Text>
          </View>
        </View>

        <View style={styles.sectionDivider} />

        {/* Interests Section (No Outer Border, Clear Separation Between Main & Subcategories) */}
        <View style={styles.overviewSection}>
          <View style={styles.overviewSectionHeader}>
            <View style={styles.overviewLabelGroup}>
              <Ionicons name="grid" size={18} color={colors.textPrimary} />
              <Text style={styles.overviewSectionLabel}>Interests</Text>
              {selectedSubcategories.length > 0 && (
                <Text style={styles.overviewCountText}>
                  {selectedSubcategories.length}
                </Text>
              )}
            </View>
            <TouchableOpacity
              onPress={() => {
                triggerHaptic();
                setCurrentStep(2);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.65}
            >
              <Text style={styles.editLinkText}>Edit</Text>
            </TouchableOpacity>
          </View>

          {groupedInterests.map((group, idx) => (
            <View
              key={group.categoryName}
              style={idx > 0 ? styles.interestGroupSpaced : undefined}
            >
              {idx > 0 && <View style={[styles.rowDivider, { marginBottom: 14 }]} />}

              <View style={styles.overviewRow}>
                <Text style={styles.overviewRowLabel}>Main Category</Text>
                <Text style={styles.overviewRowValue}>{group.categoryName}</Text>
              </View>

              <View style={styles.subcategoriesBlock}>
                <Text style={styles.subcategoriesHeading}>Subcategories</Text>
                {group.items.length > 0 ? (
                  <View style={styles.overviewChipsWrap}>
                    {group.items.map((label) => (
                      <View key={label} style={styles.overviewChip}>
                        <Text style={styles.overviewChipText}>{label}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.overviewEmptyText}>All items</Text>
                )}
              </View>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (currentStep === 0) {
    return (
      <View style={styles.container}>
        {/* Top-Center Brain Hero Section */}
        <View style={styles.heroLandingWrap}>
          <View style={styles.heroBrainIconWrap}>
            <FontAwesome5 name="brain" size={54} color={colors.textPrimary} />
          </View>

          <Text style={styles.heroLandingTitle}>Set your algorithm</Text>
          <Text style={styles.heroLandingSub}>
            Personalize your Nia feed so you only see listings in your preferred commercial hub and exact categories of interest.
          </Text>
        </View>

        {/* Why Set Algorithm Card (3 Points with Pure Black Icons) */}
        <View style={styles.whyCard}>
          <Text style={styles.whyCardTitle}>Why Set Algorithm?</Text>

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="location-outline" size={22} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>Local Hub Precision</Text>
              <Text style={styles.benefitDesc}>
                Prioritize products available right in your chosen commercial hub and street without traveling far.
              </Text>
            </View>
          </View>

          <View style={styles.benefitDivider} />

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="grid-outline" size={22} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>Tailored Category Feed</Text>
              <Text style={styles.benefitDesc}>
                Filter out unrelated noise and surface only the exact product fields and items you actually care about.
              </Text>
            </View>
          </View>

          <View style={styles.benefitDivider} />

          <View style={styles.benefitItem}>
            <View style={styles.benefitIconWrap}>
              <Ionicons name="sparkles-outline" size={22} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.benefitTitle}>Smarter Discovery</Text>
              <Text style={styles.benefitDesc}>
                Nia AI adapts your feed in real time to deliver fresher, higher-relevance matches every time you open the app.
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.landingContinueBtn}
          onPress={() => {
            triggerHaptic();
            setCurrentStep(1);
          }}
          activeOpacity={0.88}
        >
          <Text style={styles.landingContinueBtnText}>Continue</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // =========================================================================
  // STEP 1: SELECT YOUR LOCATION
  // =========================================================================
  if (currentStep === 1) {
    return (
      <View style={styles.container}>
        {/* Step Heading */}
        <Text style={styles.pageHeading}>Select your location</Text>

        {/* Search Bar ALWAYS Stays Up Just Below the Heading */}
        <View style={styles.searchBarWrap}>
          <Ionicons name="search" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search location or street..."
            placeholderTextColor="#94A3B8"
            value={locationSearch}
            onChangeText={setLocationSearch}
          />
          {locationSearch.length > 0 && (
            <TouchableOpacity onPress={() => setLocationSearch('')}>
              <Ionicons name="close-circle" size={16} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>

        {/* Section 1: Commercial Hubs Header */}
        <Text style={styles.sectionHeader}>Commercial Hubs</Text>

        {/* Hub Section (Wrapped Pills) */}
        <View style={styles.pillsWrap}>
          {filteredHubs.map((hub) => {
            const isSelected = selectedHub.toLowerCase() === hub.toLowerCase();
            return (
              <TouchableOpacity
                key={hub}
                style={[styles.pill, isSelected && styles.pillActive]}
                onPress={() => handleSelectHub(hub)}
                activeOpacity={0.75}
              >
                {isSelected && (
                  <Ionicons name="checkmark" size={12} color={colors.primaryText} style={{ marginRight: 4 }} />
                )}
                <Text style={[styles.pillText, isSelected && styles.pillTextActive]}>
                  {hub}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Section 2: Street Level Header */}
        <Text style={styles.sectionHeader}>Street Level</Text>

        {/* Street Level Pills */}
        <View style={styles.pillsWrap}>
          {streetsForHub.length > 0 ? (
            streetsForHub.map((street) => {
              const isSelected = selectedStreet.toLowerCase() === street.toLowerCase();
              return (
                <TouchableOpacity
                  key={street}
                  style={[styles.pill, isSelected && styles.pillActive]}
                  onPress={() => handleSelectStreet(street)}
                  activeOpacity={0.75}
                >
                  {isSelected && (
                    <Ionicons name="checkmark" size={12} color={colors.primaryText} style={{ marginRight: 4 }} />
                  )}
                  <Text style={[styles.pillText, isSelected && styles.pillTextActive]}>
                    {street}
                  </Text>
                </TouchableOpacity>
              );
            })
          ) : (
            <Text style={styles.emptyNote}>
              {selectedHub
                ? 'No street presets for this area. Select a hub above.'
                : 'Select a hub above to see street level areas.'}
            </Text>
          )}
        </View>

        {/* Centered Save (when editing Location only) or Continue (first-time setup) */}
        <View style={styles.singleActionWrap}>
          {hasSavedConfig ? (
            <TouchableOpacity
              style={[
                styles.centeredPrimaryBtn,
                !selectedHub && styles.primaryBtnDisabled,
                isSaved && styles.primaryBtnSuccess,
              ]}
              disabled={!selectedHub || isSaved}
              onPress={() => void handleSave()}
              activeOpacity={0.88}
            >
              <Text style={styles.primaryBtnText}>{isSaved ? 'Saved' : 'Save'}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.centeredPrimaryBtn, !selectedHub && styles.primaryBtnDisabled]}
              disabled={!selectedHub}
              onPress={() => {
                triggerHaptic();
                setCurrentStep(2);
              }}
              activeOpacity={0.88}
            >
              <Text style={styles.primaryBtnText}>Continue</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  // =========================================================================
  // STEP 2: ITEMS OF INTEREST (FIELD + ITEMS)
  // =========================================================================
  return (
    <View style={styles.container}>
      {/* Step Heading */}
      <Text style={styles.pageHeading}>Items of interest</Text>

      {/* Search Bar Right Below the Heading */}
      <View style={styles.searchBarWrap}>
        <Ionicons name="search" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search items..."
          placeholderTextColor="#94A3B8"
          value={itemSearch}
          onChangeText={setItemSearch}
        />
        {itemSearch.length > 0 && (
          <TouchableOpacity onPress={() => setItemSearch('')}>
            <Ionicons name="close-circle" size={16} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>

      {/* Section 1: Field Header */}
      <Text style={styles.sectionHeader}>Field</Text>

      {/* All Category/Field Pills Layout (Wrapped, NOT Horizontal) */}
      <View style={styles.pillsWrap}>
        {CANONICAL_CATEGORIES.map((cat) => {
          const shortName = getCleanFieldName(cat);
          const isSelected = activeFieldId === cat.id;
          const selectedCount = getFieldSelectedCount(cat.id);

          return (
            <TouchableOpacity
              key={cat.id}
              style={[styles.pill, isSelected && styles.pillActive]}
              onPress={() => handleSelectField(cat.id)}
              activeOpacity={0.75}
            >
              {isSelected && (
                <Ionicons name="checkmark" size={12} color={colors.primaryText} style={{ marginRight: 4 }} />
              )}
              <Text style={[styles.pillText, isSelected && styles.pillTextActive]}>
                {shortName}
              </Text>
              {selectedCount > 0 && (
                <View style={[styles.badgeWrap, isSelected && styles.badgeWrapActive]}>
                  <Text style={[styles.badgeText, isSelected && styles.badgeTextActive]}>
                    {selectedCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Section 2: Items Header */}
      <Text style={styles.sectionHeader}>Items</Text>

      {/* Subcategory Pills for Active Field (e.g. for Electronics: Laptops, Desktops, Phones...) */}
      <View style={styles.pillsWrap}>
        {filteredItems.map((subcat) => {
          const isSelected = selectedSubcategories.includes(subcat.label);
          return (
            <TouchableOpacity
              key={subcat.id}
              style={[styles.pill, isSelected && styles.pillActive]}
              onPress={() => handleToggleSubcategory(subcat.label)}
              activeOpacity={0.75}
            >
              {isSelected && (
                <Ionicons name="checkmark" size={12} color={colors.primaryText} style={{ marginRight: 4 }} />
              )}
              <Text style={[styles.pillText, isSelected && styles.pillTextActive]}>
                {subcat.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Centered Save Button (Top header arrow handles going back) */}
      <View style={styles.singleActionWrap}>
        <TouchableOpacity
          style={[styles.centeredPrimaryBtn, isSaved && styles.primaryBtnSuccess]}
          onPress={handleSave}
          activeOpacity={0.88}
        >
          <Text style={styles.primaryBtnText}>{isSaved ? 'Saved' : 'Save'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    paddingHorizontal: 2,
    paddingBottom: 40,
  },

  /* Welcome / Landing Screen (Matches VerificationView) */
  heroLandingWrap: {
    alignItems: 'center',
    paddingTop: 14,
    paddingBottom: 22,
    paddingHorizontal: 10,
  },
  heroBrainIconWrap: {
    marginBottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroLandingTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 8,
  },
  heroLandingSub: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  whyCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    marginBottom: 18,
  },
  whyCardTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 14,
    letterSpacing: -0.2,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
  },
  benefitIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    marginTop: 1,
  },
  benefitTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 3,
  },
  benefitDesc: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  benefitDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 10,
  },
  landingContinueBtn: {
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  landingContinueBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.primaryText,
    letterSpacing: 0.2,
  },
  singleActionWrap: {
    marginTop: 28,
    alignItems: 'center',
  },
  centeredPrimaryBtn: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Page Heading */
  pageHeading: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 12,
  },

  /* Search Bar */
  searchBarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '500',
  },

  /* Section Header (Commercial Hubs, Street Level, Field, Items) */
  sectionHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 14,
    marginBottom: 10,
    letterSpacing: -0.2,
  },

  /* Pills Layout */
  pillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: {
    backgroundColor: colors.primaryBg,
    borderColor: colors.primaryBg,
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  pillTextActive: {
    color: colors.primaryText,
  },

  /* Badge Wrap for Field Pills */
  badgeWrap: {
    marginLeft: 6,
    width: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeWrapActive: {
    backgroundColor: colors.primaryText,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  badgeTextActive: {
    color: colors.primaryBg,
  },

  emptyNote: {
    fontSize: 12,
    color: colors.textMuted,
    paddingVertical: 4,
  },

  /* Explainer Card (Step 0) */
  explainerCard: {
    backgroundColor: colors.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    marginBottom: 16,
  },
  sparkleBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: colors.iconBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  explainerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  explainerBody: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
  bulletList: {
    gap: 10,
  },
  bulletItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bulletText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
    flex: 1,
  },

  /* Saved Setup Summary */
  savedCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 16,
  },
  savedCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#16A34A',
    marginRight: 6,
  },
  overviewSection: {
    paddingVertical: 4,
  },
  overviewSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  overviewLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  overviewSectionLabel: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  overviewCountText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
  },
  editLinkText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  overviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  overviewRowLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  overviewRowValue: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'right',
    marginLeft: 16,
    flexShrink: 1,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 22,
  },
  interestGroupSpaced: {
    marginTop: 22,
  },
  subcategoriesBlock: {
    marginTop: 18,
  },
  subcategoriesHeading: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 12,
  },
  overviewChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  overviewChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  overviewChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  overviewEmptyText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  savedCardTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textPrimary,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  clearLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  savedCardText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  boldText: {
    fontWeight: '700',
    color: colors.textPrimary,
  },

  /* Navigation Buttons */
  navRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 26,
  },
  backBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBg,
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  primaryBtn: {
    height: 48,
    backgroundColor: colors.primaryBg,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.4,
  },
  primaryBtnSuccess: {
    backgroundColor: '#16A34A',
  },
  primaryBtnText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '700',
  },
});
