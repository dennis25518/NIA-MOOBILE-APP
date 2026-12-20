import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CANONICAL_CATEGORIES,
  MainCategoryItem,
  SubcategoryItem,
} from './taxonomy';

export interface CategorySuggestion {
  category: MainCategoryItem;
  subcategory: SubcategoryItem;
}

const LAST_CATEGORY_STORAGE_KEY = '@nia_last_post_category_v1';

const KEYWORD_RULES: Array<{ keywords: string[]; subcategoryId: string }> = [
  {
    subcategoryId: 'mobile_phones',
    keywords: [
      'iphone', 'samsung', 'galaxy', 'tecno', 'infinix', 'redmi', 'xiaomi',
      'pixel', 'oppo', 'vivo', 'itel', 'nokia', 'huawei', 'oneplus', 'realme',
      'phone', 'smartphone', 'simu',
    ],
  },
  {
    subcategoryId: 'laptops',
    keywords: ['macbook', 'laptop', 'thinkpad', 'elitebook', 'probook', 'pavilion', 'lenovo', 'dell', 'hp', 'asus', 'acer'],
  },
  {
    subcategoryId: 'tablets',
    keywords: ['ipad', 'tablet', 'tab'],
  },
  {
    subcategoryId: 'smartwatches',
    keywords: ['smartwatch', 'apple watch', 'galaxy watch', 'amazfit', 'band'],
  },
  {
    subcategoryId: 'audio_speakers',
    keywords: ['airpods', 'jbl', 'speaker', 'headphone', 'earbuds', 'earpods', 'soundbar', 'subwoofer', 'woofer', 'spika'],
  },
  {
    subcategoryId: 'phone_accessories',
    keywords: ['charger', 'powerbank', 'power bank', 'magsafe', 'screen protector', 'phone case'],
  },
  {
    subcategoryId: 'televisions',
    keywords: ['smart tv', 'television', 'hisense', 'lg', 'sony', 'tcl', 'qled', 'oled', 'tv', 'runinga'],
  },
  {
    subcategoryId: 'cameras_photography',
    keywords: ['canon', 'nikon', 'camera', 'gopro', 'gimbal', 'tripod', 'lens'],
  },
  {
    subcategoryId: 'gaming_consoles',
    keywords: ['ps5', 'ps4', 'playstation', 'xbox', 'nintendo', 'console', 'joystick', 'controller'],
  },
  {
    subcategoryId: 'cars',
    keywords: [
      'toyota', 'harrier', 'ist', 'vitz', 'rav4', 'prado', 'hilux', 'land cruiser',
      'alphard', 'noah', 'crown', 'bmw', 'mercedes', 'benz', 'subaru', 'honda',
      'nissan', 'mazda', 'suzuki', 'ford', 'mitsubishi', 'audi', 'car', 'gari',
    ],
  },
  {
    subcategoryId: 'motorcycles_scooters',
    keywords: ['pikipiki', 'motorcycle', 'boxer', 'scooter', 'yamaha', 'boda', 'motorbike'],
  },
  {
    subcategoryId: 'three_wheelers',
    keywords: ['bajaj', 'bajaji', 'tvs king', 'three wheeler', 'tuk'],
  },
  {
    subcategoryId: 'tyres_wheels',
    keywords: ['tyre', 'tire', 'rim', 'wheel', 'matairi'],
  },
  {
    subcategoryId: 'sofas_living_room',
    keywords: ['sofa', 'couch', 'seater', 'l-shape', 'recliner', 'coffee table'],
  },
  {
    subcategoryId: 'beds_mattresses',
    keywords: ['bed', 'mattress', 'godoro', 'kitanda', 'orthopedic'],
  },
  {
    subcategoryId: 'wardrobes_storage',
    keywords: ['wardrobe', 'kabati', 'closet', 'shelf', 'cabinet'],
  },
  {
    subcategoryId: 'refrigerators_freezers',
    keywords: ['fridge', 'freezer', 'friji', 'refrigerator'],
  },
  {
    subcategoryId: 'washing_machines',
    keywords: ['washing machine', 'washer', 'dryer'],
  },
  {
    subcategoryId: 'cookers_ovens',
    keywords: ['cooker', 'oven', 'gas stove', 'jiko'],
  },
  {
    subcategoryId: 'air_conditioners',
    keywords: ['air conditioner', 'ac', 'split unit', 'kiyoyozi'],
  },
  {
    subcategoryId: 'apartments_for_rent',
    keywords: ['apartment', 'flat', 'studio apartment', 'furnished'],
  },
  {
    subcategoryId: 'houses_for_rent',
    keywords: ['house for rent', 'nyumba ya kupanga', 'kupanga'],
  },
  {
    subcategoryId: 'houses_for_sale',
    keywords: ['house for sale', 'nyumba inauzwa', 'villa', 'bungalow'],
  },
  {
    subcategoryId: 'rooms_for_rent',
    keywords: ['room', 'chumba', 'vyumba', 'self contained'],
  },
  {
    subcategoryId: 'land_plots',
    keywords: ['plot', 'kiwanja', 'shamba', 'acre', 'land', 'sqm'],
  },
  {
    subcategoryId: 'shops_business_premises',
    keywords: ['fremu', 'frame', 'shop space', 'duka'],
  },
  {
    subcategoryId: 'mens_shoes',
    keywords: ['jordan', 'nike', 'adidas', 'yeezy', 'sneaker', 'timberland', 'loafer', 'boot', 'shoe', 'viatu'],
  },
  {
    subcategoryId: 'womens_shoes',
    keywords: ['heels', 'sandals', 'flats', 'wedges', 'womens shoes'],
  },
  {
    subcategoryId: 'womens_clothing',
    keywords: ['dress', 'abaya', 'kitenge', 'skirt', 'blouse', 'gown'],
  },
  {
    subcategoryId: 'mens_clothing',
    keywords: ['shirt', 't-shirt', 'jeans', 'trouser', 'suit', 'hoodie', 'jacket', 'polo', 'jersey'],
  },
  {
    subcategoryId: 'bags_handbags',
    keywords: ['bag', 'handbag', 'backpack', 'tote', 'purse', 'luggage'],
  },
  {
    subcategoryId: 'perfumes_fragrances',
    keywords: ['perfume', 'fragrance', 'cologne', 'oud', 'body mist', 'spray'],
  },
  {
    subcategoryId: 'wigs_hair_extensions',
    keywords: ['wig', 'hair', 'braids', 'weave', 'lace front', 'closure'],
  },
  {
    subcategoryId: 'skincare',
    keywords: ['skincare', 'serum', 'lotion', 'cream', 'cleanser', 'sunscreen'],
  },
  {
    subcategoryId: 'watches',
    keywords: ['rolex', 'casio', 'seiko', 'watch', 'chronograph'],
  },
  {
    subcategoryId: 'gym_fitness_equipment',
    keywords: ['dumbbell', 'treadmill', 'gym', 'barbell', 'weights', 'bench'],
  },
];

