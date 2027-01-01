import {
  IAliasProvider,
  IItemListProvider,
  IPlayerProvider,
  IRecordProvider,
  IScoreProvider,
  IScoreUpdateProvider,
  ISongProvider,
} from './base';
import {
  PlayerIdentifier,
  Score,
  Song,
  PlayerIcon,
  PlayerNamePlate,
  PlayerFrame,
  PlayerTrophy,
  LXNSPlayer,
  SongDifficulty,
  BuddyNotes,
  SongDifficultyUtage,
  ScoreChanges,
  RatingTrend,
  Course,
  CollectionGenre,
  CollectionRequired,
  SongGenreInfo,
  SongVersionInfo,
  LXNSBestsResponse,
} from '../models';
import {
  SongType,
  LevelIndex,
  FCType,
  FSType,
  RateType,
  LockType,
  name_to_genre,
  normalizeSongId,
} from '../enums';
import type { MaimaiClient } from '../maimai';
import {
  MaimaiJsError,
  InvalidPlayerIdentifierError,
  PrivacyLimitationError,
  InvalidDeveloperTokenError,
  InvalidTokenError,
  InvalidJsonError,
  RateLimitError,
} from '../exceptions';
import { safeReadJson, withTimeout } from '../utils/http';

export type LXNSCollectionType = 'trophy' | 'icon' | 'plate' | 'frame';
export type LXNSAssetType = 'icon' | 'plate' | 'frame' | 'jacket' | 'music';

export interface LXNSSongListOptions {
  version?: number;
  notes?: boolean;
  all?: boolean;
}

export interface LXNSCollectionListOptions {
  version?: number;
  required?: boolean;
}

export interface LXNSScoreQuery {
  song_id?: number;
  song_name?: string;
  level_index: LevelIndex;
  song_type: SongType;
}

export interface LXNSOAuthTokenParams {
  client_id: string;
  client_secret?: string;
  grant_type: 'authorization_code' | 'refresh_token';
  code?: string;
  redirect_uri?: string;
  code_verifier?: string;
  refresh_token?: string;
}

export interface LXNSOAuthAuthorizeParams {
  client_id: string;
  redirect_uri?: string;
  scope?: string | string[];
  state?: string;
  nonce?: string;
  code_challenge?: string;
  /** LXNS OAuth2 PKCE only supports 'S256'. */
  code_challenge_method?: 'S256';
}


