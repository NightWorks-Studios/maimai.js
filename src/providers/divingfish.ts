import {
  ICurveProvider,
  IPlayerProvider,
  IScoreProvider,
  IScoreUpdateProvider,
  ISongProvider,
} from './base';
import {
  PlayerIdentifier,
  Score,
  Song,
  DivingFishPlayer,
  SongDifficulty,
  BuddyNotes,
  SongDifficultyUtage,
  CurveObject,
  DivingFishProfile,
  DivingFishRankingEntry,
  DivingFishProxyMeta,
  DivingFishValidateResult,
  DivingFishAgreementResult,
  DivingFishDeviceAuthorizationResponse,
  DivingFishOAuthTokenResponse,
  DivingFishDiffData,
  DivingFishChartStats,
  DivingFishVoteResultEntry,
  DivingFishVoteBoxPair,
  DivingFishVoteBoxSubmitResult,
  DivingFishMaidleGuessParams,
  DivingFishMaidleGuessResult,
  DivingFishMaidleAnswerResult,
} from '../models';
import {
  SongType,
  FCType,
  FSType,
  RateType,
  name_to_genre,
  divingfish_to_version,
  normalizeSongId,
} from '../enums';
import type { MaimaiClient, MaimaiSongs } from '../maimai';
import {
  MaimaiJsError,
  InvalidPlayerIdentifierError,
  PrivacyLimitationError,
  InvalidDeveloperTokenError,
  InvalidTokenError,
  InvalidJsonError,
  RateLimitError,
  DeprecatedEndpointError,
  OAuthPendingError,
} from '../exceptions';
import { extractCookiesFromSetCookie, safeReadJson, withTimeout } from '../utils/http';

export type DivingFishFilterValue = string | number | boolean | Array<string | number>;

export interface DivingFishRecordsFilter {
  version?: string | string[];
  plate?: string | string[];
  level_index?: number | string | Array<number | string>;
  difficulty?: number | string | Array<number | string>;
  type?: 'SD' | 'DX' | 'UTAGE' | string | string[];
  ds?: number | string;
  ra?: number | string;
  achievements?: number | string;
  dxScore?: number | string;
  dx_score?: number | string;
  bpm?: number | string;
  song_id?: number | string | Array<number | string>;
  id?: number | string | Array<number | string>;
  music_id?: number | string | Array<number | string>;
  title?: string;
  artist?: string;
  genre?: string | string[];
  charter?: string;
  release_date?: string;
  level?: string | string[];
  level_label?: string | string[];
  rate?: string | string[];
  fc?: string | string[];
  fs?: string | string[];
  is_new?: boolean | string;
  [key: string]: DivingFishFilterValue | undefined;
}

export interface DivingFishDeviceAuthParams {
  client_id: string;
  /** Optional for public OAuth clients (must be omitted for public clients). */
  client_secret?: string;
  scope?: string | string[];
  subject_ref?: string;
  binding_label?: string;
  handoff?: string;
}

export interface DivingFishOAuthTokenParams {
  grant_type: string;
  client_id: string;
  client_secret?: string;
  subject?: string;
  subject_ref?: string;
  confirmation_code?: string;
  device_code?: string;
  code?: string;
  redirect_uri?: string;
  refresh_token?: string;
  scope?: string | string[];
  [key: string]: string | string[] | undefined;
}

