import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MaimaiClient,
  LXNSProvider,
  DivingFishProvider,
  PlayerIdentifier,
  Score,
  SongType,
  LevelIndex,
  FCType,
  FSType,
  InvalidTokenError,
  InvalidDeveloperTokenError,
  PrivacyLimitationError,
  RateLimitError,
  OAuthPendingError,
  InvalidPlayerIdentifierError,
} from '../src';

function mockJsonResponse(body: any, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('v2.1.0 API Completeness & OAuth Fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('LXNSProvider fixes & additions', () => {
    it('upload_html and update_scores throw InvalidTokenError on 401 under user auth', async () => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
        mockJsonResponse({ success: false, code: 401, message: 'invalid user token' }, 401)
      );

      const client = new MaimaiClient();
      const lxns = new LXNSProvider();
      const userIdent = new PlayerIdentifier({ credentials: 'personal-token' });

      await expect(lxns.upload_html(userIdent, '<html></html>', client)).rejects.toThrow(InvalidTokenError);
      await expect(
        lxns.update_scores(
          userIdent,
          [new Score({ id: 834, level_index: LevelIndex.MASTER, achievements: 100.5, type: SongType.STANDARD })],
          client
        )
      ).rejects.toThrow(InvalidTokenError);

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('get_song forwards notes query parameter and _ser_score includes optional play_time', async () => {
      let requestedUrl = '';
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        requestedUrl = String(url);
        return mockJsonResponse({
          id: 834,
          title: 'PANDORA PARADOXXX',
          artist: '削除',
          genre: '舞萌',
          bpm: 150,
          version: 19900,
          difficulties: { standard: [], dx: [], utage: [] },
        });
      });

      const client = new MaimaiClient();
      const lxns = new LXNSProvider();
      await lxns.get_song(834, client, { notes: true });
      expect(requestedUrl).toContain('/api/v0/maimai/song/834?notes=true');

      const withTime = await LXNSProvider._ser_score(
        new Score({
          id: 834,
          level_index: LevelIndex.MASTER,
          achievements: 100.5,
          fc: FCType.FC,
          fs: FSType.FS,
          dx_score: 2000,
          play_time: '2027-01-01T00:00:00Z',
          type: SongType.STANDARD,
        })
      );
      expect(withTime.play_time).toBe('2027-01-01T00:00:00Z');

      const withoutTime = await LXNSProvider._ser_score(
        new Score({
          id: 834,
          level_index: LevelIndex.MASTER,
          achievements: 100.5,
          type: SongType.STANDARD,
        })
      );
      expect('play_time' in withoutTime).toBe(false);
    });

    it('build_oauth_authorize_url builds complete OAuth2 / PKCE URL', () => {
      const lxns = new LXNSProvider();
      lxns.base_url = 'https://maimai.lxns.net';
      const url = lxns.build_oauth_authorize_url({
        client_id: 'cid-123',
        scope: ['read_player', 'write_player'],
        state: 'st-xyz',
        nonce: 'nc-999',
        code_challenge: 'ch-abc',
        code_challenge_method: 'S256',
      });
      const parsed = new URL(url);
      expect(parsed.origin + parsed.pathname).toBe('https://maimai.lxns.net/oauth/authorize');
      expect(parsed.searchParams.get('response_type')).toBe('code');
      expect(parsed.searchParams.get('client_id')).toBe('cid-123');
      expect(parsed.searchParams.get('redirect_uri')).toBe('urn:ietf:wg:oauth:2.0:oob');
      expect(parsed.searchParams.get('scope')).toBe('read_player write_player');
      expect(parsed.searchParams.get('state')).toBe('st-xyz');
      expect(parsed.searchParams.get('nonce')).toBe('nc-999');
      expect(parsed.searchParams.get('code_challenge')).toBe('ch-abc');
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    });

    it('get_user_profile, get_user_token, and update_user_player support X-User-Token', async () => {
      const calls: Array<{ url: string; headers: Record<string, string> }> = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        calls.push({ url: String(url), headers: (init?.headers as Record<string, string>) || {} });
        return mockJsonResponse({ success: true, code: 200, data: { id: 1, name: 'Test' } });
      });

      const client = new MaimaiClient();
      const lxns = new LXNSProvider();

      await lxns.get_user_profile('ut-1', client, 'user_token');
      await lxns.get_user_token('ut-1', client, 'user_token');
      await lxns.update_user_player(new PlayerIdentifier({ credentials: 'ut-1' }), { name: 'NewName' }, client);

      expect(calls[0].headers['X-User-Token']).toBe('ut-1');
      expect(calls[1].headers['X-User-Token']).toBe('ut-1');
      expect(calls[2].url).toBe('https://maimai.lxns.net/api/v0/user/maimai/player');
      expect(calls[2].headers['X-User-Token']).toBe('ut-1');
    });
  });

  describe('DivingFishProvider fixes & additions', () => {
    it('get_scores_all forwards filters across Bearer, Cookie, and Import-Token branches', async () => {
      const requestedUrls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        const u = String(url);
        requestedUrls.push(u);
        if (u.endsWith('/login')) {
          return mockJsonResponse({ message: '登录成功' }, 200, {
            'set-cookie': 'jwt_token=abc123; Path=/; HttpOnly',
          });
        }
        return mockJsonResponse({ records: [] });
      });

      const client = new MaimaiClient();
      const df = new DivingFishProvider();
      const filters = { plate: '霸将', ds: '14.0..14.9', fc: ['fc', 'ap'] };

      await df.get_scores_all(new PlayerIdentifier({ access_token: 'oauth-tok' }), client, filters);
      await df.get_scores_all(new PlayerIdentifier({ username: 'u', credentials: 'p' }), client, filters);
      await df.get_scores_all(new PlayerIdentifier({ credentials: 'imp-tok' }), client, filters);

      const recordUrls = requestedUrls.filter(u => u.includes('/player/records'));
      expect(recordUrls).toHaveLength(3);
      for (const u of recordUrls) {
        const parsed = new URL(u);
        expect(parsed.searchParams.get('plate')).toBe('霸将');
        expect(parsed.searchParams.get('ds')).toBe('14.0..14.9');
        expect(parsed.searchParams.getAll('fc')).toEqual(['fc', 'ap']);
      }
    });

    it('supports login cookie reuse, validate_token, agreement, refresh_import_token, proxy_meta, hot_music', async () => {
      const calls: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const u = String(url);
        const method = init?.method || 'GET';
        calls.push({ method, url: u, headers: (init?.headers as Record<string, string>) || {} });
        if (u.endsWith('/login')) {
          return mockJsonResponse({ message: '登录成功' }, 200, {
            'set-cookie': 'jwt_token=sess42; Path=/; HttpOnly',
          });
        }
        if (u.endsWith('/player/validate')) {
          return mockJsonResponse({ message: 'ok', username: 'alice', login_type: 'token' });
        }
        if (u.endsWith('/player/agreement')) {
          return method === 'GET'
            ? mockJsonResponse({ accept_agreement: true })
            : mockJsonResponse({ message: 'success' });
        }
        if (u.endsWith('/player/import_token')) {
          return mockJsonResponse({ token: 'new-imp-token' });
        }
        if (u.endsWith('/proxy_meta')) {
          return mockJsonResponse({
            diff_labels: ['Basic', 'Advanced', 'Expert', 'Master', 'Re:MASTER'],
            version_tags: ['V-25'],
            version_labels: ['舞萌DX 2026'],
          });
        }
        if (u.endsWith('/hot_music')) {
          return mockJsonResponse({ '834': 100 });
        }
        return mockJsonResponse({});
      });

      const client = new MaimaiClient();
      const df = new DivingFishProvider();

      const cookie = await df.login('alice', 'secret', client);
      expect(cookie).toBe('jwt_token=sess42');

      const dummyIdent = new PlayerIdentifier({});
      const agreement = await df.get_agreement(dummyIdent, client, cookie);
      expect(agreement.accept_agreement).toBe(true);

      const setRes = await df.set_agreement(dummyIdent, true, client, cookie);
      expect(setRes.message).toBe('success');

      const refreshed = await df.refresh_import_token(dummyIdent, client, cookie);
      expect(refreshed.token).toBe('new-imp-token');

      const validated = await df.validate_token(new PlayerIdentifier({ credentials: 'imp-1' }), client);
      expect(validated.username).toBe('alice');

      const meta = await df.get_proxy_meta(client);
      expect(meta.version_labels).toContain('舞萌DX 2026');

      const hot = await df.get_hot_music(client);
      expect(hot['834']).toBe(100);

      // Login was only called once because cookie was reused
      expect(calls.filter(c => c.url.endsWith('/login'))).toHaveLength(1);
      expect(calls.find(c => c.url.endsWith('/player/import_token'))?.method).toBe('PUT');
    });

    it('get_chart_stats preserves diff_data and shares ETag cache with get_curves', async () => {
      let fetchCount = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
        fetchCount++;
        const headers = (init?.headers as Record<string, string>) || {};
        if (headers['If-None-Match'] === '"etag-cs-1"') {
          return new Response(null, { status: 304 });
        }
        return mockJsonResponse(
          {
            charts: {
              '834': [{}, {}, {}, { cnt: 100, fit_diff: 14.95, avg: 98.5, std_dev: 1.2, avg_dx: 2400, dist: Array(14).fill(1), fc_dist: [10, 5, 2, 1, 0] }],
            },
            diff_data: {
              '14+': { achievements: 98.12, dist: [], fc_dist: [] },
            },
          },
          200,
          { etag: '"etag-cs-1"' }
        );
      });

      const client = new MaimaiClient();
      const df = new DivingFishProvider();

      const stats = await df.get_chart_stats(client);
      expect(stats.diff_data['14+'].achievements).toBe(98.12);
      expect(stats.charts['834_STANDARD'][3]?.fit_level_value).toBe(14.95);

      const curves = await df.get_curves(client);
      expect(curves['834_STANDARD'][3]?.fit_level_value).toBe(14.95);
      expect(fetchCount).toBe(2); // Second call hit 304 cache
    });

    it('supports Vote Box and Maidle endpoints (with ETag cache on maidle/data)', async () => {
      let maidleFetchCount = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const u = String(url);
        const method = init?.method || 'GET';
        const headers = (init?.headers as Record<string, string>) || {};

        if (u.endsWith('/vote_result')) {
          return mockJsonResponse([{ music_id: 834, total_vote: 120, down_vote: 5 }]);
        }
        if (u.endsWith('/vote_box') && method === 'GET') {
          return mockJsonResponse({ left: '834', right: '11106', token: 'vt-1' });
        }
        if (u.endsWith('/vote_box') && method === 'POST') {
          return mockJsonResponse({ result: [1, 2] });
        }
        if (u.endsWith('/maidle/data')) {
          maidleFetchCount++;
          if (headers['If-None-Match'] === '"etag-md-1"') {
            return new Response(null, { status: 304 });
          }
          return mockJsonResponse([{ id: '834', title: 'PANDORA PARADOXXX' }], 200, { etag: '"etag-md-1"' });
        }
        if (u.endsWith('/maidle/single')) {
          return mockJsonResponse({ uuid: 'md-uuid-1', test: { title: 'correct' } });
        }
        if (u.endsWith('/maidle/answer')) {
          return mockJsonResponse({ title: 'PANDORA PARADOXXX', artist: '削除', id: 834 });
        }
        return mockJsonResponse({});
      });

      const client = new MaimaiClient();
      const df = new DivingFishProvider();

      const vr = await df.get_vote_result(client);
      expect(vr[0].music_id).toBe(834);

      const vb = await df.get_vote_box(client);
      expect(vb.token).toBe('vt-1');

      const vs = await df.submit_vote_box('vt-1', 1, client);
      expect(vs.result).toEqual([1, 2]);

      const md1 = await df.get_maidle_data(client);
      const md2 = await df.get_maidle_data(client);
      expect(md1).toEqual(md2);
      expect(maidleFetchCount).toBe(2);

      const mg = await df.maidle_guess({ guess_id: 834 }, client);
      expect(mg.uuid).toBe('md-uuid-1');

      const ma = await df.maidle_answer('md-uuid-1', client);
      expect(ma.title).toBe('PANDORA PARADOXXX');
    });

    it('Diving-Fish OAuth helpers compute subject_ref, call device/token endpoints, and map errors', async () => {
      const ref = await DivingFishProvider.computeSubjectRef('clientA', '123456');
      expect(ref).toMatch(/^[a-f0-9]{64}$/);

      const requests: Array<{ url: string; body: string }> = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const u = String(url);
        const body = String(init?.body || '');
        requests.push({ url: u, body });

        if (u.endsWith('/oauth/device_authorization')) {
          return mockJsonResponse({
            device_code: 'dc-1',
            user_code: 'ABCD-1234',
            verification_uri: 'https://auth.diving-fish.com/device',
            verification_uri_complete: 'https://auth.diving-fish.com/device?user_code=ABCD-1234',
            expires_in: 600,
            interval: 5,
          });
        }
        if (body.includes('consent_fail')) {
          return mockJsonResponse({ error: 'consent_required', error_description: 'not bound' }, 400);
        }
        if (body.includes('rate_fail')) {
          return mockJsonResponse({ error: 'slow_down' }, 429);
        }
        if (body.includes('client_fail')) {
          return mockJsonResponse({ error: 'invalid_client' }, 401);
        }
        return mockJsonResponse({
          access_token: 'df-access-1',
          token_type: 'Bearer',
          expires_in: 300,
          scope: 'prober.records.read',
        });
      });

      const df = new DivingFishProvider();
      const devAuth = await df.start_device_authorization({
        client_id: 'clientA',
        client_secret: 'secA',
        scope: ['prober.records.read', 'prober.records.write'],
        subject_ref: ref,
        handoff: 'code',
      });
      expect(devAuth.user_code).toBe('ABCD-1234');
      expect(requests[0].url).toBe('https://auth.diving-fish.com/oauth/device_authorization');
      expect(requests[0].body).toContain('scope=prober.records.read+prober.records.write');

      const obo = await df.get_on_behalf_of_token({
        client_id: 'clientA',
        client_secret: 'secA',
        subject: `ref:${ref}`,
      });
      expect(obo.access_token).toBe('df-access-1');

      const redeemed = await df.redeem_confirmation_code({
        client_id: 'clientA',
        client_secret: 'secA',
        confirmation_code: 'CONF-99',
        subject_ref: ref,
      });
      expect(redeemed.access_token).toBe('df-access-1');

      await expect(
        df.get_on_behalf_of_token({ client_id: 'clientA', client_secret: 'secA', subject: 'consent_fail' })
      ).rejects.toThrow(PrivacyLimitationError);

      await expect(
        df.get_on_behalf_of_token({ client_id: 'clientA', client_secret: 'secA', subject: 'rate_fail' })
      ).rejects.toThrow(RateLimitError);

      await expect(
        df.get_on_behalf_of_token({ client_id: 'client_fail', client_secret: 'secA', subject: 'ref:x' })
      ).rejects.toThrow(InvalidDeveloperTokenError);
    });

    it('validate_token rejects OAuth Bearer and _requestOAuth maps authorization_pending to OAuthPendingError', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const body = String(init?.body || '');
        if (String(url).endsWith('/oauth/device_authorization')) {
          return mockJsonResponse({
            device_code: 'dc-pub',
            user_code: 'PUB-1',
            verification_uri: 'https://auth.diving-fish.com/device',
            expires_in: 600,
          });
        }
        if (body.includes('pending_code')) {
          return mockJsonResponse({ error: 'authorization_pending', error_description: 'waiting for user' }, 400);
        }
        return mockJsonResponse({ records: [] });
      });

      const client = new MaimaiClient();
      const df = new DivingFishProvider({ access_token: 'oauth-only' });

      await expect(
        df.validate_token(new PlayerIdentifier({ access_token: 'oauth-only' }), client)
      ).rejects.toThrow(InvalidPlayerIdentifierError);

      // Public OAuth client without client_secret
      const pubAuth = await df.start_device_authorization({ client_id: 'pub-client' }, client);
      expect(pubAuth.user_code).toBe('PUB-1');

      // authorization_pending -> OAuthPendingError with oauth_error preserved
      try {
        await df.exchange_oauth_token({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          client_id: 'pub-client',
          device_code: 'pending_code',
        }, client);
        expect.unreachable('should have thrown');
      } catch (err: any) {
        expect(err).toBeInstanceOf(OAuthPendingError);
        expect(err.oauth_error).toBe('authorization_pending');
      }
    });
  });

  describe('MaimaiClient high-level LXNS pass-throughs', () => {
    it('forwards heatmap, trend, score_history, collection_progress, courses, and course', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        const u = String(url);
        if (u.endsWith('/heatmap')) return mockJsonResponse({ success: true, data: { '2027-01-01': 3 } });
        if (u.includes('/trend')) return mockJsonResponse({ success: true, data: [{ total: 15000, standard_total: 10500, dx_total: 4500, date: '2027-01-01' }] });
        if (u.includes('/score/history')) return mockJsonResponse({ success: true, data: [] });
        if (u.includes('/plate/10')) return mockJsonResponse({ success: true, data: { id: 10, name: '霸将' } });
        if (u.includes('/course/list')) return mockJsonResponse({ courses: [{ id: 1, name: '初段', category: 'dan', life: 100, recover: 10, damage: { perfect: 0, great: 2, good: 3, miss: 5 } }] });
        if (u.includes('/course/1')) return mockJsonResponse({ id: 1, name: '初段', category: 'dan', life: 100, recover: 10, damage: { perfect: 0, great: 2, good: 3, miss: 5 } });
        return mockJsonResponse({ success: true, data: {} });
      });

      const client = new MaimaiClient();
      const lxns = new LXNSProvider();
      const ident = new PlayerIdentifier({ credentials: 'ut-token' });

      expect(await client.heatmap(ident, lxns)).toEqual({ '2027-01-01': 3 });
      expect((await client.trend(ident, lxns))[0].total).toBe(15000);
      expect(await client.score_history(ident, { song_id: 834, level_index: LevelIndex.MASTER, song_type: SongType.STANDARD }, lxns)).toEqual([]);
      expect((await client.collection_progress(ident, 'plate', 10, lxns)).name).toBe('霸将');
      expect((await client.courses(lxns))[0].name).toBe('初段');
      expect((await client.course(1, lxns)).name).toBe('初段');
    });
  });
});