let cachedFlatList: CategorySuggestion[] | null = null;
const subcategoryIndex = new Map<string, CategorySuggestion>();

export function flattenAllSubcategories(): CategorySuggestion[] {
  if (cachedFlatList) return cachedFlatList;
  const all: CategorySuggestion[] = [];
  for (const category of CANONICAL_CATEGORIES) {
    for (const subcategory of category.subcategories) {
      const entry = { category, subcategory };
      all.push(entry);
      subcategoryIndex.set(subcategory.id, entry);
    }
  }
  cachedFlatList = all;
  return all;
}

export function findCategoryByIds(
  categoryId?: string | null,
  subcategoryId?: string | null
): CategorySuggestion | null {
  flattenAllSubcategories();
  if (subcategoryId && subcategoryIndex.has(subcategoryId)) {
    return subcategoryIndex.get(subcategoryId)!;
  }
  if (categoryId) {
    const cat = CANONICAL_CATEGORIES.find((c) => c.id === categoryId);
    if (cat && cat.subcategories[0]) {
      return { category: cat, subcategory: cat.subcategories[0] };
    }
  }
  return null;
}

/**
 * Searches all subcategories using English labels and hidden Swahili aliases,
 * returning only English UI items prioritized by label relevance.
 */
export function searchSubcategories(query: string): CategorySuggestion[] {
  const all = flattenAllSubcategories();
  const q = query.trim().toLowerCase();
  if (!q) return all;

  const prefixMatches: CategorySuggestion[] = [];
  const labelMatches: CategorySuggestion[] = [];
  const otherMatches: CategorySuggestion[] = [];

  for (const item of all) {
    const subLabel = item.subcategory.label.toLowerCase();
    const catLabel = item.category.label.toLowerCase();
    const subSw = (item.subcategory.swahiliLabel || '').toLowerCase();
    const catSw = (item.category.swahiliLabel || '').toLowerCase();
    const subId = item.subcategory.id.toLowerCase();

    if (subLabel.startsWith(q)) {
      prefixMatches.push(item);
    } else if (subLabel.includes(q)) {
      labelMatches.push(item);
    } else if (
      catLabel.includes(q) ||
      subSw.includes(q) ||
      catSw.includes(q) ||
      subId.includes(q)
    ) {
      otherMatches.push(item);
    }
  }

  return [...prefixMatches, ...labelMatches, ...otherMatches];
}

/**
 * Suggests up to `limit` matching { category, subcategory } pairs from a listing title.
 */
export function suggestCategoriesFromTitle(
  title: string,
  limit = 3
): CategorySuggestion[] {
  const raw = title.trim().toLowerCase();
  if (raw.length < 2) return [];

  flattenAllSubcategories();
  const scores = new Map<string, number>();

  for (const rule of KEYWORD_RULES) {
    for (const kw of rule.keywords) {
      if (kw.length <= 2) {
        const wordRegex = new RegExp(`\\b${kw}\\b`, 'i');
        if (wordRegex.test(raw)) {
          scores.set(rule.subcategoryId, (scores.get(rule.subcategoryId) || 0) + 12);
        }
      } else if (raw.includes(kw)) {
        scores.set(
          rule.subcategoryId,
          (scores.get(rule.subcategoryId) || 0) + 10 + kw.length
        );
      }
    }
  }

  const tokens = raw.split(/\s+/).filter((t) => t.length >= 3);
  for (const entry of flattenAllSubcategories()) {
    const subLower = entry.subcategory.label.toLowerCase();
    const swLower = (entry.subcategory.swahiliLabel || '').toLowerCase();
    for (const tok of tokens) {
      if (subLower.includes(tok)) {
        scores.set(entry.subcategory.id, (scores.get(entry.subcategory.id) || 0) + 5);
      } else if (swLower.includes(tok)) {
        scores.set(entry.subcategory.id, (scores.get(entry.subcategory.id) || 0) + 4);
      }
    }
  }

  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([subId]) => subcategoryIndex.get(subId))
    .filter((item): item is CategorySuggestion => Boolean(item));
}

export async function loadLastUsedCategory(): Promise<CategorySuggestion | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_CATEGORY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return findCategoryByIds(parsed?.categoryId, parsed?.subcategoryId);
  } catch {
    return null;
  }
}

export async function saveLastUsedCategory(
  categoryId: string,
  subcategoryId: string
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      LAST_CATEGORY_STORAGE_KEY,
      JSON.stringify({ categoryId, subcategoryId })
    );
  } catch {}
}