export class DivingFishProvider
  implements ISongProvider, IPlayerProvider, IScoreProvider, IScoreUpdateProvider, ICurveProvider
{
  developer_token?: string;
  access_token?: string;
  base_url = "https://www.diving-fish.com/api/maimaidxprober/";
  oauth_base_url = "https://auth.diving-fish.com/";

  private _musicDataEtag?: string;
  private _musicDataCache?: Song[];
  private _chartStatsEtag?: string;
  private _chartStatsCache?: DivingFishChartStats;
  private _maidleDataEtag?: string;
  private _maidleDataCache?: any;

  constructor(options?: string | { developer_token?: string; access_token?: string }) {
    if (typeof options === 'string') {
      this.developer_token = options;
    } else if (options) {
      this.developer_token = options.developer_token;
      this.access_token = options.access_token;
    }
  }

  get headers(): Record<string, string> {
    if (!this.developer_token) {
      throw new InvalidDeveloperTokenError("Developer token is not provided.");
    }
    return { "Developer-Token": this.developer_token };
  }

  _hash(): string {
    return `divingfish:${this.base_url}`;
  }

  static coverUrl(songId: number): string {
    return `https://www.diving-fish.com/covers/${String(songId).padStart(5, '0')}.png`;
  }

  private _fetchGet(client: MaimaiClient, url: string, options?: RequestInit): Promise<Response> {
    return (client as any)._client?.get
      ? (client as any)._client.get(url, options)
      : fetch(url, withTimeout(options, client._timeout));
  }

  private _fetchPost(client: MaimaiClient, url: string, options?: RequestInit): Promise<Response> {
    return (client as any)._client?.post
      ? (client as any)._client.post(url, options)
      : fetch(url, withTimeout({ method: 'POST', ...options }, client._timeout));
  }

  private _fetchPut(client: MaimaiClient, url: string, options?: RequestInit): Promise<Response> {
    return (client as any)._client?.put
      ? (client as any)._client.put(url, options)
      : fetch(url, withTimeout({ method: 'PUT', ...options }, client._timeout));
  }

  private _fetchDelete(client: MaimaiClient, url: string, options?: RequestInit): Promise<Response> {
    return (client as any)._client?.delete
      ? (client as any)._client.delete(url, options)
      : fetch(url, withTimeout({ method: 'DELETE', ...options }, client._timeout));
  }

  private _resolveBearerToken(identifier?: PlayerIdentifier): string | undefined {
    if (identifier?.access_token && identifier.access_token.trim().length > 0) {
      return identifier.access_token.trim();
    }
    if (identifier?.auth_type === 'oauth' && typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0) {
      return identifier.credentials.trim();
    }
    if (this.access_token && this.access_token.trim().length > 0) {
      return this.access_token.trim();
    }
    return undefined;
  }

  async login(username: string, password: string, client: MaimaiClient): Promise<string> {
    const login_resp = await this._fetchPost(client, this.base_url + "login", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    await this._check_response_player(login_resp);
    const cookie = extractCookiesFromSetCookie(login_resp.headers.get("set-cookie"), ["jwt_token"]);
    if (!cookie) {
      // Fallback: extract any name=value pairs if cookie name changed
      return extractCookiesFromSetCookie(login_resp.headers.get("set-cookie"));
    }
    return cookie;
  }

  private async _loginForCookie(username: string, password: string, client: MaimaiClient): Promise<string> {
    return this.login(username, password, client);
  }

  private async _resolveCookie(identifier: PlayerIdentifier, client: MaimaiClient, cookie?: string): Promise<string> {
    if (cookie && cookie.trim().length > 0) return cookie.trim();
    if (!identifier.username || typeof identifier.credentials !== 'string') {
      throw new InvalidPlayerIdentifierError("Username and password (or a session cookie) are required.");
    }
    return this._loginForCookie(identifier.username, identifier.credentials, client);
  }

  private static _buildRecordsQueryString(filters?: DivingFishRecordsFilter): string {
    if (!filters) return "";
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) {
        for (const item of v) {
          params.append(k, String(item));
        }
      } else {
        params.set(k, String(v));
      }
    }
    return params.toString();
  }

  static _deser_song(song: any): Song {
    const rawId = parseInt(song.id, 10);
    return new Song({
      id: normalizeSongId(rawId),
      title: rawId !== 383 ? song.basic_info.title : "Link",
      artist: song.basic_info.artist,
      genre: name_to_genre[song.basic_info.genre] ?? song.basic_info.genre,
      bpm: song.basic_info.bpm,
      map: undefined,
      rights: undefined,
      aliases: undefined,
      version: divingfish_to_version[song.basic_info.from],
      disabled: false,
      difficulties: { standard: [], dx: [], utage: [] },
    });
  }

  static _deser_diffs(song: any): SongDifficulty[] {
    const song_id = parseInt(song.id, 10);
    const song_type = SongType.fromId(song_id);
    const diffs: SongDifficulty[] = [];

    if (song_type === SongType.STANDARD || song_type === SongType.DX) {
      for (let idx = 0; idx < (Array.isArray(song.charts) ? song.charts.length : 0); idx++) {
        const chart = song.charts[idx];
        const notes = Array.isArray(chart?.notes) ? chart.notes : [];
        let touch_num = 0;
        let break_num = 0;
        if (song_type === SongType.DX) {
          touch_num = notes[3] || 0;
          break_num = notes[4] || 0;
        } else {
          break_num = notes[3] || 0;
        }

        diffs.push(
          new SongDifficulty({
            type: song_type,
            level: song.level[idx],
            level_value: song.ds[idx],
            level_index: idx,
            note_designer: chart?.charter,
            version: divingfish_to_version[song.basic_info.from],
            tap_num: notes[0] || 0,
            hold_num: notes[1] || 0,
            slide_num: notes[2] || 0,
            touch_num,
            break_num,
            curve: undefined,
          })
        );
      }
    } else if (song_type === SongType.UTAGE && song.charts.length > 0) {
      const first_diff = song.charts[0];
      const second_diff = song.charts.length > 1 ? song.charts[1] : null;
      let buddy_notes: BuddyNotes | undefined;

      if (second_diff) {
        buddy_notes = {
          left_tap_num: first_diff.notes[0] || 0,
          left_hold_num: first_diff.notes[1] || 0,
          left_slide_num: first_diff.notes[2] || 0,
          left_touch_num: first_diff.notes[3] || 0,
          left_break_num: first_diff.notes[4] || 0,
          right_tap_num: second_diff.notes[0] || 0,
          right_hold_num: second_diff.notes[1] || 0,
          right_slide_num: second_diff.notes[2] || 0,
          right_touch_num: second_diff.notes[3] || 0,
          right_break_num: second_diff.notes[4] || 0,
        };
      }

      const rawTitle: string = song.basic_info?.title || "";
      const kanjiMatch = rawTitle.match(/^\[([^\]]+)\]/);

      diffs.push(
        new SongDifficultyUtage({
          diff_id: song_id,
          kanji: kanjiMatch ? kanjiMatch[1] : rawTitle.substring(1, 2),
          description: "LET'S PARTY!",
          is_buddy: song.charts.length === 2,
          type: song_type,
          level: song.level[0],
          level_value: song.ds[0],
          level_index: 0,
          note_designer: first_diff.charter,
          version: divingfish_to_version[song.basic_info.from],
          tap_num: (first_diff.notes[0] || 0) + (second_diff ? second_diff.notes[0] || 0 : 0),
          hold_num: (first_diff.notes[1] || 0) + (second_diff ? second_diff.notes[1] || 0 : 0),
          slide_num: (first_diff.notes[2] || 0) + (second_diff ? second_diff.notes[2] || 0 : 0),
          touch_num: (first_diff.notes[3] || 0) + (second_diff ? second_diff.notes[3] || 0 : 0),
          break_num: (first_diff.notes[4] || 0) + (second_diff ? second_diff.notes[4] || 0 : 0),
          buddy_notes,
          curve: undefined,
        })
      );
    }
    return diffs;
  }

  static _deser_score(score: any): Score | undefined {
    if (!score || typeof score !== 'object') return undefined;
    const rawSongId = score.song_id ?? score.id;
    const songId = typeof rawSongId === 'number' ? rawSongId : parseInt(rawSongId, 10);
    if (Number.isNaN(songId)) return undefined;
    const songType = SongType.fromId(songId);
    const rate =
      typeof score.rate === 'string' && score.rate.length > 0
        ? (RateType as any)[score.rate.toUpperCase()]
        : undefined;

    return new Score({
      id: normalizeSongId(songId, songType),
      song_name: score.title,
      level: score.level,
      level_index: score.level_index,
      achievements: score.achievements,
      fc: score.fc ? (FCType as any)[score.fc.toUpperCase()] : undefined,
      fs: score.fs ? (FSType as any)[String(score.fs).toUpperCase().replace('FDX', 'FSD')] : undefined,
      dx_score: score.dxScore,
      dx_rating: score.ra,
      play_count: undefined,
      play_time: undefined,
      rate,
      type: songType,
    });
  }

  static async _ser_score(score: Score, songs: MaimaiSongs): Promise<any> {
    const song = await songs.by_id(normalizeSongId(score.id, score.type));
    if (!song) return null;

    let song_title = song.id === 383 ? "Link(CoF)" : song.title;
    if (score.type === SongType.UTAGE) {
      const diff = song.get_difficulty(score.type, score.id) as SongDifficultyUtage | undefined;
      if (diff && !song_title.startsWith('[')) {
        song_title = `[${diff.kanji}]${song_title}`;
      }
    }

    return {
      title: song_title,
      level_index: score.level_index as number,
      achievements: score.achievements,
      fc: score.fc !== undefined ? FCType[score.fc].toLowerCase() : "",
      fs: score.fs !== undefined ? FSType[score.fs].toLowerCase() : "",
      dxScore: score.dx_score,
      type: score.type === SongType.STANDARD ? "SD" : score.type === SongType.DX ? "DX" : "UTAGE",
    };
  }

  static _deser_curve(chart: any): CurveObject {
    const rateValues = Object.values(RateType).filter((v): v is number => typeof v === 'number');
    const fcValues = Object.values(FCType).filter((v): v is number => typeof v === 'number');

    const rate_sample_size: Record<number, number> = {};
    if (Array.isArray(chart.dist)) {
      rateValues.forEach((val, idx) => {
        rate_sample_size[val] = chart.dist[13 - idx];
      });
    }

    const fc_sample_size: Record<number, number> = {};
    if (Array.isArray(chart.fc_dist)) {
      // fc_dist is [none, fc, fcp, ap, app]; FCType numeric values are [APP=0, AP=1, FCP=2, FC=3]
      fcValues.forEach((val, idx) => {
        fc_sample_size[val] = chart.fc_dist[4 - idx];
      });
    }

    return {
      sample_size: parseInt(chart.cnt, 10),
      fit_level_value: chart.fit_diff,
      avg_achievements: chart.avg,
      stdev_achievements: chart.std_dev,
      avg_dx_score: chart.avg_dx,
      rate_sample_size,
      fc_sample_size,
    };
  }

  async _check_response_player(resp: Response): Promise<any> {
    const { text, json: resp_json } = await safeReadJson(resp);

    if (resp.status === 410) {
      throw new DeprecatedEndpointError(
        resp_json?.message || resp_json?.msg || "This Diving-Fish endpoint has been retired (410 Gone). Migrate to OAuth Bearer endpoints.",
        410
      );
    }
    if (resp.status === 429) {
      throw new RateLimitError(resp_json?.message || resp_json?.msg || "Diving-Fish rate limit / quota exceeded", 429);
    }

    if (resp_json === null) {
      if (!resp.ok) {
        throw new MaimaiJsError(text || `HTTP Error ${resp.status}`, resp.status);
      }
      throw new InvalidJsonError(text || `Invalid JSON response (HTTP ${resp.status})`, resp.status);
    }

    const errMsg: string | undefined = resp_json.message ?? resp_json.msg;

    if (errMsg && ["请先联系水鱼申请开发者token", "开发者token有误", "开发者token被禁用"].includes(errMsg)) {
      throw new InvalidDeveloperTokenError(errMsg, resp.status);
    }
    if (errMsg && ["导入token有误", "尚未登录", "会话过期"].includes(errMsg)) {
      throw new InvalidTokenError(errMsg, resp.status);
    }
    if (resp.status === 401) {
      throw new InvalidTokenError(errMsg || "Unauthorized (invalid or expired token)", 401);
    }
    if (resp.status === 403) {
      throw new PrivacyLimitationError(errMsg || "Forbidden (privacy setting, missing scope, or user agreement required)", 403);
    }
    if (resp.status === 400) {
      throw new InvalidPlayerIdentifierError(errMsg || "Bad request or user does not exist", 400);
    }
    if (!resp.ok) {
      throw new MaimaiJsError(errMsg || `HTTP Error ${resp.status}`, resp.status);
    }
    return resp_json;
  }

  async get_songs(client: MaimaiClient): Promise<Song[]> {
    const reqHeaders: Record<string, string> = {};
    if (this._musicDataEtag && this._musicDataCache) {
      reqHeaders["If-None-Match"] = this._musicDataEtag;
    }

    const resp = await this._fetchGet(client, this.base_url + "music_data", { headers: reqHeaders });
    if (resp.status === 304 && this._musicDataCache) {
      return this._musicDataCache;
    }
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);

    const { text, json: resp_json } = await safeReadJson(resp);
    if (!Array.isArray(resp_json)) {
      throw new InvalidJsonError(text || "Invalid music_data response", resp.status);
    }

    const songs_unique: Record<number, Song> = {};
    for (const song of resp_json) {
      const rawId = parseInt(song.id, 10);
      const song_type = SongType.fromId(rawId);
      const song_key = normalizeSongId(rawId, song_type);

      if (!songs_unique[song_key]) {
        songs_unique[song_key] = DivingFishProvider._deser_song(song);
      }
      const difficulties = (songs_unique[song_key].difficulties as any)[song_type];
      if (difficulties) difficulties.push(...DivingFishProvider._deser_diffs(song));
    }

    const result = Object.values(songs_unique);
    const etag = resp.headers.get("etag");
    if (etag) {
      this._musicDataEtag = etag;
      this._musicDataCache = result;
    }
    return result;
  }

  async get_player(identifier: PlayerIdentifier, client: MaimaiClient): Promise<DivingFishPlayer> {
    const bearer = this._resolveBearerToken(identifier);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (bearer) headers["Authorization"] = `Bearer ${bearer}`;

    const body = bearer ? {} : identifier._as_diving_fish();
    const resp = await this._fetchPost(client, this.base_url + "query/player", {
      headers,
      body: JSON.stringify(body),
    });
    const resp_json = await this._check_response_player(resp);
    return new DivingFishPlayer({
      name: resp_json.username,
      rating: resp_json.rating,
      nickname: resp_json.nickname,
      plate: resp_json.plate,
      additional_rating: resp_json.additional_rating,
    });
  }

  async get_scores_all(
    identifier: PlayerIdentifier,
    client: MaimaiClient,
    filters?: DivingFishRecordsFilter
  ): Promise<Score[]> {
    const bearer = this._resolveBearerToken(identifier);
    const qs = DivingFishProvider._buildRecordsQueryString(filters);
    const recordsUrl = this.base_url + `player/records${qs ? `?${qs}` : ""}`;
    let resp: Response;

    if (bearer) {
      resp = await this._fetchGet(client, recordsUrl, {
        headers: { Authorization: `Bearer ${bearer}` },
      });
    } else if (identifier.username && typeof identifier.credentials === 'string') {
      const cookie = await this._loginForCookie(identifier.username, identifier.credentials, client);
      resp = await this._fetchGet(client, recordsUrl, {
        headers: { Cookie: cookie },
      });
    } else if (!identifier.username && typeof identifier.credentials === 'string') {
      resp = await this._fetchGet(client, recordsUrl, {
        headers: { "Import-Token": identifier.credentials },
      });
    } else {
      // Legacy Developer-Token path (retiring 2027-01-01 -> 410 Gone)
      const params = new URLSearchParams(identifier._as_diving_fish() as any).toString();
      resp = await this._fetchGet(client, this.base_url + "dev/player/records?" + params, {
        headers: this.headers,
      });
    }

    const resp_json = await this._check_response_player(resp);
    return (resp_json.records || [])
      .map((s: any) => DivingFishProvider._deser_score(s))
      .filter((s: any): s is Score => Boolean(s));
  }

  async get_scores_best(identifier: PlayerIdentifier, client: MaimaiClient): Promise<Score[]> {
    const bearer = this._resolveBearerToken(identifier);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (bearer) headers["Authorization"] = `Bearer ${bearer}`;

    const body = bearer ? { b50: true } : { b50: true, ...identifier._as_diving_fish() };
    const resp = await this._fetchPost(client, this.base_url + "query/player", {
      headers,
      body: JSON.stringify(body),
    });
    const resp_json = await this._check_response_player(resp);
    return [...(resp_json.charts?.sd || []), ...(resp_json.charts?.dx || [])]
      .map((s: any) => DivingFishProvider._deser_score(s))
      .filter((s: any): s is Score => Boolean(s));
  }

  async get_scores_one(identifier: PlayerIdentifier, song: Song, client: MaimaiClient): Promise<Score[]> {
    const music_id = Array.from(song.get_divingfish_ids());
    const bearer = this._resolveBearerToken(identifier);

    let resp: Response;
    if (bearer) {
      resp = await this._fetchPost(client, this.base_url + "player/record", {
        headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        body: JSON.stringify({ music_id }),
      });
    } else if (this.developer_token) {
      // Legacy Developer-Token path (retiring 2027-01-01 -> 410 Gone)
      resp = await this._fetchPost(client, this.base_url + "dev/player/record", {
        headers: { ...this.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ music_id, ...identifier._as_diving_fish() }),
      });
    } else {
      const allScores = await this.get_scores_all(identifier, client);
      return allScores.filter(s => normalizeSongId(s.id, s.type) === song.id);
    }

    const resp_json = await this._check_response_player(resp);
    const scores: Score[] = [];
    for (const scoreList of Object.values(resp_json) as any[]) {
      if (!Array.isArray(scoreList)) continue;
      for (const s of scoreList) {
        const deser = DivingFishProvider._deser_score(s);
        if (deser) scores.push(deser);
      }
    }
    return scores;
  }

  async get_plate_scores(identifier: PlayerIdentifier, versions: string[], client: MaimaiClient): Promise<Score[]> {
    const bearer = this._resolveBearerToken(identifier);
    if (!bearer) {
      throw new InvalidTokenError("OAuth Bearer access_token is required for POST /player/plate.");
    }
    const resp = await this._fetchPost(client, this.base_url + "player/plate", {
      headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify({ version: versions }),
    });
    const resp_json = await this._check_response_player(resp);
    return (resp_json.verlist || [])
      .map((s: any) => DivingFishProvider._deser_score(s))
      .filter((s: any): s is Score => Boolean(s));
  }

  private async _resolveWriteHeaders(identifier: PlayerIdentifier, client: MaimaiClient, allowImportToken: boolean = true): Promise<Record<string, string>> {
    const bearer = this._resolveBearerToken(identifier);
    if (bearer) {
      return { Authorization: `Bearer ${bearer}` };
    }
    if (identifier.username && typeof identifier.credentials === 'string') {
      const cookie = await this._loginForCookie(identifier.username, identifier.credentials, client);
      return { Cookie: cookie };
    }
    if (!identifier.username && typeof identifier.credentials === 'string') {
      return { "Import-Token": identifier.credentials };
    }
    throw new InvalidPlayerIdentifierError("OAuth access_token, username+password, or Import-Token is required.");
  }

  async update_scores(identifier: PlayerIdentifier, scores: Iterable<Score>, client: MaimaiClient): Promise<any> {
    const authHeaders = await this._resolveWriteHeaders(identifier, client);
    const maimai_songs = await client.songs();

    const scores_json = [];
    for (const score of scores) {
      const s = await DivingFishProvider._ser_score(score, maimai_songs);
      if (s) scores_json.push(s);
    }

    const resp = await this._fetchPost(client, this.base_url + "player/update_records", {
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify(scores_json),
    });
    return await this._check_response_player(resp);
  }

  async update_score_one(identifier: PlayerIdentifier, score: Score, client: MaimaiClient): Promise<any> {
    const authHeaders = await this._resolveWriteHeaders(identifier, client);
    const maimai_songs = await client.songs();
    const score_json = await DivingFishProvider._ser_score(score, maimai_songs);
    if (!score_json) {
      throw new MaimaiJsError(`Song not found for score id ${score.id}`);
    }
    const resp = await this._fetchPost(client, this.base_url + "player/update_record", {
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify(score_json),
    });
    return await this._check_response_player(resp);
  }

  async update_scores_html(identifier: PlayerIdentifier, html: string, client: MaimaiClient): Promise<any> {
    const authHeaders = await this._resolveWriteHeaders(identifier, client);
    const resp = await this._fetchPost(client, this.base_url + "player/update_records_html", {
      headers: { ...authHeaders, "Content-Type": "text/plain" },
      body: html,
    });
    return await this._check_response_player(resp);
  }

  async delete_scores(identifier: PlayerIdentifier, client: MaimaiClient): Promise<any> {
    const authHeaders = await this._resolveWriteHeaders(identifier, client);
    const resp = await this._fetchDelete(client, this.base_url + "player/delete_records", {
      headers: authHeaders,
    });
    return await this._check_response_player(resp);
  }

  async get_profile(
    identifier: PlayerIdentifier,
    client: MaimaiClient,
    cookie?: string
  ): Promise<DivingFishProfile> {
    const resolvedCookie = await this._resolveCookie(identifier, client, cookie);
    const resp = await this._fetchGet(client, this.base_url + "player/profile", {
      headers: { Cookie: resolvedCookie },
    });
    return await this._check_response_player(resp);
  }

  async update_profile(
    identifier: PlayerIdentifier,
    profile: Partial<DivingFishProfile>,
    client: MaimaiClient,
    cookie?: string
  ): Promise<DivingFishProfile> {
    const resolvedCookie = await this._resolveCookie(identifier, client, cookie);
    const resp = await this._fetchPost(client, this.base_url + "player/profile", {
      headers: { Cookie: resolvedCookie, "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    return await this._check_response_player(resp);
  }

  /**
   * Validate a Diving-Fish session cookie or Import-Token via `GET /player/validate`.
   * Note: Diving-Fish backend uses `@login_or_token_required` and does NOT accept OAuth Bearer tokens here.
   */
  async validate_token(
    identifier: PlayerIdentifier,
    client: MaimaiClient,
    cookie?: string
  ): Promise<DivingFishValidateResult> {
    let headers: Record<string, string>;
    if (cookie && cookie.trim().length > 0) {
      headers = { Cookie: cookie.trim() };
    } else if (identifier.username && typeof identifier.credentials === 'string') {
      const resolvedCookie = await this._loginForCookie(identifier.username, identifier.credentials, client);
      headers = { Cookie: resolvedCookie };
    } else if (!identifier.username && typeof identifier.credentials === 'string' && identifier.auth_type !== 'oauth') {
      headers = { "Import-Token": identifier.credentials };
    } else {
      throw new InvalidPlayerIdentifierError(
        "GET /player/validate only accepts a session cookie, username+password, or Import-Token (OAuth Bearer is not supported)."
      );
    }
    const resp = await this._fetchGet(client, this.base_url + "player/validate", { headers });
    return await this._check_response_player(resp);
  }

  async get_agreement(
    identifier: PlayerIdentifier,
    client: MaimaiClient,
    cookie?: string
  ): Promise<DivingFishAgreementResult> {
    const resolvedCookie = await this._resolveCookie(identifier, client, cookie);
    const resp = await this._fetchGet(client, this.base_url + "player/agreement", {
      headers: { Cookie: resolvedCookie },
    });
    return await this._check_response_player(resp);
  }

  async set_agreement(
    identifier: PlayerIdentifier,
    accept_agreement: boolean,
    client: MaimaiClient,
    cookie?: string
  ): Promise<{ message: string }> {
    const resolvedCookie = await this._resolveCookie(identifier, client, cookie);
    const resp = await this._fetchPost(client, this.base_url + "player/agreement", {
      headers: { Cookie: resolvedCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ accept_agreement }),
    });
    return await this._check_response_player(resp);
  }

  async refresh_import_token(
    identifier: PlayerIdentifier,
    client: MaimaiClient,
    cookie?: string
  ): Promise<{ token: string; [key: string]: any }> {
    const resolvedCookie = await this._resolveCookie(identifier, client, cookie);
    const resp = await this._fetchPut(client, this.base_url + "player/import_token", {
      headers: { Cookie: resolvedCookie },
    });
    return await this._check_response_player(resp);
  }

  async get_proxy_meta(client: MaimaiClient): Promise<DivingFishProxyMeta> {
    const resp = await this._fetchGet(client, this.base_url + "proxy_meta");
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);
    const { text, json } = await safeReadJson(resp);
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new InvalidJsonError(text || "Invalid proxy_meta response", resp.status);
    }
    return json;
  }

  async get_hot_music(client: MaimaiClient): Promise<Record<string, number>> {
    const resp = await this._fetchGet(client, this.base_url + "hot_music");
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);
    const { text, json } = await safeReadJson(resp);
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new InvalidJsonError(text || "Invalid hot_music response", resp.status);
    }
    return json;
  }

  // --- Vote Box & Maidle Fun Endpoints ---

  async get_vote_result(client: MaimaiClient): Promise<DivingFishVoteResultEntry[]> {
    const resp = await this._fetchGet(client, this.base_url + "vote_result");
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);
    const { text, json } = await safeReadJson(resp);
    if (!Array.isArray(json)) {
      throw new InvalidJsonError(text || "Invalid vote_result response", resp.status);
    }
    return json;
  }

  async get_vote_box(client: MaimaiClient): Promise<DivingFishVoteBoxPair> {
    const resp = await this._fetchGet(client, this.base_url + "vote_box");
    return await this._check_response_player(resp);
  }

  async submit_vote_box(
    token: string,
    vote: 1 | 2 | 3,
    client: MaimaiClient
  ): Promise<DivingFishVoteBoxSubmitResult> {
    const resp = await this._fetchPost(client, this.base_url + "vote_box", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, vote }),
    });
    return await this._check_response_player(resp);
  }

  async get_maidle_data(client: MaimaiClient): Promise<any> {
    const reqHeaders: Record<string, string> = {};
    if (this._maidleDataEtag && this._maidleDataCache !== undefined) {
      reqHeaders["If-None-Match"] = this._maidleDataEtag;
    }
    const resp = await this._fetchGet(client, this.base_url + "maidle/data", { headers: reqHeaders });
    if (resp.status === 304 && this._maidleDataCache !== undefined) {
      return this._maidleDataCache;
    }
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);
    const { text, json } = await safeReadJson(resp);
    if (json === null) {
      throw new InvalidJsonError(text || "Invalid maidle/data response", resp.status);
    }
    const etag = resp.headers.get("etag");
    if (etag) {
      this._maidleDataEtag = etag;
      this._maidleDataCache = json;
    }
    return json;
  }

  async maidle_guess(
    params: DivingFishMaidleGuessParams,
    client: MaimaiClient
  ): Promise<DivingFishMaidleGuessResult> {
    const resp = await this._fetchPost(client, this.base_url + "maidle/single", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    return await this._check_response_player(resp);
  }

  async maidle_answer(uuid: string, client: MaimaiClient): Promise<DivingFishMaidleAnswerResult> {
    const resp = await this._fetchPost(client, this.base_url + "maidle/answer", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uuid }),
    });
    return await this._check_response_player(resp);
  }

  async get_test_data(client: MaimaiClient): Promise<Score[]> {
    const resp = await this._fetchGet(client, this.base_url + "player/test_data");
    const resp_json = await this._check_response_player(resp);
    return (resp_json.records || [])
      .map((s: any) => DivingFishProvider._deser_score(s))
      .filter((s: any): s is Score => Boolean(s));
  }

  async get_rating_ranking(client: MaimaiClient): Promise<DivingFishRankingEntry[]> {
    const resp = await this._fetchGet(client, this.base_url + "rating_ranking");
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);
    const { text, json } = await safeReadJson(resp);
    if (!Array.isArray(json)) {
      throw new InvalidJsonError(text || "Invalid rating_ranking response", resp.status);
    }
    return json;
  }

  async get_chart_stats(client: MaimaiClient): Promise<DivingFishChartStats> {
    const reqHeaders: Record<string, string> = {};
    if (this._chartStatsEtag && this._chartStatsCache) {
      reqHeaders["If-None-Match"] = this._chartStatsEtag;
    }

    const resp = await this._fetchGet(client, this.base_url + "chart_stats", { headers: reqHeaders });
    if (resp.status === 304 && this._chartStatsCache) {
      return this._chartStatsCache;
    }
    if (!resp.ok) throw new MaimaiJsError(`HTTP Error ${resp.status}`, resp.status);

    const { text, json: resp_json } = await safeReadJson(resp);
    if (!resp_json || typeof resp_json.charts !== 'object') {
      throw new InvalidJsonError(text || "Invalid chart_stats response", resp.status);
    }

    const charts: Record<string, (CurveObject | undefined)[]> = {};
    for (const [idx, chartList] of Object.entries(resp_json.charts)) {
      const idx_int = parseInt(idx, 10);
      const song_type = SongType.fromId(idx_int);
      const key_idx = normalizeSongId(idx_int, song_type);
      const key = `${key_idx}_${song_type.toUpperCase()}`;

      // Preserve positional slots (index === level_index) so empty `{}` never shifts higher difficulties
      charts[key] = (chartList as any[]).map(c =>
        c && Object.keys(c).length > 0 ? DivingFishProvider._deser_curve(c) : undefined
      );
    }

    const diff_data: Record<string, DivingFishDiffData> =
      resp_json.diff_data && typeof resp_json.diff_data === 'object' ? resp_json.diff_data : {};
    const stats: DivingFishChartStats = { charts, diff_data };

    const etag = resp.headers.get("etag");
    if (etag) {
      this._chartStatsEtag = etag;
      this._chartStatsCache = stats;
    }
    return stats;
  }

  async get_curves(client: MaimaiClient): Promise<Record<string, (CurveObject | undefined)[]>> {
    const stats = await this.get_chart_stats(client);
    return stats.charts;
  }

  // --- OAuth 2.0 / Device Authorization Helpers (auth.diving-fish.com) ---

  static async computeSubjectRef(client_id: string, external_id: string | number): Promise<string> {
    const input = `${client_id}:${String(external_id).trim()}`;
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto?.subtle) {
      const data = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
    }
    const nodeCrypto = await import("node:crypto");
    return nodeCrypto.createHash("sha256").update(input, "utf8").digest("hex");
  }

  private async _requestOAuth(
    endpoint: string,
    formParams: Record<string, string | string[] | undefined>,
    client?: MaimaiClient
  ): Promise<any> {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(formParams)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        const joined = v.join(" ").trim();
        if (joined.length > 0) body.set(k, joined);
      } else {
        body.set(k, v);
      }
    }

    const url = this.oauth_base_url.replace(/\/+$/, "") + "/" + endpoint.replace(/^\/+/, "");
    const init: RequestInit = {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    };
    const resp = client
      ? await this._fetchPost(client, url, init)
      : await fetch(url, withTimeout(init, 30000));

    const { text, json } = await safeReadJson(resp);
    if (resp.ok && json && typeof json === 'object') {
      return json;
    }

    const error = typeof json?.error === 'string' ? json.error : "";
    const desc = typeof json?.error_description === 'string' ? json.error_description : "";
    const msg = desc || error || text || `Diving-Fish OAuth error (HTTP ${resp.status})`;

    const oauthErr = error || undefined;
    if (error === "authorization_pending") {
      throw new OAuthPendingError(msg, resp.status, undefined, oauthErr);
    }
    if (resp.status === 429 || error === "slow_down") {
      throw new RateLimitError(msg, resp.status, undefined, oauthErr);
    }
    if (error === "invalid_client") {
      throw new InvalidDeveloperTokenError(msg, resp.status, undefined, oauthErr);
    }
    if (error === "consent_required" || error === "access_denied" || error === "invalid_scope") {
      throw new PrivacyLimitationError(msg, resp.status, undefined, oauthErr);
    }
    if (error === "invalid_grant" || error === "expired_token" || resp.status === 401) {
      throw new InvalidTokenError(msg, resp.status, undefined, oauthErr);
    }
    throw new MaimaiJsError(msg, resp.status, undefined, oauthErr);
  }

  async start_device_authorization(
    params: DivingFishDeviceAuthParams,
    client?: MaimaiClient
  ): Promise<DivingFishDeviceAuthorizationResponse> {
    return await this._requestOAuth(
      "oauth/device_authorization",
      {
        client_id: params.client_id,
        client_secret: params.client_secret,
        scope: params.scope ?? "prober.records.read",
        subject_ref: params.subject_ref,
        binding_label: params.binding_label,
        handoff: params.handoff,
      },
      client
    );
  }

  async exchange_oauth_token(
    params: DivingFishOAuthTokenParams,
    client?: MaimaiClient
  ): Promise<DivingFishOAuthTokenResponse> {
    return await this._requestOAuth("oauth/token", params, client);
  }

  async get_on_behalf_of_token(
    params: {
      client_id: string;
      client_secret: string;
      subject: string;
      scope?: string | string[];
    },
    client?: MaimaiClient
  ): Promise<DivingFishOAuthTokenResponse> {
    return await this.exchange_oauth_token(
      {
        grant_type: "urn:diving-fish:params:oauth:grant-type:on-behalf-of",
        client_id: params.client_id,
        client_secret: params.client_secret,
        subject: params.subject,
        scope: params.scope ?? "prober.records.read",
      },
      client
    );
  }

  async redeem_confirmation_code(
    params: {
      client_id: string;
      client_secret: string;
      confirmation_code: string;
      subject_ref: string;
    },
    client?: MaimaiClient
  ): Promise<DivingFishOAuthTokenResponse> {
    return await this.exchange_oauth_token(
      {
        grant_type: "urn:diving-fish:params:oauth:grant-type:confirmation-code",
        client_id: params.client_id,
        client_secret: params.client_secret,
        confirmation_code: params.confirmation_code,
        subject_ref: params.subject_ref,
      },
      client
    );
  }
}
