import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MaimaiClient,
  LXNSProvider,
  PlayerIdentifier,
  SongType,
  LevelIndex,
  FCType,
  FSType,
  RateType,
  Score,
  Song,
  SongDifficulty,
  InvalidDeveloperTokenError,
  InvalidPlayerIdentifierError,
  InvalidTokenError,
  PrivacyLimitationError,
  RateLimitError,
  MaimaiJsError,
} from "../src/index";

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("LXNSProvider", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: MaimaiClient;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    client = new MaimaiClient();
  });

  it("handles _ensure_friend_code error responses and missing friend_code", async () => {
    const provider = new LXNSProvider("dev-token");

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 404, message: "player not found" }, 404)
    );
    await expect(
      provider._ensure_friend_code(client, new PlayerIdentifier({ qq: 123456 }))
    ).rejects.toThrow(InvalidPlayerIdentifierError);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: true, code: 200, data: {} }, 200)
    );
    await expect(
      provider._ensure_friend_code(client, new PlayerIdentifier({ qq: 123456 }))
    ).rejects.toThrow(InvalidPlayerIdentifierError);
  });

  it("preserves UTAGE song IDs (> 100000) and normalizes DX IDs on serialization", async () => {
    const provider = new LXNSProvider("dev-token");

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        songs: [
          {
            id: 100421,
            title: "[协]Test Utage",
            artist: "Artist",
            genre: "宴会場",
            bpm: 180,
            version: 24000,
            difficulties: {
              standard: [],
              dx: [],
              utage: [
                {
                  type: "utage",
                  difficulty: 0,
                  level: "14?",
                  level_value: 14.0,
                  kanji: "协",
                  description: "desc",
                  is_buddy: true,
                  notes: {
                    left: { total: 100, tap: 50, hold: 20, slide: 10, touch: 10, break: 10 },
                    right: { total: 100, tap: 50, hold: 20, slide: 10, touch: 10, break: 10 },
                  },
                },
              ],
            },
          },
        ],
        genres: [],
        versions: [],
      })
    );

    const songs = await provider.get_songs(client);
    expect(songs).toHaveLength(1);
    const utageSong = songs[0];
    expect(utageSong.id).toBe(100421);
    expect(utageSong.difficulties.utage[0].total_notes).toBe(200);
    expect(utageSong.difficulties.utage[0].buddy_notes?.left_tap_num).toBe(50);

    // Serialize DX score with id 11234 -> should normalize to 1234; UTAGE 100421 stays 100421
    const dxScore = new Score({
      id: 11234,
      level_index: LevelIndex.MASTER,
      achievements: 100.5,
      fc: FCType.AP,
      fs: FSType.FSD,
      dx_score: 2000,
      dx_rating: 300,
      rate: RateType.SSSP,
      type: SongType.DX,
    });
    const utageScore = new Score({
      id: 100421,
      level_index: LevelIndex.BASIC,
      achievements: 100.0,
      dx_score: 1000,
      rate: RateType.SSS,
      type: SongType.UTAGE,
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        code: 200,
        data: [
          {
            id: 1234,
            song_name: "DX Song",
            level: "13+",
            level_index: 3,
            type: "dx",
            achievements: { old: 100.0, new: 100.5 },
            dx_rating: { old: 290, new: 300 },
            dx_score: { old: 1900, new: 2000 },
          },
        ],
      })
    );

    const changes = await provider.update_scores(
      new PlayerIdentifier({ friend_code: 123456789012345 }),
      [dxScore, utageScore],
      client
    );

    const [, init] = fetchMock.mock.calls[1];
    const sent = JSON.parse(init.body);
    expect(sent.scores[0].id).toBe(1234);
    expect(sent.scores[1].id).toBe(100421);
    expect(changes).toHaveLength(1);
    expect(changes[0].achievements?.new).toBe(100.5);
  });

  it("maps 401, 403, 404, 429, and public error envelopes properly", async () => {
    const provider = new LXNSProvider("dev-token");

    // 401 -> InvalidDeveloperTokenError for developer API
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 401, message: "invalid dev token" }, 401)
    );
    await expect(
      provider.get_player(new PlayerIdentifier({ friend_code: 12345 }), client)
    ).rejects.toThrow(InvalidDeveloperTokenError);

    // 401 -> InvalidTokenError for OAuth/personal API
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 401, message: "expired token" }, 401)
    );
    await expect(
      provider.get_player(new PlayerIdentifier({ access_token: "oauth-tok" }), client)
    ).rejects.toThrow(InvalidTokenError);

    // 403 -> PrivacyLimitationError
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 403, message: "forbidden" }, 403)
    );
    await expect(
      provider.get_player(new PlayerIdentifier({ friend_code: 12345 }), client)
    ).rejects.toThrow(PrivacyLimitationError);

    // 429 -> RateLimitError
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 429, message: "too many requests" }, 429)
    );
    await expect(
      provider.get_player(new PlayerIdentifier({ friend_code: 12345 }), client)
    ).rejects.toThrow(RateLimitError);

    // Public API error envelope
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ success: false, code: 500, message: "upstream failure" }, 500)
    );
    await expect(provider.get_songs(client)).rejects.toThrow(MaimaiJsError);
  });

  it("uses embedded items directly in get_player including trophy.id = -1", async () => {
    const provider = new LXNSProvider("dev-token");
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        code: 200,
        data: {
          name: "Tester",
          rating: 15500,
          friend_code: 1122334455,
          course_rank: 10,
          class_rank: 5,
          star: 120,
          trophy: { id: -1, name: "Custom Trophy", color: "Rainbow" },
          icon: { id: 101, name: "Icon 101", genre: "General" },
          name_plate: { id: 202, name: "Plate 202" },
          frame: { id: 303, name: "Frame 303" },
          upload_time: "2026-12-20T10:00:00Z",
        },
      })
    );

    const player = await provider.get_player(new PlayerIdentifier({ friend_code: 1122334455 }), client);
    expect(player.name).toBe("Tester");
    expect(player.trophy?.id).toBe(-1);
    expect(player.trophy?.color).toBe("Rainbow");
    expect(player.icon?.id).toBe(101);
    expect(player.name_plate?.id).toBe(202);
    expect(player.frame?.id).toBe(303);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // QQ lookup in get_player should also take only 1 HTTP request
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        code: 200,
        data: { name: "QQUser", rating: 14000, friend_code: 99887766, course_rank: 1, class_rank: 1, star: 10 },
      })
    );
    const qqPlayer = await provider.get_player(new PlayerIdentifier({ qq: 123456 }), client);
    expect(qqPlayer.name).toBe("QQUser");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("/api/v0/maimai/player/qq/123456");
  });

  it("deduplicates scores in get_scores_all and uses /user/maimai/player/scores for personal get_scores_best", async () => {
    const provider = new LXNSProvider("dev-token");

    // get_scores_all calls /scores AND /bests (to enrich/merge), then deduplicates
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: [
            { id: 100, type: "dx", level_index: 3, achievements: 99.5, dx_score: 1800, rate: "sssp" },
            { id: 100, type: "dx", level_index: 3, achievements: 100.2, dx_score: 1850, rate: "sss" },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: {
            standard_total: 0,
            dx_total: 300,
            standard: [],
            dx: [
              { id: 100, type: "dx", level_index: 3, achievements: 100.2, dx_score: 1850, dx_rating: 300, rate: "sss" },
            ],
          },
        })
      );

    const allScores = await provider.get_scores_all(new PlayerIdentifier({ friend_code: 12345 }), client);
    expect(allScores).toHaveLength(1);
    expect(allScores[0].achievements).toBe(100.2);

    // Personal API get_scores_best routes to /user/maimai/player/scores with X-User-Token
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        code: 200,
        data: [
          { id: 100, type: "dx", level_index: 3, achievements: 100.5, dx_score: 1900, rate: "sssp" },
        ],
      })
    );
    const personalBest = await provider.get_scores_best(
      new PlayerIdentifier({ credentials: "personal-token" }),
      client
    );
    expect(personalBest).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[2];
    expect(url).toContain("/api/v0/user/maimai/player/scores");
    expect(init.headers["X-User-Token"]).toBe("personal-token");
  });

  it("queries /bests?song_id=...&song_type=... in get_scores_one", async () => {
    const provider = new LXNSProvider("dev-token");
    const song = new Song({
      id: 834,
      title: "Test",
      artist: "A",
      genre: "G",
      bpm: 150,
      version: 24000,
      difficulties: {
        standard: [
          new SongDifficulty({
            type: SongType.STANDARD,
            level: "13",
            level_value: 13.0,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: 24000,
            tap_num: 300,
            hold_num: 100,
            slide_num: 50,
            touch_num: 0,
            break_num: 50,
          }),
        ],
        dx: [
          new SongDifficulty({
            type: SongType.DX,
            level: "13+",
            level_value: 13.7,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: 24000,
            tap_num: 300,
            hold_num: 100,
            slide_num: 100,
            touch_num: 50,
            break_num: 50,
          }),
        ],
        utage: [],
      },
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: [{ id: 834, type: "standard", level_index: 3, achievements: 100.1, dx_score: 1000, rate: "sss" }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: [{ id: 834, type: "dx", level_index: 3, achievements: 100.6, dx_score: 1200, rate: "sssp" }],
        })
      );

    const scores = await provider.get_scores_one(new PlayerIdentifier({ friend_code: 999 }), song, client);
    expect(scores).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toContain("/bests?song_id=834&song_type=standard");
    expect(fetchMock.mock.calls[1][0]).toContain("/bests?song_id=834&song_type=dx");
  });

  it("supports new LXNS endpoints (recents, bests/ap, trend, heatmap, trophy/list, course/list, assetUrl)", async () => {
    const provider = new LXNSProvider("dev-token");
    const oauthId = new PlayerIdentifier({ access_token: "oauth-token" });
    const devId = new PlayerIdentifier({ friend_code: 12345 });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: [{ id: 834, type: "dx", level_index: 3, achievements: 100.2, dx_score: 1500, rate: "sss", play_time: "2026-12-20T12:00:00Z" }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: { standard_total: 10000, dx_total: 5000, standard: [], dx: [] },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: [{ total: 15000, standard: 10000, dx: 5000, date: "2026-12-20" }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          code: 200,
          data: { "2026-12-20": 5 },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          trophies: [{ id: 1, name: "Trophy 1", color: "Gold" }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          courses: [{ id: 1, name: "Course 1", life: 100, recover: 0, great_damage: 1, good_damage: 2, miss_damage: 3, songs: [] }],
        })
      );

    const recents = await provider.get_records(oauthId, client);
    expect(recents).toHaveLength(1);
    expect(fetchMock.mock.calls[0][1].headers["Authorization"]).toBe("Bearer oauth-token");

    // bests/ap requires Developer API
    await expect(provider.get_scores_ap_best(oauthId, client)).rejects.toThrow(MaimaiJsError);
    const apBests = await provider.get_scores_ap_best(devId, client);
    expect(apBests.standard_total).toBe(10000);

    const trend = await provider.get_trend(oauthId, client, 25000);
    expect(trend[0].total).toBe(15000);
    expect(fetchMock.mock.calls[2][0]).toContain("version=25000");

    const heatmap = await provider.get_heatmap(oauthId, client);
    expect(heatmap["2026-12-20"]).toBe(5);

    const trophies = await provider.get_trophies(client);
    expect(trophies[1].name).toBe("Trophy 1");

    const courses = await provider.get_courses(client);
    expect(courses[0].name).toBe("Course 1");

    expect(LXNSProvider.assetUrl("jacket", 834)).toBe("https://assets2.lxns.net/maimai/jacket/834.png");
    expect(LXNSProvider.assetUrl("music", 834)).toBe("https://assets2.lxns.net/maimai/music/834.mp3");
  });
});
