import { describe, it, expect, vi } from 'vitest';
import {
  MaimaiClient,
  DivingFishProvider,
  LXNSProvider,
  YuzuProvider,
  Version,
  divingfish_to_version,
  FSType,
  InvalidTokenError,
  InvalidDeveloperTokenError,
  SimpleMemoryCache,
  Song,
  SongDifficulty,
  SongType,
} from '../src/index';
import { withTimeout } from '../src/utils/http';

describe('maimai.js v2.0.1 audit fixes', () => {
  it('maps Diving-Fish CiRCLE PLUS to Version.MAIMAI_DX_CIRCLE_PLUS', () => {
    expect(divingfish_to_version['maimai でらっくす CiRCLE PLUS']).toBe(Version.MAIMAI_DX_CIRCLE_PLUS);
  });

  it('distinguishes LXNS user-auth 401 (InvalidTokenError) from developer-token 401 (InvalidDeveloperTokenError)', async () => {
    const provider = new LXNSProvider({ developer_token: 'dev-tok' });
    const make401 = () => new Response(JSON.stringify({ success: false, code: 401, message: 'unauthorized' }), { status: 401 });

    let userErr: unknown;
    try {
      await provider._check_response_player(make401(), true);
    } catch (e) {
      userErr = e;
    }
    expect(userErr).toBeInstanceOf(InvalidTokenError);
    expect(userErr).not.toBeInstanceOf(InvalidDeveloperTokenError);

    let devErr: unknown;
    try {
      await provider._check_response_player(make401(), false);
    } catch (e) {
      devErr = e;
    }
    expect(devErr).toBeInstanceOf(InvalidDeveloperTokenError);
  });

  it('normalizes fdx/fdxp to FSType.FSD/FSDP in DivingFishProvider and LXNSProvider', () => {
    const dfScore = DivingFishProvider._deser_score({
      song_id: 834,
      title: 'PANDORA PARADOXXX',
      level: '14+',
      level_index: 3,
      achievements: 100.5,
      fc: 'ap',
      fs: 'fdxp',
      dxScore: 2500,
      ra: 335,
      rate: 'sssp',
    });
    expect(dfScore?.fs).toBe(FSType.FSDP);

    const lxnsScore = LXNSProvider._deser_score({
      id: 834,
      song_name: 'PANDORA PARADOXXX',
      level: '14+',
      level_index: 3,
      achievements: 100.5,
      fc: 'ap',
      fs: 'fdx',
      dx_score: 2500,
      dx_rating: 335,
      rate: 'sssp',
      type: 'standard',
    });
    expect(lxnsScore.fs).toBe(FSType.FSD);
  });

  it('skips malformed DivingFish score with NaN songId instead of throwing', () => {
    expect(DivingFishProvider._deser_score({ title: 'Broken', level_index: 3 })).toBeUndefined();
    expect(DivingFishProvider._deser_score({ song_id: 'not-a-number', level_index: 3 })).toBeUndefined();
  });

  it('guards missing chart.notes in DivingFishProvider._deser_diffs', () => {
    const diffs = DivingFishProvider._deser_diffs({
      id: '834',
      level: ['7+'],
      ds: [7.7],
      basic_info: { from: 'maimai FiNALE' },
      charts: [{ charter: 'tester', notes: null }],
    });
    expect(diffs).toHaveLength(1);
    expect(diffs[0].tap_num).toBe(0);
    expect(diffs[0].break_num).toBe(0);
  });

  it('includes base_url in provider _hash() for cache isolation', () => {
    const df1 = new DivingFishProvider();
    df1.base_url = 'https://a.example/';
    const df2 = new DivingFishProvider();
    df2.base_url = 'https://b.example/';
    expect(df1._hash()).not.toBe(df2._hash());

    const lx1 = new LXNSProvider();
    lx1.base_url = 'https://a.example/';
    const lx2 = new LXNSProvider();
    lx2.base_url = 'https://b.example/';
    expect(lx1._hash()).not.toBe(lx2._hash());

    const y1 = new YuzuProvider();
    const y2 = new YuzuProvider();
    y2.base_url = 'https://mirror.example/api/';
    expect(y1._hash()).not.toBe(y2._hash());
  });

  it('preserves configured curve_provider after song cache expires', async () => {
    const cache = new SimpleMemoryCache();
    const client = new MaimaiClient(cache, 60);

    const mockSongProvider = {
      _hash: () => 'mock-songs',
      get_songs: vi.fn(async () => [
        new Song({
          id: 834,
          title: 'PANDORA PARADOXXX',
          artist: '削除',
          genre: '舞萌' as any,
          bpm: 150,
          version: 19900,
          disabled: false,
          difficulties: {
            standard: [
              new SongDifficulty({
                type: SongType.STANDARD,
                level: '14+',
                level_value: 14.9,
                level_index: 3,
                note_designer: 'PANDORA PARADOXXX',
                version: 19900,
                tap_num: 1000,
                hold_num: 50,
                slide_num: 50,
                touch_num: 0,
                break_num: 50,
                curve: undefined,
              }),
            ],
            dx: [],
            utage: [],
          },
        }),
      ]),
    } as any;

    const mockCurveProvider = {
      _hash: () => 'mock-curves',
      get_curves: vi.fn(async () => ({
        '834': [{ sample_size: 100, fit_level_value: 15.06 }],
      })),
    } as any;

    await client.songs(mockSongProvider, null, mockCurveProvider);
    expect(mockCurveProvider.get_curves).toHaveBeenCalledTimes(1);

    // Simulate 24h TTL expiration
    await cache.clear_namespace('songs');

    // Subsequent no-arg call should re-fetch WITH the previously configured curve_provider
    await client.songs();
    expect(mockCurveProvider.get_curves).toHaveBeenCalledTimes(2);
  });

  it('attaches AbortSignal.timeout via withTimeout when no signal is provided', () => {
    const opts = withTimeout({ method: 'GET' }, 5000);
    expect(opts.signal).toBeDefined();
  });
});
