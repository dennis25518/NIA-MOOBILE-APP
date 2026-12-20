import AsyncStorage from '@react-native-async-storage/async-storage';
import { CANONICAL_CATEGORIES } from '../../lib/commerce/taxonomy';
import {
  findCategoryByIds,
  loadLastUsedCategory,
  saveLastUsedCategory,
  searchSubcategories,
  suggestCategoriesFromTitle,
} from '../../lib/commerce/categorySuggest';

describe('Categories and smart category suggestions', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  describe('CANONICAL_CATEGORIES integrity', () => {
    it('has unique IDs and non-empty English labels for every category and subcategory', () => {
      const catIds = new Set<string>();
      const subIds = new Set<string>();

      for (const category of CANONICAL_CATEGORIES) {
        expect(category.id.trim().length).toBeGreaterThan(0);
        expect(category.label.trim().length).toBeGreaterThan(0);
        expect(catIds.has(category.id)).toBe(false);
        catIds.add(category.id);

        expect(category.subcategories.length).toBeGreaterThan(0);
        for (const sub of category.subcategories) {
          expect(sub.id.trim().length).toBeGreaterThan(0);
          expect(sub.label.trim().length).toBeGreaterThan(0);
          expect(subIds.has(sub.id)).toBe(false);
          subIds.add(sub.id);
        }
      }
    });
  });

  describe('suggestCategoriesFromTitle', () => {
    it('maps common English and Swahili listing titles to the right subcategory', () => {
      expect(suggestCategoriesFromTitle('iPhone 15 Pro Max')[0]?.subcategory.id).toBe(
        'mobile_phones'
      );
      expect(suggestCategoriesFromTitle('Toyota Harrier 2018')[0]?.subcategory.id).toBe(
        'cars'
      );
      expect(suggestCategoriesFromTitle('Nyumba ya kupanga Sinza')[0]?.subcategory.id).toBe(
        'houses_for_rent'
      );
      expect(suggestCategoriesFromTitle('Jiko la gesi')[0]?.subcategory.id).toBe(
        'cookers_ovens'
      );
      expect(suggestCategoriesFromTitle('Split AC unit')[0]?.subcategory.id).toBe(
        'air_conditioners'
      );
    });

    it('respects the requested suggestion limit', () => {
      const suggestions = suggestCategoriesFromTitle('samsung galaxy phone charger speaker', 2);
      expect(suggestions.length).toBeLessThanOrEqual(2);
    });

    it('returns an empty list for blank or single-character titles', () => {
      expect(suggestCategoriesFromTitle('')).toEqual([]);
      expect(suggestCategoriesFromTitle('   ')).toEqual([]);
      expect(suggestCategoriesFromTitle('a')).toEqual([]);
    });
  });

  describe('searchSubcategories', () => {
    it('finds subcategories using English names and hidden Swahili aliases', () => {
      const simuResults = searchSubcategories('simu');
      expect(simuResults.some((item) => item.subcategory.id === 'mobile_phones')).toBe(true);

      const magariResults = searchSubcategories('magari');
      expect(magariResults.some((item) => item.subcategory.id === 'cars')).toBe(true);

      const viatuResults = searchSubcategories('viatu');
      expect(viatuResults.some((item) => item.subcategory.id === 'mens_shoes')).toBe(true);
    });

    it('prioritizes prefix matches at the top of search results', () => {
      const results = searchSubcategories('lap');
      expect(results[0]?.subcategory.id).toBe('laptops');
    });
  });

  describe('findCategoryByIds', () => {
    it('finds an exact subcategory by ID', () => {
      const found = findCategoryByIds('electronics_technology', 'laptops');
      expect(found?.category.id).toBe('electronics_technology');
      expect(found?.subcategory.id).toBe('laptops');
    });

    it('falls back to the first subcategory when only categoryId is valid', () => {
      const found = findCategoryByIds('vehicles', null);
      expect(found?.category.id).toBe('vehicles');
      expect(found?.subcategory.id).toBe(
        CANONICAL_CATEGORIES.find((c) => c.id === 'vehicles')?.subcategories[0].id
      );
    });

    it('returns null when neither ID matches a known category', () => {
      expect(findCategoryByIds('does_not_exist', 'also_missing')).toBeNull();
    });
  });

  describe('last used category persistence', () => {
    it('saves and reloads the seller last used category from AsyncStorage', async () => {
      await saveLastUsedCategory('electronics_technology', 'mobile_phones');
      const loaded = await loadLastUsedCategory();

      expect(loaded?.category.id).toBe('electronics_technology');
      expect(loaded?.subcategory.id).toBe('mobile_phones');
    });

    it('handles corrupted storage JSON gracefully by returning null', async () => {
      await AsyncStorage.setItem('@nia_last_post_category_v1', '{not valid json');
      expect(await loadLastUsedCategory()).toBeNull();
    });
  });
});
