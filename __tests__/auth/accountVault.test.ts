import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearDeletedAccountLocalData,
  getSavedAccounts,
  pruneDeletedSavedAccounts,
  switchToNextLiveAccount,
  switchToSavedAccount,
  upsertSavedAccount,
} from '../../lib/auth/accountVault';
import { supabase } from '../../lib/core/supabase';

const memoryStore: Record<string, string> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => memoryStore[key] ?? null),
  setItem: jest.fn(async (key: string, val: string) => {
    memoryStore[key] = val;
  }),
  removeItem: jest.fn(async (key: string) => {
    delete memoryStore[key];
  }),
  multiRemove: jest.fn(async (keys: string[]) => {
    for (const k of keys) delete memoryStore[k];
  }),
}));

const mockMaybeSingle = jest.fn();
const mockIn = jest.fn();
const mockEq = jest.fn(() => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = jest.fn(() => ({ eq: mockEq, in: mockIn }));

jest.mock('../../lib/core/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      setSession: jest.fn(),
      signOut: jest.fn(),
    },
    from: jest.fn(() => ({ select: mockSelect })),
  },
}));

const mockGetSession = supabase.auth.getSession as jest.Mock;
const mockSetSession = supabase.auth.setSession as jest.Mock;
const mockSignOut = supabase.auth.signOut as jest.Mock;
const mockMultiRemove = AsyncStorage.multiRemove as jest.Mock;

