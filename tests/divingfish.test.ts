import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MaimaiClient,
  DivingFishProvider,
  PlayerIdentifier,
  SongType,
  LevelIndex,
  FCType,
  RateType,
  Score,
  Song,
  SongDifficulty,
  SongDifficultyUtage,
  DeprecatedEndpointError,
  InvalidDeveloperTokenError,
  InvalidPlayerIdentifierError,
  InvalidTokenError,
  PrivacyLimitationError,
  RateLimitError,
  Version,
  divingfish_to_version,
} from "../src/index";

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("DivingFishProvider", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: MaimaiClient;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    client = new MaimaiClient();
  });

  it("supports OAuth Bearer endpoints (/player/records, /player/record, /player/plate)", async () => {
    const provider = new DivingFishProvider({ access_token: "df-oauth-token" });
    const id = new PlayerIdentifier({ username: "alice" });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          records: [
            { song_id: 11234, level_index: 3, achievements: 100.5, fc: "ap", fs: "fsd", dxScore: 2000, ra: 300, rate: "sssp", type: "DX" },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          "11234": [
            { song_id: 11234, level_index: 3, achievements: 100.5, fc: "ap", fs: "fsd", dxScore: 2000, ra: 300, rate: "sssp", type: "DX" },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          verlist: [
            { id: 11234, level_index: 3, achievements: 100.5, fc: "ap", fs: "fsd", type: "DX" },
          ],
        })
      );

    const all = await provider.get_scores_all(id, client);
    expect(all).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/api/maimaidxprober/player/records");
    expect(fetchMock.mock.calls[0][1].headers["Authorization"]).toBe("Bearer df-oauth-token");

    const song = new Song({
      id: 1234,
      title: "Test",
      artist: "A",
      genre: "G",
      bpm: 150,
      version: 24000,
      difficulties: {
        standard: [],
        dx: [
          new SongDifficulty({
            type: SongType.DX,
            level: "13+",
            level_value: 13.7,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: 24000,
            tap_num: 250,
            hold_num: 100,
            slide_num: 100,
            touch_num: 25,
            break_num: 25,
          }),
        ],
        utage: [],
      },
    });

    const one = await provider.get_scores_one(id, song, client);
    expect(one).toHaveLength(1);
    expect(fetchMock.mock.calls[1][0]).toContain("/api/maimaidxprober/player/record");
    expect(fetchMock.mock.calls[1][1].headers["Authorization"]).toBe("Bearer df-oauth-token");

    const plate = await provider.get_plate_scores(id, ["maimai でらっくす"], client);
    expect(plate).toHaveLength(1);
    expect(fetchMock.mock.calls[2][0]).toContain("/api/maimaidxprober/player/plate");
    expect(fetchMock.mock.calls[2][1].headers["Authorization"]).toBe("Bearer df-oauth-token");
  });

  it("maps 410 Gone, 429, 401, 403, and error messages accurately", async () => {
    const provider = new DivingFishProvider("dev-tok");

    // 410 Gone -> DeprecatedEndpointError
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "endpoint deprecated" }, 410));
    await expect(
      provider.get_scores_all(new PlayerIdentifier({ username: "alice" }), client)
    ).rejects.toThrow(DeprecatedEndpointError);

    // 429 -> RateLimitError
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "rate limited" }, 429));
    await expect(
      provider.get_scores_all(new PlayerIdentifier({ username: "alice" }), client)
    ).rejects.toThrow(RateLimitError);

    // 403 -> PrivacyLimitationError
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "user privacy" }, 403));
    await expect(
      provider.get_scores_best(new PlayerIdentifier({ username: "alice" }), client)
    ).rejects.toThrow(PrivacyLimitationError);

    // 400 "开发者token" -> InvalidDeveloperTokenError
    fetchMock.mockResolvedValueOnce(jsonResponse({ msg: "开发者token有误" }, 400));
    await expect(
      provider.get_scores_all(new PlayerIdentifier({ username: "alice" }), client)
    ).rejects.toThrow(InvalidDeveloperTokenError);

    // 401 on Bearer -> InvalidTokenError
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "invalid bearer" }, 401));
    await expect(
      provider.get_scores_all(new PlayerIdentifier({ access_token: "bad-oauth" }), client)
    ).rejects.toThrow(InvalidTokenError);

    // 400 player not found -> InvalidPlayerIdentifierError
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "no such user" }, 400));
    await expect(
      provider.get_scores_best(new PlayerIdentifier({ username: "ghost" }), client)
    ).rejects.toThrow(InvalidPlayerIdentifierError);
  });

  it("deserializes chart_stats curves with fc_dist and preserves positional undefined slots", async () => {
    const provider = new DivingFishProvider();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        charts: {
          "11234": [
            {},
            {},
            {
              cnt: 100,
              diff: "13",
              fit_diff: 13.2,
              avg: 99.5,
              avg_dx: 1800,
              std_dev: 1.1,
              dist: [0, 0, 0, 0, 0, 0, 1, 2, 5, 10, 12, 20, 30, 20],
              fc_dist: [40, 20, 15, 15, 10],
            },
            {},
          ],
        },
      })
    );

    const curves = await provider.get_curves(client);
    const list = curves["1234_DX"];
    expect(list).toHaveLength(4);
    expect(list[0]).toBeUndefined();
    expect(list[1]).toBeUndefined();
    expect(list[2]).toBeDefined();
    expect(list[2]!.sample_size).toBe(100);
    expect(list[2]!.rate_sample_size[RateType.SSSP]).toBe(20);
    expect(list[2]!.rate_sample_size[RateType.SSS]).toBe(30);
    expect(list[2]!.fc_sample_size[FCType.FC]).toBe(20);
    expect(list[2]!.fc_sample_size[FCType.FCP]).toBe(15);
    expect(list[2]!.fc_sample_size[FCType.AP]).toBe(15);
    expect(list[2]!.fc_sample_size[FCType.APP]).toBe(10);
    expect(list[3]).toBeUndefined();
  });

  it("caches music_data with ETag and handles 304 Not Modified", async () => {
    const provider = new DivingFishProvider();
    const sampleMusic = [
      {
        id: "100421",
        title: "[协]Utage Song",
        type: "DX",
        ds: [14.0],
        level: ["14?"],
        cids: [100421],
        charts: [{ notes: [100, 20, 30, 10, 5], charter: "nd" }],
        basic_info: {
          title: "[协]Utage Song",
          artist: "Artist",
          genre: "宴会場",
          bpm: 180,
          release_date: "",
          from: "maimai でらっくす PRiSM PLUS",
          is_new: true,
        },
      },
    ];

    fetchMock
      .mockResolvedValueOnce(jsonResponse(sampleMusic, 200, { etag: '"v1"' }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    const first = await provider.get_songs(client);
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe(100421);
    expect(first[0].version).toBe(Version.MAIMAI_DX_PRISM_PLUS);

    const second = await provider.get_songs(client);
    expect(second).toHaveLength(1);
    expect(fetchMock.mock.calls[1][1].headers["If-None-Match"]).toBe('"v1"');
  });

  it("extracts jwt_token cleanly from Set-Cookie and serializes score without null or double [kanji]", async () => {
    const provider = new DivingFishProvider();
    const utageSong = new Song({
      id: 100421,
      title: "[协]Utage Song",
      artist: "A",
      genre: "宴会場",
      bpm: 180,
      version: 24000,
      difficulties: {
        standard: [],
        dx: [],
        utage: [
          new SongDifficultyUtage({
            type: SongType.UTAGE,
            level: "14?",
            level_value: 14.0,
            level_index: LevelIndex.BASIC,
            note_designer: "nd",
            version: 24000,
            tap_num: 50,
            hold_num: 20,
            slide_num: 10,
            touch_num: 10,
            break_num: 10,
            kanji: "协",
            description: "d",
            is_buddy: false,
            diff_id: 100421,
          }),
        ],
      },
    });

    expect(Array.from(utageSong.get_divingfish_ids())).toEqual([100421]);

    await client._cache.set("ids", [100421], undefined, "songs");
    await client._cache.set(100421, utageSong, undefined, "songs");
    await client._cache.set("provider", "test", undefined, "songs");

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { message: "登录成功" },
          200,
          { "set-cookie": "jwt_token=abc.def.ghi; Path=/; HttpOnly; SameSite=Lax" }
        )
      )
      .mockResolvedValueOnce(jsonResponse({ message: "更新成功" }, 200));

    const score = new Score({
      id: 100421,
      level_index: LevelIndex.BASIC,
      achievements: 100.0,
      dx_score: 500,
      rate: RateType.SSS,
      type: SongType.UTAGE,
    });

    await provider.update_scores(
      new PlayerIdentifier({ username: "u", credentials: "p" }),
      [score],
      client
    );

    const [, updateInit] = fetchMock.mock.calls[1];
    expect(updateInit.headers["Cookie"]).toBe("jwt_token=abc.def.ghi");
    const payload = JSON.parse(updateInit.body);
    expect(payload[0].fc).toBe("");
    expect(payload[0].fs).toBe("");
    expect(payload[0].title).toBe("[协]Utage Song");
  });

  it("allows OAuth Bearer on PlayerIdentifier without username/qq in get_player and get_scores_best", async () => {
    const provider = new DivingFishProvider();
    const oauthId = new PlayerIdentifier({ access_token: "df-oauth-only" });

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ username: "alice", nickname: "Alice", rating: 15000, additional_rating: 10 }))
      .mockResolvedValueOnce(jsonResponse({ charts: { dx: [], sd: [] } }));

    const player = await provider.get_player(oauthId, client);
    expect(player.name).toBe("alice");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({});

    const bests = await provider.get_scores_best(oauthId, client);
    expect(bests).toEqual([]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ b50: true });
  });

  it("maps DX PLUS versions and generates cover URLs", () => {
    expect(divingfish_to_version["maimai でらっくす PLUS"]).toBe(Version.MAIMAI_DX_PLUS);
    expect(divingfish_to_version["maimai でらっくす PRiSM PLUS"]).toBe(Version.MAIMAI_DX_PRISM_PLUS);
    expect(divingfish_to_version["maimai でらっくす CiRCLE PLUS"]).toBe(Version.MAIMAI_DX_CIRCLE_PLUS);
    expect(divingfish_to_version["maimai でらっくす MAGiCAL"]).toBe(Version.MAIMAI_DX_MAGICAL);
    expect(DivingFishProvider.coverUrl(834)).toBe("https://www.diving-fish.com/covers/00834.png");
  });
});
