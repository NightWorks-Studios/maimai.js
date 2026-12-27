import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MaimaiClient,
  MaimaiScores,
  MaimaiPlates,
  SimpleMemoryCache,
  Score,
  Song,
  SongDifficulty,
  SongType,
  LevelIndex,
  FCType,
  FSType,
  RateType,
  Version,
  current_version,
  ScoreCoefficient,
  YuzuProvider,
  extractCookiesFromSetCookie,
  wmdx_html2score,
  MaimaiJsError,
} from "../src/index";

describe("Core client, models, scoring, plates, parser, and cache", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("computes ScoreCoefficient.ra with CiRCLE AP +1 bonus (SSS+ only)", () => {
    expect(new ScoreCoefficient(100.5).ra(14.0)).toBe(315);
    expect(new ScoreCoefficient(100.5, FCType.AP).ra(14.0)).toBe(316);
    expect(new ScoreCoefficient(101.0, FCType.APP).ra(14.0)).toBe(316);
    // AP bonus must NOT apply below SSS+ (100.5%)
    expect(new ScoreCoefficient(100.0, FCType.AP).ra(14.0)).toBe(302);
  });

  it("handles Score._compare (achievements before dx_score) and non-mutating Score._join", () => {
    const a = new Score({
      id: 100,
      level_index: LevelIndex.MASTER,
      achievements: 100.5,
      fc: FCType.FC,
      fs: undefined,
      dx_score: 1800,
      dx_rating: 300,
      rate: RateType.SSSP,
      type: SongType.DX,
    });
    const b = new Score({
      id: 100,
      level_index: LevelIndex.MASTER,
      achievements: 100.2,
      fc: FCType.AP,
      fs: FSType.FSD,
      dx_score: 2100,
      dx_rating: 295,
      rate: RateType.SSS,
      type: SongType.DX,
    });

    expect(a._compare(b)).toBe(a);

    const joined = a._join(b);
    expect(joined).not.toBe(a);
    expect(joined.achievements).toBe(100.5);
    expect(joined.dx_score).toBe(2100);
    expect(joined.fc).toBe(FCType.AP);
    expect(joined.fs).toBe(FSType.FSD);
    expect(a.fc).toBe(FCType.FC);
    expect(a.dx_score).toBe(1800);
  });

  it("handles _calculate_dx_star zero-division and dx_score = 0", () => {
    expect(MaimaiScores._calculate_dx_star(0, 0)).toBe(0);
    expect(MaimaiScores._calculate_dx_star(0, 1500)).toBe(0);
    expect(MaimaiScores._calculate_dx_star(1455, 1500)).toBe(5);
  });

  it("splits B35/B15 using current_version instead of 19900", async () => {
    const client = new MaimaiClient();
    const oldSong = new Song({
      id: 101,
      title: "Old Song",
      artist: "A",
      genre: "G",
      bpm: 150,
      version: Version.MAIMAI_DX_UNIVERSE,
      difficulties: {
        standard: [],
        dx: [
          new SongDifficulty({
            type: SongType.DX,
            level: "14",
            level_value: 14.0,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: Version.MAIMAI_DX_UNIVERSE,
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
    const newSong = new Song({
      id: 102,
      title: "New Song",
      artist: "A",
      genre: "G",
      bpm: 150,
      version: current_version,
      difficulties: {
        standard: [],
        dx: [
          new SongDifficulty({
            type: SongType.DX,
            level: "14",
            level_value: 14.0,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: current_version,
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

    await client.songs(
      { _hash: () => "mock1", get_songs: async () => [oldSong, newSong] },
      null,
      null
    );

    const scoresObj = await new MaimaiScores(client).configure([
      new Score({
        id: 101,
        level_index: LevelIndex.MASTER,
        achievements: 100.5,
        dx_score: 1400,
        dx_rating: 315,
        rate: RateType.SSSP,
        type: SongType.DX,
      }),
      new Score({
        id: 102,
        level_index: LevelIndex.MASTER,
        achievements: 100.5,
        dx_score: 1400,
        dx_rating: 315,
        rate: RateType.SSSP,
        type: SongType.DX,
      }),
    ]);

    expect(scoresObj.scores_b35.map((s) => s.id)).toEqual([101]);
    expect(scoresObj.scores_b15.map((s) => s.id)).toEqual([102]);
  });

  it("evaluates MaimaiPlates correctly for SSS+ (rate=0) and 舞舞 (FSD/FSDP)", async () => {
    const client = new MaimaiClient();
    const song = new Song({
      id: 200,
      title: "Plate Song",
      artist: "A",
      genre: "G",
      bpm: 150,
      version: Version.MAIMAI_DX_UNIVERSE,
      difficulties: {
        standard: [],
        dx: [
          new SongDifficulty({
            type: SongType.DX,
            level: "13",
            level_value: 13.0,
            level_index: LevelIndex.MASTER,
            note_designer: "nd",
            version: Version.MAIMAI_DX_UNIVERSE,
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

    await client.songs(
      { _hash: () => "mock2", get_songs: async () => [song] },
      null,
      null
    );

    // SSS+ (RateType.SSSP === 0) must be recognized as cleared for 将
    const jiangPlate = await new MaimaiPlates(client)._configure("星将", [
      new Score({
        id: 200,
        level_index: LevelIndex.MASTER,
        achievements: 100.6,
        dx_score: 1400,
        rate: RateType.SSSP,
        type: SongType.DX,
      }),
    ]);
    expect(await jiangPlate.count_cleared()).toBe(1);
    expect(await jiangPlate.count_remained()).toBe(0);

    // 舞舞 requires FSD or FSDP (NOT FS)
    const maimaiWithFS = await new MaimaiPlates(client)._configure("星舞舞", [
      new Score({
        id: 200,
        level_index: LevelIndex.MASTER,
        achievements: 100.0,
        fs: FSType.FS,
        dx_score: 1400,
        rate: RateType.SSS,
        type: SongType.DX,
      }),
    ]);
    expect(await maimaiWithFS.count_cleared()).toBe(0);

    const maimaiWithFSD = await new MaimaiPlates(client)._configure("星舞舞", [
      new Score({
        id: 200,
        level_index: LevelIndex.MASTER,
        achievements: 100.0,
        fs: FSType.FSD,
        dx_score: 1400,
        rate: RateType.SSS,
        type: SongType.DX,
      }),
    ]);
    expect(await maimaiWithFSD.count_cleared()).toBe(1);
  });

  it("parses WeChat HTML icons (fsd/fsdp, < 3 icons)", () => {
    const html = `
      <div class="w_450 m_15 p_r f_0">
        <img src="https://maimai.wahlap.com/maimai-mobile/img/music_dx.png" class="music_kind_icon" />
        <form>
          <img src="https://maimai.wahlap.com/maimai-mobile/img/diff_master.png" />
          <div class="music_lv_block">13+</div>
          <div class="music_name_block">Test Track</div>
          <div class="music_score_block w_112">100.5000%</div>
          <div class="music_score_block w_190">1,800 / 2,000</div>
          <img src="https://maimai.wahlap.com/maimai-mobile/img/music_icon_fsdp.png" class="f_r" />
          <img src="https://maimai.wahlap.com/maimai-mobile/img/music_icon_sssp.png" class="f_r" />
        </form>
      </div>
    `;
    const scores = wmdx_html2score(html);
    expect(scores).toHaveLength(1);
    expect(scores[0].fs).toBe("fsdp");
    expect(scores[0].rate).toBe("sssp");
    expect(scores[0].fc).toBe("");
  });

  it("extracts cookies cleanly and handles invalid JSON in YuzuProvider without Body already read", async () => {
    expect(
      extractCookiesFromSetCookie("a=1; Path=/; HttpOnly, b=2; Secure; SameSite=Lax")
    ).toBe("a=1; b=2");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response("<html>502 Bad Gateway</html>", { status: 502 }))
    );

    const client = new MaimaiClient();
    const yuzu = new YuzuProvider();
    await expect(yuzu.get_aliases(client)).rejects.toThrow(MaimaiJsError);
  });

  it("supports TTL in multi_set and clear_namespace on SimpleMemoryCache", async () => {
    const cache = new SimpleMemoryCache();
    await cache.multi_set([["k1", "v1"], ["k2", "v2"]], "ns", 10);
    expect(await cache.get("k1", undefined, "ns")).toBe("v1");
    await cache.clear_namespace("ns");
    expect(await cache.get("k1", undefined, "ns")).toBeUndefined();
  });
});
