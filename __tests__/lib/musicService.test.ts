import {
  dedupeTracksBySong,
  getCanonicalSongKey,
  getMultiGenreSuggestedTracks,
  getTracksForTab,
  MusicTrack,
} from '../../lib/media/musicService';

function makeTrack(
  id: string,
  title: string,
  artist: string,
  previewUrl = 'https://example.com/audio.m4a'
): MusicTrack {
  return {
    id,
    title,
    artist,
    previewUrl,
    artwork: 'https://example.com/art.jpg',
  };
}

describe('musicService', () => {
  it('dedupeTracksBySong collapses variant duplicates and prefers the cleaner original title', () => {
    const input: MusicTrack[] = [
      makeTrack('t1', 'Espresso (On Vacation Version)', 'Sabrina Carpenter'),
      makeTrack('t2', 'Espresso', 'Sabrina Carpenter'),
      makeTrack('t3', 'MILLION DOLLAR BABY', 'Tommy Richman'),
      makeTrack('t4', 'MILLION DOLLAR BABY (VHS)', 'Tommy Richman'),
    ];

    const deduped = dedupeTracksBySong(input);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].title).toBe('Espresso');
    expect(deduped[0].id).toBe('t2');
    expect(deduped[1].title).toBe('MILLION DOLLAR BABY');
    expect(deduped[1].id).toBe('t3');
  });

  it('getMultiGenreSuggestedTracks returns 10 unique songs (2 per genre) with valid fields', () => {
    const tracks = getMultiGenreSuggestedTracks(2, 'seed-a');
    expect(tracks).toHaveLength(10);

    const ids = new Set<string>();
    const canonicalKeys = new Set<string>();
    for (const track of tracks) {
      expect(track.id).toBeTruthy();
      expect(track.title).toBeTruthy();
      expect(track.artist).toBeTruthy();
      expect(track.previewUrl).toBeTruthy();

      expect(ids.has(track.id)).toBe(false);
      ids.add(track.id);

      const key = getCanonicalSongKey(track);
      expect(canonicalKeys.has(key)).toBe(false);
      canonicalKeys.add(key);
    }
  });

  it('getMultiGenreSuggestedTracks rotates track selection/order across different seeds', () => {
    const listA = getMultiGenreSuggestedTracks(2, 'seed-a').map((t) => t.id);
    const listB = getMultiGenreSuggestedTracks(2, 'seed-b').map((t) => t.id);
    expect(listA).not.toEqual(listB);
  });

  it('getTracksForTab("trending") contains no duplicate canonical song keys', () => {
    const tracks = getTracksForTab('trending', 'seed-a');
    const canonicalKeys = tracks.map((t) => getCanonicalSongKey(t));
    expect(new Set(canonicalKeys).size).toBe(canonicalKeys.length);

    const espressoMatches = tracks.filter((t) =>
      t.title.toLowerCase().includes('espresso')
    );
    const millionMatches = tracks.filter((t) =>
      t.title.toLowerCase().includes('million dollar baby')
    );
    const loseControlMatches = tracks.filter((t) =>
      t.title.toLowerCase().includes('lose control')
    );
    expect(espressoMatches).toHaveLength(1);
    expect(millionMatches).toHaveLength(1);
    expect(loseControlMatches).toHaveLength(1);
  });
});