describe('accountVault deleted-account cleanup and live switching', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    for (const key of Object.keys(memoryStore)) {
      delete memoryStore[key];
    }
    mockGetSession.mockResolvedValue({ data: { session: null } });
    mockSignOut.mockResolvedValue({ error: null });

    // Seed clean cache by clearing any previous entries
    await clearDeletedAccountLocalData('u-deleted');
    await clearDeletedAccountLocalData('u-live');
    await clearDeletedAccountLocalData('u-active');
    jest.clearAllMocks();
  });

  it('clearDeletedAccountLocalData removes account tokens and per-account caches', async () => {
    await upsertSavedAccount({
      seller: { id: 'u-deleted', full_name: 'Isdory Backup', phone: '+255711111111' },
      accessToken: 'acc-del',
      refreshToken: 'ref-del',
    });
    await upsertSavedAccount({
      seller: { id: 'u-live', full_name: 'Isdory Main', phone: '+255722222222' },
      accessToken: 'acc-live',
      refreshToken: 'ref-live',
    });

    const remaining = await clearDeletedAccountLocalData('u-deleted');
    expect(remaining.map((a) => a.userId)).toEqual(['u-live']);
    expect(mockMultiRemove).toHaveBeenCalledWith([
      '@nia_saved_listings_v1_u-deleted',
      '@nia_blocked_relations_v1_u-deleted',
    ]);
  });

  it('switchToSavedAccount detects deleted seller row, cleans vault, restores session, and returns deleted: true', async () => {
    await upsertSavedAccount({
      seller: { id: 'u-active', full_name: 'Active Shop', phone: '+255700000001' },
      accessToken: 'acc-active',
      refreshToken: 'ref-active',
    });
    await upsertSavedAccount({
      seller: { id: 'u-deleted', full_name: 'Deleted Backup', phone: '+255700000002' },
      accessToken: 'acc-del',
      refreshToken: 'ref-del',
    });

    mockGetSession.mockResolvedValueOnce({
      data: {
        session: {
          user: { id: 'u-active' },
          access_token: 'acc-active',
          refresh_token: 'ref-active',
        },
      },
    });
    mockSetSession.mockResolvedValueOnce({
      data: {
        session: {
          user: { id: 'u-deleted' },
          access_token: 'acc-del-new',
          refresh_token: 'ref-del-new',
        },
      },
      error: null,
    });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mockSetSession.mockResolvedValueOnce({ data: {}, error: null });

    const res = await switchToSavedAccount('u-deleted');

    expect(res).toEqual({
      success: false,
      deleted: true,
      error: 'This account is no longer available.',
    });
    expect(mockSetSession).toHaveBeenLastCalledWith({
      access_token: 'acc-active',
      refresh_token: 'ref-active',
    });
    const saved = await getSavedAccounts();
    expect(saved.map((a) => a.userId)).toEqual(['u-active']);
  });

  it('switchToSavedAccount uses plain language when setSession fails without saying session expired', async () => {
    await upsertSavedAccount({
      seller: { id: 'u-deleted', full_name: 'Old Account', phone: '+255700000002' },
      accessToken: 'acc-old',
      refreshToken: 'ref-old',
    });
    mockSetSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'Invalid Refresh Token: Refresh Token Not Found' },
    });

    const res = await switchToSavedAccount('u-deleted');

    expect(res.success).toBe(false);
    expect(res.expired).toBe(true);
    expect(res.error?.toLowerCase()).not.toContain('session expired');
    expect(res.error).toBe('Please sign in again to use this account.');
  });

  it('switchToNextLiveAccount skips deleted accounts and switches to the first live account', async () => {
    // Upsert u-live first, then u-deleted so u-deleted is most recent and tried first
    await upsertSavedAccount({
      seller: { id: 'u-live', full_name: 'Live Account', phone: '+255700000003' },
      accessToken: 'acc-live',
      refreshToken: 'ref-live',
    });
    await upsertSavedAccount({
      seller: { id: 'u-deleted', full_name: 'Dead Account', phone: '+255700000002' },
      accessToken: 'acc-dead',
      refreshToken: 'ref-dead',
    });

    // Ensure u-deleted is tried before u-live
    mockSetSession
      .mockResolvedValueOnce({
        data: { session: null },
        error: { message: 'User not found' },
      })
      .mockResolvedValueOnce({
        data: {
          session: {
            user: { id: 'u-live' },
            access_token: 'acc-live-2',
            refresh_token: 'ref-live-2',
          },
        },
        error: null,
      });
    mockMaybeSingle.mockResolvedValueOnce({
      data: { id: 'u-live', full_name: 'Live Account', phone: '+255700000003' },
      error: null,
    });

    const next = await switchToNextLiveAccount('u-active');
    expect(next).not.toBeNull();
    expect(next?.seller.id).toBe('u-live');
    expect(next?.remainingAccounts.map((a) => a.userId)).toEqual(['u-live']);
  });

  it('deduplicates accounts sharing the same normalized phone number, keeping the newest', async () => {
    const now = Date.now();
    memoryStore['@nia_saved_accounts_v1'] = JSON.stringify([
      {
        userId: 'u-old-backup',
        fullName: 'Isdory Backup',
        phone: '+255685636220',
        accessToken: 'acc-old',
        refreshToken: 'ref-old',
        lastActiveAt: now - 5000,
      },
      {
        userId: 'u-new-water',
        fullName: 'Water Way',
        phone: '0685636220',
        accessToken: 'acc-new',
        refreshToken: 'ref-new',
        lastActiveAt: now,
      },
    ]);

    // Reset in-memory cache by calling clearDeletedAccountLocalData on an unrelated id
    await clearDeletedAccountLocalData('nonexistent-id');
    // Write directly again and use upsertSavedAccount to trigger normalization
    await upsertSavedAccount({
      seller: { id: 'u-new-water', full_name: 'Water Way', phone: '+255685636220' },
      accessToken: 'acc-new',
      refreshToken: 'ref-new',
    });
    await upsertSavedAccount({
      seller: { id: 'u-old-backup', full_name: 'Isdory Backup', phone: '0685636220' },
      accessToken: 'acc-old',
      refreshToken: 'ref-old',
    });
    // Wait: upsertSavedAccount stamps Date.now(); verify only one entry remains for that phone
    const saved = await getSavedAccounts();
    expect(saved).toHaveLength(1);
    expect(saved[0].phone).toBe('0685636220');
  });

  it('pruneDeletedSavedAccounts removes accounts missing from sellers table and preserves live ones', async () => {
    await upsertSavedAccount({
      seller: { id: 'u-live', full_name: 'Water Way', phone: '+255685636220' },
      accessToken: 'acc-live',
      refreshToken: 'ref-live',
    });
    await upsertSavedAccount({
      seller: { id: 'u-deleted', full_name: 'Ghost Backup', phone: '+255711111111' },
      accessToken: 'acc-dead',
      refreshToken: 'ref-dead',
    });

    mockIn.mockResolvedValueOnce({
      data: [{ id: 'u-live' }],
      error: null,
    });

    const pruned = await pruneDeletedSavedAccounts();
    expect(pruned.map((a) => a.userId)).toEqual(['u-live']);
    expect(mockMultiRemove).toHaveBeenCalledWith([
      '@nia_saved_listings_v1_u-deleted',
      '@nia_blocked_relations_v1_u-deleted',
    ]);
  });
});