export class LXNSProvider
  implements
    ISongProvider,
    IPlayerProvider,
    IScoreProvider,
    IScoreUpdateProvider,
    IAliasProvider,
    IItemListProvider,
    IRecordProvider
{
  developer_token?: string;
  base_url = "https://maimai.lxns.net/";
  assets_base_url = "https://assets2.lxns.net/maimai";

  constructor(developer_token?: string) {
    this.developer_token = developer_token;
  }

  get headers(): Record<string, string> {
    if (!this.developer_token) {
      throw new InvalidDeveloperTokenError("Developer token is not provided.");
    }
    return { Authorization: this.developer_token };
  }

  _hash(): string {
    return `lxns:${this.base_url}`;
  }

  static assetUrl(type: LXNSAssetType, id: number): string {
    const ext = type === 'music' ? 'mp3' : 'png';
    return `https://assets2.lxns.net/maimai/${type}/${id}.${ext}`;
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

  async _ensure_friend_code(client: MaimaiClient, identifier: PlayerIdentifier): Promise<number> {
    if (identifier.friend_code !== undefined) {
      if (!Number.isInteger(identifier.friend_code) || identifier.friend_code <= 0) {
        throw new InvalidPlayerIdentifierError("Invalid friend_code provided.");
      }
      return identifier.friend_code;
    }
    if (identifier.qq !== undefined) {
      if (!Number.isInteger(identifier.qq) || identifier.qq <= 0) {
        throw new InvalidPlayerIdentifierError("Invalid QQ number provided.");
      }
      const resp = await this._fetchGet(
        client,
        this.base_url + `api/v0/maimai/player/qq/${identifier.qq}`,
        { headers: this.headers }
      );
      const resp_json = await this._check_response_player(resp);
      const fc = resp_json?.data?.friend_code;
      if (typeof fc !== "number" || !Number.isInteger(fc) || fc <= 0) {
        throw new InvalidPlayerIdentifierError("Could not resolve friend_code for the given QQ.");
      }
      identifier.friend_code = fc;
      return fc;
    }
    throw new InvalidPlayerIdentifierError("Either friend_code, qq, or user credentials/access_token is required for LXNS.");
  }

  async _build_player_request(
    path: string,
    identifier: PlayerIdentifier,
    client: MaimaiClient
  ): Promise<[string, Record<string, string>, boolean]> {
    const hasAccessToken = typeof identifier.access_token === 'string' && identifier.access_token.trim().length > 0;
    const hasStringCred = typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0;
    const use_user_api = hasAccessToken || hasStringCred;

    let entrypoint = "";
    let reqHeaders: Record<string, string> = {};

    if (use_user_api) {
      entrypoint = `api/v0/user/maimai/player/${path}`;
      if (hasAccessToken) {
        reqHeaders = { Authorization: `Bearer ${identifier.access_token!.trim()}` };
      } else {
        const cred = (identifier.credentials as string).trim();
        if (identifier.auth_type === 'oauth') {
          reqHeaders = { Authorization: `Bearer ${cred}` };
        } else if (identifier.auth_type === 'user_token') {
          reqHeaders = { "X-User-Token": cred };
        } else {
          const is_jwt = /^[a-zA-Z0-9-_]+\.[a-zA-Z0-9-_]+\.[a-zA-Z0-9-_]+$/.test(cred);
          reqHeaders = is_jwt ? { Authorization: `Bearer ${cred}` } : { "X-User-Token": cred };
        }
      }
    } else {
      const friendCode = await this._ensure_friend_code(client, identifier);
      entrypoint = `api/v0/maimai/player/${friendCode}/${path}`;
      reqHeaders = this.headers;
    }

    if (entrypoint.endsWith("/")) {
      entrypoint = entrypoint.slice(0, -1);
    }
    return [this.base_url + entrypoint, reqHeaders, use_user_api];
  }

  static _deser_note(diff: any, key: string): number {
    if (diff?.notes) {
      if (diff.is_buddy) {
        return (diff.notes.left?.[key] || 0) + (diff.notes.right?.[key] || 0);
      }
      return diff.notes[key] || 0;
    }
    return 0;
  }

  static _deser_buddy_notes(diff: any): BuddyNotes | undefined {
    if (diff?.notes && diff.is_buddy && (diff.notes.left || diff.notes.right)) {
      return {
        left_tap_num: diff.notes.left?.tap || 0,
        left_hold_num: diff.notes.left?.hold || 0,
        left_slide_num: diff.notes.left?.slide || 0,
        left_touch_num: diff.notes.left?.touch || 0,
        left_break_num: diff.notes.left?.break || 0,
        right_tap_num: diff.notes.right?.tap || 0,
        right_hold_num: diff.notes.right?.hold || 0,
        right_slide_num: diff.notes.right?.slide || 0,
        right_touch_num: diff.notes.right?.touch || 0,
        right_break_num: diff.notes.right?.break || 0,
      };
    }
    return undefined;
  }

  static _deser_song(song: any): Song {
    const rawId = parseInt(song.id, 10);
    return new Song({
      id: normalizeSongId(rawId),
      title: song.title,
      artist: song.artist,
      genre: name_to_genre[song.genre] ?? song.genre,
      bpm: song.bpm,
      aliases: song.aliases,
      map: song.map,
      version: song.version,
      release_date: song.release_date,
      rights: song.rights,
      locked: song.locked,
      disabled: Boolean(song.disabled),
      difficulties: { standard: [], dx: [], utage: [] },
    });
  }

  static _deser_diff(difficulty: any): SongDifficulty {
    const totalNotes = difficulty.notes
      ? difficulty.is_buddy
        ? (difficulty.notes.left?.total || 0) + (difficulty.notes.right?.total || 0)
        : difficulty.notes.total
      : undefined;

    return new SongDifficulty({
      type: difficulty.type ? (SongType as any)[difficulty.type.toUpperCase()] : SongType.UTAGE,
      level: difficulty.level,
      level_value: difficulty.level_value,
      level_index: difficulty.difficulty,
      note_designer: difficulty.note_designer,
      version: difficulty.version,
      release_date: difficulty.release_date,
      locked: difficulty.locked,
      lock_type: difficulty.lock_type !== undefined ? (difficulty.lock_type as LockType) : undefined,
      tap_num: LXNSProvider._deser_note(difficulty, "tap"),
      hold_num: LXNSProvider._deser_note(difficulty, "hold"),
      slide_num: LXNSProvider._deser_note(difficulty, "slide"),
      touch_num: LXNSProvider._deser_note(difficulty, "touch"),
      break_num: LXNSProvider._deser_note(difficulty, "break"),
      total_notes: totalNotes,
      curve: undefined,
    });
  }

  static _deser_diff_utage(difficulty: any, diff_id: number): SongDifficultyUtage {
    const base = LXNSProvider._deser_diff(difficulty);
    return new SongDifficultyUtage({
      ...base,
      type: SongType.UTAGE,
      diff_id,
      kanji: difficulty.kanji,
      description: difficulty.description,
      is_buddy: Boolean(difficulty.is_buddy),
      buddy_notes: LXNSProvider._deser_buddy_notes(difficulty),
    });
  }

  static _deser_score(score: any): Score {
    const rawRating = score.dx_rating;
    const dx_rating =
      rawRating !== undefined && rawRating !== null && !Number.isNaN(Number(rawRating))
        ? Math.floor(Number(rawRating))
        : undefined;

    const rate =
      typeof score.rate === 'string' && score.rate.length > 0
        ? (RateType as any)[score.rate.toUpperCase()]
        : undefined;

    return new Score({
      id: score.id,
      song_name: score.song_name,
      level: score.level,
      level_index: score.level_index,
      achievements: score.achievements,
      fc: score.fc ? (FCType as any)[score.fc.toUpperCase()] : undefined,
      fs: score.fs ? (FSType as any)[String(score.fs).toUpperCase().replace('FDX', 'FSD')] : undefined,
      dx_score: score.dx_score,
      dx_star: score.dx_star,
      dx_rating,
      play_count: undefined,
      play_time: score.play_time ?? undefined,
      upload_time: score.upload_time ?? undefined,
      last_played_time: score.last_played_time ?? undefined,
      rate,
      type: (SongType as any)[score.type.toUpperCase()],
    });
  }

  static _deser_score_change(item: any): ScoreChanges {
    const mapEnumChange = (detail: any, enumObj: any) => {
      if (!detail) return undefined;
      return {
        new: typeof detail.new === 'string' ? enumObj[detail.new.toUpperCase()] : detail.new,
        old: typeof detail.old === 'string' ? enumObj[detail.old.toUpperCase()] : detail.old,
      };
    };

    return {
      id: item.id,
      song_name: item.song_name,
      level: item.level,
      level_index: item.level_index,
      type: (SongType as any)[item.type.toUpperCase()],
      achievements: item.achievements,
      fc: mapEnumChange(item.fc, FCType),
      fs: mapEnumChange(item.fs, FSType),
      dx_score: item.dx_score,
      dx_rating: item.dx_rating,
    };
  }

  static _deser_required(reqList?: any[]): CollectionRequired[] | undefined {
    if (!Array.isArray(reqList)) return undefined;
    return reqList.map(r => ({
      difficulties: r.difficulties,
      rate: typeof r.rate === 'string' ? (RateType as any)[r.rate.toUpperCase()] : undefined,
      fc: typeof r.fc === 'string' ? (FCType as any)[r.fc.toUpperCase()] : undefined,
      fs: typeof r.fs === 'string' ? (FSType as any)[r.fs.toUpperCase()] : undefined,
      songs: Array.isArray(r.songs)
        ? r.songs.map((s: any) => ({
            id: s.id,
            title: s.title,
            type: (SongType as any)[s.type.toUpperCase()],
            completed: s.completed,
            completed_difficulties: s.completed_difficulties,
          }))
        : undefined,
      completed: r.completed,
    }));
  }

  /** Note: LXNS server ignores `play_time` on JSON score uploads (only HTML uploads persist play_time). */
  static async _ser_score(score: Score): Promise<any> {
    const payload: Record<string, any> = {
      id: normalizeSongId(score.id, score.type),
      level_index: score.level_index,
      achievements: score.achievements,
      fc: score.fc !== undefined && score.fc !== null ? FCType[score.fc].toLowerCase() : null,
      fs: score.fs !== undefined && score.fs !== null ? FSType[score.fs].toLowerCase() : null,
      dx_score: score.dx_score,
      type: score.type,
    };
    if (score.play_time !== undefined) {
      payload.play_time = score.play_time;
    }
    return payload;
  }

  private _throw_lxns_error(status: number, code: number | undefined, message: string, isUserAuth = false): never {
    const errCode = code ?? status;
    if (errCode === 429 || status === 429) {
      throw new RateLimitError(message || "LXNS API rate limit exceeded", status, errCode);
    }
    if (errCode === 401 || status === 401) {
      if (isUserAuth) {
        throw new InvalidTokenError(message || "Invalid or expired LXNS user token", status, errCode);
      }
      throw new InvalidDeveloperTokenError(message || "Invalid or expired LXNS developer token", status, errCode);
    }
    if (errCode === 403 || status === 403) {
      throw new PrivacyLimitationError(message || "Player privacy limitation or missing permission", status, errCode);
    }
    if (errCode === 400 || errCode === 404 || status === 400 || status === 404) {
      throw new InvalidPlayerIdentifierError(message || "Invalid player identifier or resource not found", status, errCode);
    }
    throw new MaimaiJsError(message || `HTTP Error ${status}`, status, errCode);
  }

  async _check_response_player(resp: Response, isUserAuth = false): Promise<any> {
    const { text, json: resp_json } = await safeReadJson(resp);
    if (resp_json === null) {
      if (!resp.ok) {
        this._throw_lxns_error(resp.status, undefined, text || `HTTP Error ${resp.status}`, isUserAuth);
      }
      throw new InvalidJsonError(text || `Invalid JSON response (HTTP ${resp.status})`, resp.status);
    }
    if (resp_json.success === false || !resp.ok) {
      this._throw_lxns_error(resp.status, resp_json.code, resp_json.message || `HTTP Error ${resp.status}`, isUserAuth);
    }
    return resp_json;
  }

  async _check_response_public(resp: Response): Promise<any> {
    const { text, json: resp_json } = await safeReadJson(resp);
    if (resp_json === null) {
      if (!resp.ok) {
        this._throw_lxns_error(resp.status, undefined, text || `HTTP Error ${resp.status}`);
      }
      throw new InvalidJsonError(text || `Invalid JSON response (HTTP ${resp.status})`, resp.status);
    }
    if (resp_json.success === false || !resp.ok) {
      this._throw_lxns_error(resp.status, resp_json.code, resp_json.message || `HTTP Error ${resp.status}`);
    }
    return resp_json;
  }

  private static _buildSongObject(song: any): Song {
    const lxns_id = parseInt(song.id, 10);
    const obj = LXNSProvider._deser_song(song);
    if (song.difficulties?.standard) {
      obj.difficulties.standard.push(...song.difficulties.standard.map((d: any) => LXNSProvider._deser_diff(d)));
    }
    if (song.difficulties?.dx) {
      obj.difficulties.dx.push(...song.difficulties.dx.map((d: any) => LXNSProvider._deser_diff(d)));
    }
    if (song.difficulties?.utage) {
      obj.difficulties.utage.push(...song.difficulties.utage.map((d: any) => LXNSProvider._deser_diff_utage(d, lxns_id)));
    }
    return obj;
  }

  async get_song_list(
    client: MaimaiClient,
    options: LXNSSongListOptions = {}
  ): Promise<{ songs: Song[]; genres: SongGenreInfo[]; versions: SongVersionInfo[] }> {
    const { version, notes = true, all } = options;
    if (version !== undefined && all) {
      throw new MaimaiJsError("LXNS song/list does not allow both 'version' and 'all=true' simultaneously.");
    }
    const params = new URLSearchParams();
    if (version !== undefined) params.set("version", version.toString());
    if (notes) params.set("notes", "true");
    if (all) params.set("all", "true");

    const qs = params.toString();
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/song/list${qs ? `?${qs}` : ""}`, {});
    const resp_json = await this._check_response_public(resp);

    const songs_unique: Record<number, Song> = {};
    for (const song of resp_json.songs || []) {
      const lxns_id = parseInt(song.id, 10);
      const song_key = normalizeSongId(lxns_id);
      if (!songs_unique[song_key]) {
        songs_unique[song_key] = LXNSProvider._deser_song(song);
      }
      const difficulties = songs_unique[song_key].difficulties;
      if (song.difficulties?.standard) {
        difficulties.standard.push(...song.difficulties.standard.map((d: any) => LXNSProvider._deser_diff(d)));
      }
      if (song.difficulties?.dx) {
        difficulties.dx.push(...song.difficulties.dx.map((d: any) => LXNSProvider._deser_diff(d)));
      }
      if (song.difficulties?.utage) {
        difficulties.utage.push(...song.difficulties.utage.map((d: any) => LXNSProvider._deser_diff_utage(d, lxns_id)));
      }
    }

    return {
      songs: Object.values(songs_unique),
      genres: resp_json.genres || [],
      versions: resp_json.versions || [],
    };
  }

  async get_songs(client: MaimaiClient, options: LXNSSongListOptions = {}): Promise<Song[]> {
    const res = await this.get_song_list(client, options);
    return res.songs;
  }

  async get_song(song_id: number, client: MaimaiClient, options: { version?: number; notes?: boolean; all?: boolean } = {}): Promise<Song> {
    if (options.version !== undefined && options.all) {
      throw new MaimaiJsError("LXNS song/{song_id} does not allow both 'version' and 'all=true' simultaneously.");
    }
    const params = new URLSearchParams();
    if (options.version !== undefined) params.set("version", options.version.toString());
    if (options.notes !== undefined) params.set("notes", String(options.notes));
    if (options.all) params.set("all", "true");
    const qs = params.toString();
    const normId = normalizeSongId(song_id);
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/song/${normId}${qs ? `?${qs}` : ""}`, {});
    const resp_json = await this._check_response_public(resp);
    return LXNSProvider._buildSongObject(resp_json);
  }

  async get_player(identifier: PlayerIdentifier, client: MaimaiClient): Promise<LXNSPlayer> {
    const hasAccessToken = typeof identifier.access_token === 'string' && identifier.access_token.trim().length > 0;
    const hasStringCred = typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0;
    let resp: Response;
    let isUserAuth = false;
    if (!hasAccessToken && !hasStringCred && identifier.friend_code === undefined && identifier.qq !== undefined) {
      if (!Number.isInteger(identifier.qq) || identifier.qq <= 0) {
        throw new InvalidPlayerIdentifierError("Invalid QQ number provided.");
      }
      resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/player/qq/${identifier.qq}`, { headers: this.headers });
    } else {
      const [url, headers, use_user_api] = await this._build_player_request("", identifier, client);
      isUserAuth = use_user_api;
      resp = await this._fetchGet(client, url, { headers });
    }
    const resp_data = (await this._check_response_player(resp, isUserAuth)).data;

    return new LXNSPlayer({
      name: resp_data.name,
      rating: resp_data.rating,
      friend_code: resp_data.friend_code,
      course_rank: resp_data.course_rank,
      class_rank: resp_data.class_rank,
      star: resp_data.star,
      frame: resp_data.frame ? new PlayerFrame(resp_data.frame) : undefined,
      icon: resp_data.icon ? new PlayerIcon(resp_data.icon) : undefined,
      trophy: resp_data.trophy ? new PlayerTrophy(resp_data.trophy) : undefined,
      name_plate: resp_data.name_plate ? new PlayerNamePlate(resp_data.name_plate) : undefined,
      upload_time: resp_data.upload_time,
    });
  }

  async update_player(player: Record<string, any>, client: MaimaiClient): Promise<any> {
    const resp = await this._fetchPost(client, this.base_url + "api/v0/maimai/player", {
      headers: { ...this.headers, "Content-Type": "application/json" },
      body: JSON.stringify(player),
    });
    return await this._check_response_player(resp);
  }

  /**
   * Update player profile via user-scoped `POST /api/v0/user/maimai/player` when user credentials
   * (OAuth Bearer / X-User-Token) are provided, or directly delegate to developer `update_player()`
   * without triggering an unnecessary friend_code lookup.
   * Note: User-scoped player writes are not formally listed in public LXNS docs and may depend on server permissions.
   */
  async update_user_player(
    identifier: PlayerIdentifier,
    player: Record<string, any>,
    client: MaimaiClient
  ): Promise<any> {
    const hasUserAuth =
      (typeof identifier.access_token === 'string' && identifier.access_token.trim().length > 0) ||
      (typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0);
    if (!hasUserAuth) {
      return await this.update_player(player, client);
    }
    const [url, headers] = await this._build_player_request("", identifier, client);
    const resp = await this._fetchPost(client, url, {
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(player),
    });
    return await this._check_response_player(resp, true);
  }

  async get_scores_all(identifier: PlayerIdentifier, client: MaimaiClient): Promise<Score[]> {
    const [url, headers, use_user_api] = await this._build_player_request("scores", identifier, client);
    const resp = await this._fetchGet(client, url, { headers });
    const resp_data = (await this._check_response_player(resp, use_user_api)).data;
    const rawScores: Score[] = (resp_data || []).map((s: any) => LXNSProvider._deser_score(s));

    if (!use_user_api) {
      const bests = await this.get_scores_best(identifier, client);
      const merged: Record<string, Score> = {};
      for (const s of [...rawScores, ...bests]) {
        const key = `${normalizeSongId(s.id, s.type)} ${s.type} ${s.level_index}`;
        merged[key] = s._compare(merged[key]);
      }
      return Object.values(merged);
    }
    return rawScores;
  }

  async get_bests_detail(identifier: PlayerIdentifier, client: MaimaiClient): Promise<LXNSBestsResponse> {
    const [url, headers, use_user_api] = await this._build_player_request("bests", identifier, client);
    if (use_user_api) {
      throw new MaimaiJsError("get_bests_detail() requires Developer API; Personal API does not document /user/maimai/player/bests.");
    }
    const resp = await this._fetchGet(client, url, { headers });
    const data = (await this._check_response_player(resp, use_user_api)).data;
    return {
      standard_total: data.standard_total,
      dx_total: data.dx_total,
      standard: (data.standard || []).map((s: any) => LXNSProvider._deser_score(s)),
      dx: (data.dx || []).map((s: any) => LXNSProvider._deser_score(s)),
      standard_selections: Array.isArray(data.standard_selections)
        ? data.standard_selections.map((s: any) => LXNSProvider._deser_score(s))
        : undefined,
      dx_selections: Array.isArray(data.dx_selections)
        ? data.dx_selections.map((s: any) => LXNSProvider._deser_score(s))
        : undefined,
    };
  }

  async get_scores_best(identifier: PlayerIdentifier, client: MaimaiClient): Promise<Score[]> {
    const hasUserAuth =
      (typeof identifier.access_token === 'string' && identifier.access_token.trim().length > 0) ||
      (typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0);

    if (hasUserAuth) {
      // Personal/OAuth API only documents GET /api/v0/user/maimai/player/scores (full Score[])
      return await this.get_scores_all(identifier, client);
    }

    const detail = await this.get_bests_detail(identifier, client);
    return [...detail.standard, ...detail.dx];
  }

  private static _isScoreNotFound(err: any): boolean {
    return err?.status === 404 && typeof err?.message === "string" && err.message.toLowerCase().includes("score not found");
  }

  async get_scores_ap_best(identifier: PlayerIdentifier, client: MaimaiClient): Promise<LXNSBestsResponse> {
    const [url, headers, use_user_api] = await this._build_player_request("bests/ap", identifier, client);
    if (use_user_api) {
      throw new MaimaiJsError("get_scores_ap_best() requires Developer API.");
    }
    const resp = await this._fetchGet(client, url, { headers });
    let data: any;
    try {
      data = (await this._check_response_player(resp, use_user_api)).data;
    } catch (err) {
      if (LXNSProvider._isScoreNotFound(err)) {
        return { standard_total: 0, dx_total: 0, standard: [], dx: [] };
      }
      throw err;
    }
    return {
      standard_total: data.standard_total,
      dx_total: data.dx_total,
      standard: (data.standard || []).map((s: any) => LXNSProvider._deser_score(s)),
      dx: (data.dx || []).map((s: any) => LXNSProvider._deser_score(s)),
      standard_selections: Array.isArray(data.standard_selections)
        ? data.standard_selections.map((s: any) => LXNSProvider._deser_score(s))
        : undefined,
      dx_selections: Array.isArray(data.dx_selections)
        ? data.dx_selections.map((s: any) => LXNSProvider._deser_score(s))
        : undefined,
    };
  }

  async get_score_best(identifier: PlayerIdentifier, query: LXNSScoreQuery, client: MaimaiClient): Promise<Score> {
    if (query.song_id === undefined && !query.song_name) {
      throw new MaimaiJsError("Either song_id or song_name is required for get_score_best.");
    }
    const [url, headers, use_user_api] = await this._build_player_request("best", identifier, client);
    const params = new URLSearchParams();
    if (query.song_id !== undefined) {
      params.set("song_id", normalizeSongId(query.song_id, query.song_type).toString());
    }
    if (query.song_name) params.set("song_name", query.song_name);
    params.set("level_index", query.level_index.toString());
    params.set("song_type", query.song_type);

    const resp = await this._fetchGet(client, `${url}?${params.toString()}`, { headers });
    const data = (await this._check_response_player(resp, use_user_api)).data;
    return LXNSProvider._deser_score(data);
  }

  async get_scores_one(identifier: PlayerIdentifier, song: Song, client: MaimaiClient): Promise<Score[]> {
    const hasUserAuth =
      (typeof identifier.access_token === 'string' && identifier.access_token.trim().length > 0) ||
      (typeof identifier.credentials === 'string' && identifier.credentials.trim().length > 0);

    if (hasUserAuth) {
      const allScores = await this.get_scores_all(identifier, client);
      return allScores.filter(s => normalizeSongId(s.id, s.type) === song.id);
    }

    const [url, headers, use_user_api] = await this._build_player_request("bests", identifier, client);
    const queries: Array<{ song_id: number; song_type: SongType }> = [];
    if (song.difficulties.standard.length > 0) {
      queries.push({ song_id: normalizeSongId(song.id, SongType.STANDARD), song_type: SongType.STANDARD });
    }
    if (song.difficulties.dx.length > 0) {
      queries.push({ song_id: normalizeSongId(song.id, SongType.DX), song_type: SongType.DX });
    }
    for (const utage of song.difficulties.utage) {
      queries.push({ song_id: utage.diff_id, song_type: SongType.UTAGE });
    }

    const results = await Promise.all(
      queries.map(async q => {
        const params = new URLSearchParams({
          song_id: q.song_id.toString(),
          song_type: q.song_type,
        });
        const resp = await this._fetchGet(client, `${url}?${params.toString()}`, { headers });
        try {
          const data = (await this._check_response_player(resp, use_user_api)).data;
          return Array.isArray(data) ? data.map((s: any) => LXNSProvider._deser_score(s)) : [];
        } catch (err) {
          if (LXNSProvider._isScoreNotFound(err)) return [];
          throw err;
        }
      })
    );
    return results.flat();
  }

  async get_records(identifier: PlayerIdentifier, client: MaimaiClient): Promise<Score[]> {
    const [url, headers, use_user_api] = await this._build_player_request("recents", identifier, client);
    const resp = await this._fetchGet(client, url, { headers });
    try {
      const data = (await this._check_response_player(resp, use_user_api)).data;
      return (data || []).map((s: any) => LXNSProvider._deser_score(s));
    } catch (err) {
      if (LXNSProvider._isScoreNotFound(err)) return [];
      throw err;
    }
  }

  async get_heatmap(identifier: PlayerIdentifier, client: MaimaiClient): Promise<Record<string, number>> {
    const [url, headers, use_user_api] = await this._build_player_request("heatmap", identifier, client);
    const resp = await this._fetchGet(client, url, { headers });
    return (await this._check_response_player(resp, use_user_api)).data || {};
  }

  async get_trend(identifier: PlayerIdentifier, client: MaimaiClient, version?: number): Promise<RatingTrend[]> {
    const [url, headers, use_user_api] = await this._build_player_request("trend", identifier, client);
    const fullUrl = version !== undefined ? `${url}?version=${version}` : url;
    const resp = await this._fetchGet(client, fullUrl, { headers });
    return (await this._check_response_player(resp, use_user_api)).data || [];
  }

  async get_score_history(identifier: PlayerIdentifier, query: LXNSScoreQuery, client: MaimaiClient): Promise<Score[]> {
    if (query.song_id === undefined && !query.song_name) {
      throw new MaimaiJsError("Either song_id or song_name is required for get_score_history.");
    }
    const [url, headers, use_user_api] = await this._build_player_request("score/history", identifier, client);
    const params = new URLSearchParams();
    if (query.song_id !== undefined) {
      params.set("song_id", normalizeSongId(query.song_id, query.song_type).toString());
    }
    if (query.song_name) params.set("song_name", query.song_name);
    params.set("song_type", query.song_type);
    params.set("level_index", query.level_index.toString());

    const resp = await this._fetchGet(client, `${url}?${params.toString()}`, { headers });
    try {
      const data = (await this._check_response_player(resp, use_user_api)).data;
      return (data || []).map((s: any) => LXNSProvider._deser_score(s));
    } catch (err) {
      if (LXNSProvider._isScoreNotFound(err)) return [];
      throw err;
    }
  }

  async get_collection_progress(
    identifier: PlayerIdentifier,
    collection_type: LXNSCollectionType,
    collection_id: number,
    client: MaimaiClient
  ): Promise<PlayerTrophy | PlayerIcon | PlayerNamePlate | PlayerFrame> {
    const [url, headers, use_user_api] = await this._build_player_request(`${collection_type}/${collection_id}`, identifier, client);
    const resp = await this._fetchGet(client, url, { headers });
    const data = (await this._check_response_player(resp, use_user_api)).data;
    const clsMap: Record<LXNSCollectionType, any> = {
      trophy: PlayerTrophy,
      icon: PlayerIcon,
      plate: PlayerNamePlate,
      frame: PlayerFrame,
    };
    return LXNSProvider._deser_item(data, clsMap[collection_type]);
  }

  async upload_html(identifier: PlayerIdentifier, html: string, client: MaimaiClient): Promise<ScoreChanges[]> {
    const [url, headers, use_user_api] = await this._build_player_request("html", identifier, client);
    const resp = await this._fetchPost(client, url, {
      headers: { ...headers, "Content-Type": "text/plain" },
      body: html,
    });
    const resp_json = await this._check_response_player(resp, use_user_api);
    return Array.isArray(resp_json.data)
      ? resp_json.data.map((c: any) => LXNSProvider._deser_score_change(c))
      : [];
  }

  async update_scores(identifier: PlayerIdentifier, scores: Iterable<Score>, client: MaimaiClient): Promise<ScoreChanges[]> {
    const [url, headers, use_user_api] = await this._build_player_request("scores", identifier, client);
    const scores_arr = [];
    for (const score of scores) {
      const json = await LXNSProvider._ser_score(score);
      if (json) scores_arr.push(json);
    }
    const resp = await this._fetchPost(client, url, {
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ scores: scores_arr }),
    });
    const resp_json = await this._check_response_player(resp, use_user_api);
    return Array.isArray(resp_json.data)
      ? resp_json.data.map((c: any) => LXNSProvider._deser_score_change(c))
      : [];
  }

  async get_aliases(client: MaimaiClient): Promise<Record<number, string[]>> {
    const resp = await this._fetchGet(client, this.base_url + "api/v0/maimai/alias/list");
    const resp_json = await this._check_response_public(resp);
    const map: Record<number, string[]> = {};
    for (const item of resp_json.aliases || []) {
      map[item.song_id] = item.aliases;
    }
    return map;
  }

  async get_courses(client: MaimaiClient, version?: number): Promise<Course[]> {
    const qs = version !== undefined ? `?version=${version}` : "";
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/course/list${qs}`);
    const resp_json = await this._check_response_public(resp);
    return resp_json.courses || [];
  }

  async get_course(course_id: number, client: MaimaiClient, version?: number): Promise<Course> {
    const qs = version !== undefined ? `?version=${version}` : "";
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/course/${course_id}${qs}`);
    return await this._check_response_public(resp);
  }

  static _deser_item(item: any, cls: any): any {
    return new cls({
      id: item.id,
      name: item.name,
      color: item.color,
      description: item.description,
      genre: item.genre,
      release_date: item.release_date,
      required: LXNSProvider._deser_required(item.required),
    });
  }

  private async _get_collection_list<T>(
    collection_type: LXNSCollectionType,
    responseKey: string,
    cls: new (data: any) => T,
    client: MaimaiClient,
    options: LXNSCollectionListOptions = {}
  ): Promise<Record<number, T>> {
    const params = new URLSearchParams();
    if (options.version !== undefined) params.set("version", options.version.toString());
    if (options.required !== undefined) params.set("required", String(options.required));
    else params.set("required", "false");

    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/${collection_type}/list?${params.toString()}`);
    const resp_json = await this._check_response_public(resp);
    const map: Record<number, T> = {};
    for (const item of resp_json[responseKey] || []) {
      map[item.id] = LXNSProvider._deser_item(item, cls);
    }
    return map;
  }

  async get_collection_item(
    collection_type: LXNSCollectionType,
    collection_id: number,
    client: MaimaiClient,
    version?: number
  ): Promise<PlayerTrophy | PlayerIcon | PlayerNamePlate | PlayerFrame> {
    const qs = version !== undefined ? `?version=${version}` : "";
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/${collection_type}/${collection_id}${qs}`);
    const resp_json = await this._check_response_public(resp);
    const clsMap: Record<LXNSCollectionType, any> = {
      trophy: PlayerTrophy,
      icon: PlayerIcon,
      plate: PlayerNamePlate,
      frame: PlayerFrame,
    };
    return LXNSProvider._deser_item(resp_json, clsMap[collection_type]);
  }

  async get_collection_genres(client: MaimaiClient, version?: number): Promise<CollectionGenre[]> {
    const qs = version !== undefined ? `?version=${version}` : "";
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/collection-genre/list${qs}`);
    const resp_json = await this._check_response_public(resp);
    return resp_json.collectionGenres || [];
  }

  async get_collection_genre(collection_genre_id: number, client: MaimaiClient, version?: number): Promise<CollectionGenre> {
    const qs = version !== undefined ? `?version=${version}` : "";
    const resp = await this._fetchGet(client, this.base_url + `api/v0/maimai/collection-genre/${collection_genre_id}${qs}`);
    return await this._check_response_public(resp);
  }

  async get_icons(client: MaimaiClient, options?: LXNSCollectionListOptions): Promise<Record<number, PlayerIcon>> {
    return this._get_collection_list('icon', 'icons', PlayerIcon, client, options);
  }

  async get_nameplates(client: MaimaiClient, options?: LXNSCollectionListOptions): Promise<Record<number, PlayerNamePlate>> {
    return this._get_collection_list('plate', 'plates', PlayerNamePlate, client, options);
  }

  async get_frames(client: MaimaiClient, options?: LXNSCollectionListOptions): Promise<Record<number, PlayerFrame>> {
    return this._get_collection_list('frame', 'frames', PlayerFrame, client, options);
  }

  async get_trophies(client: MaimaiClient, options?: LXNSCollectionListOptions): Promise<Record<number, PlayerTrophy>> {
    return this._get_collection_list('trophy', 'trophies', PlayerTrophy, client, options);
  }

  async get_charas(_client: MaimaiClient): Promise<Record<number, any>> {
    return {};
  }

  async get_partners(_client: MaimaiClient): Promise<Record<number, any>> {
    return {};
  }

  // --- OAuth 2.0 / OIDC Helpers ---

  build_oauth_authorize_url(params: LXNSOAuthAuthorizeParams): string {
    const query = new URLSearchParams();
    query.set("response_type", "code");
    query.set("client_id", params.client_id);
    query.set("redirect_uri", params.redirect_uri ?? "urn:ietf:wg:oauth:2.0:oob");
    if (params.scope !== undefined) {
      const scopeStr = Array.isArray(params.scope) ? params.scope.join(" ") : params.scope;
      if (scopeStr.trim().length > 0) query.set("scope", scopeStr.trim());
    }
    if (params.state) query.set("state", params.state);
    if (params.nonce) query.set("nonce", params.nonce);
    if (params.code_challenge) query.set("code_challenge", params.code_challenge);
    if (params.code_challenge_method) query.set("code_challenge_method", params.code_challenge_method);
    const base = this.base_url.endsWith("/") ? this.base_url : `${this.base_url}/`;
    return `${base}oauth/authorize?${query.toString()}`;
  }

  async exchange_oauth_token(params: LXNSOAuthTokenParams, client?: MaimaiClient): Promise<any> {
    const resp = client
      ? await this._fetchPost(client, this.base_url + "api/v0/oauth/token", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        })
      : await fetch(this.base_url + "api/v0/oauth/token", {
          method: 'POST',
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
    const { text, json } = await safeReadJson(resp);
    if (!resp.ok || json === null) {
      throw new InvalidTokenError(json?.error_description || json?.message || text || `OAuth token error (HTTP ${resp.status})`, resp.status);
    }
    return json;
  }

  async get_oauth_userinfo(access_token: string, client?: MaimaiClient): Promise<any> {
    const opts = { headers: { Authorization: `Bearer ${access_token}` } };
    const resp = client
      ? await this._fetchGet(client, this.base_url + "api/v0/oauth/userinfo", opts)
      : await fetch(this.base_url + "api/v0/oauth/userinfo", opts);
    return await this._check_response_public(resp);
  }

  async get_user_profile(
    token: string,
    client: MaimaiClient,
    authType: 'bearer' | 'user_token' = 'bearer'
  ): Promise<any> {
    const headers: Record<string, string> =
      authType === 'user_token' ? { "X-User-Token": token } : { Authorization: `Bearer ${token}` };
    const resp = await this._fetchGet(client, this.base_url + "api/v0/user/profile", { headers });
    return (await this._check_response_player(resp, true)).data;
  }

  async get_user_token(
    token: string,
    client: MaimaiClient,
    authType: 'bearer' | 'user_token' = 'bearer'
  ): Promise<any> {
    const headers: Record<string, string> =
      authType === 'user_token' ? { "X-User-Token": token } : { Authorization: `Bearer ${token}` };
    const resp = await this._fetchGet(client, this.base_url + "api/v0/user/token", { headers });
    return (await this._check_response_player(resp, true)).data;
  }
}
