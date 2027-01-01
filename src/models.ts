import {
  Genre,
  LevelIndex,
  SongType,
  FCType,
  FSType,
  RateType,
  LockType,
  TrophyColor,
  normalizeSongId,
} from './enums';
import { UNSET, UnsetSentinel, isUnset } from './utils';
import { InvalidPlayerIdentifierError } from './exceptions';

export interface CurveObject {
  sample_size: number;
  fit_level_value: number;
  avg_achievements: number;
  stdev_achievements: number;
  avg_dx_score: number;
  rate_sample_size: Record<number, number>;
  fc_sample_size: Record<number, number>;
}

export interface BuddyNotes {
  left_tap_num: number;
  left_hold_num: number;
  left_slide_num: number;
  left_touch_num: number;
  left_break_num: number;
  right_tap_num: number;
  right_hold_num: number;
  right_slide_num: number;
  right_touch_num: number;
  right_break_num: number;
}

export interface CollectionRequiredSong {
  id: number;
  title: string;
  type: SongType;
  completed?: boolean;
  completed_difficulties?: LevelIndex[];
}

export interface CollectionRequired {
  difficulties?: LevelIndex[];
  rate?: RateType;
  fc?: FCType;
  fs?: FSType;
  songs?: CollectionRequiredSong[];
  completed?: boolean;
}

export interface CollectionGenre {
  id: number;
  title: string;
  genre: string;
}

export interface ScoreChangeDetail<T = any> {
  new?: T;
  old?: T;
}

export interface ScoreChanges {
  id: number;
  song_name: string;
  level: string;
  level_index: LevelIndex;
  type: SongType;
  achievements?: ScoreChangeDetail<number>;
  fc?: ScoreChangeDetail<FCType | null>;
  fs?: ScoreChangeDetail<FSType | null>;
  dx_score?: ScoreChangeDetail<number>;
  dx_rating?: ScoreChangeDetail<number>;
}

export interface RatingTrend {
  total: number;
  standard_total: number;
  dx_total: number;
  date: string;
}

export interface CourseDamage {
  perfect: number;
  great: number;
  good: number;
  miss: number;
}

export interface CourseSong {
  id: number;
  title: string;
  type: SongType;
  difficulty: LevelIndex;
}

export interface CourseLevelRange {
  min_level: number;
  max_level: number;
  difficulties?: LevelIndex[];
}

export interface Course {
  id: number;
  name: string;
  category: string;
  course_rank?: number;
  life: number;
  recover: number;
  damage: CourseDamage;
  songs?: CourseSong[];
  level_ranges?: CourseLevelRange[];
}

export interface SongGenreInfo {
  id: number;
  title: string;
  genre: string;
}

export interface SongVersionInfo {
  id: number;
  title: string;
  version: number;
}

export interface DivingFishRankingEntry {
  username: string;
  ra: number;
}

export interface DivingFishProfile {
  username: string;
  nickname?: string;
  bind_qq?: string;
  qq_channel_uid?: string;
  additional_rating?: number;
  privacy?: boolean;
  mask?: boolean;
  plate?: string | { version: string; plate_type: string };
  import_token?: string;
  records_num?: number;
  [key: string]: any;
}

export interface DivingFishProxyMeta {
  diff_labels: string[];
  version_tags: string[];
  version_labels: string[];
  [key: string]: any;
}

export interface DivingFishValidateResult {
  message: string;
  username: string;
  login_type: string;
  [key: string]: any;
}

export interface DivingFishAgreementResult {
  accept_agreement: boolean;
  [key: string]: any;
}

export interface DivingFishDeviceAuthorizationResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval?: number;
  [key: string]: any;
}

export interface DivingFishOAuthTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  sub?: string;
  [key: string]: any;
}

export interface DivingFishDiffData {
  achievements?: number;
  dist?: number[];
  fc_dist?: number[];
  [key: string]: any;
}

export interface DivingFishChartStats {
  charts: Record<string, (CurveObject | undefined)[]>;
  diff_data: Record<string, DivingFishDiffData>;
}

export interface DivingFishVoteResultEntry {
  music_id: string | number;
  total_vote: number;
  down_vote: number;
  [key: string]: any;
}

export interface DivingFishVoteBoxPair {
  left: string;
  right: string;
  token: string;
  [key: string]: any;
}

export interface DivingFishVoteBoxSubmitResult {
  result: [number, number];
  [key: string]: any;
}

export interface DivingFishMaidleGuessParams {
  uuid?: string;
  guess_id: number | string;
  lists?: Array<number | string>;
}

export interface DivingFishMaidleGuessResult {
  uuid: string;
  test: any;
  [key: string]: any;
}

export interface DivingFishMaidleAnswerResult {
  title: string;
  artist: string;
  id: number | string;
  [key: string]: any;
}

export interface LXNSBestsResponse {
  standard_total: number;
  dx_total: number;
  standard: Score[];
  dx: Score[];
  standard_selections?: Score[];
  dx_selections?: Score[];
}

export class SongDifficulty {
  type: SongType;
  level: string;
  level_value: number;
  level_index: LevelIndex | number;
  note_designer: string;
  version: number;
  tap_num: number;
  hold_num: number;
  slide_num: number;
  touch_num: number;
  break_num: number;
  total_notes?: number;
  release_date?: string;
  locked?: boolean;
  lock_type?: LockType;
  curve?: CurveObject;

  constructor(data: any) {
    this.type = data.type;
    this.level = data.level;
    this.level_value = data.level_value;
    this.level_index = data.level_index;
    this.note_designer = data.note_designer;
    this.version = data.version;
    this.tap_num = data.tap_num;
    this.hold_num = data.hold_num;
    this.slide_num = data.slide_num;
    this.touch_num = data.touch_num;
    this.break_num = data.break_num;
    this.total_notes = data.total_notes;
    this.release_date = data.release_date;
    this.locked = data.locked;
    this.lock_type = data.lock_type;
    this.curve = data.curve;
  }

  get level_dx_score(): number {
    const sum = this.tap_num + this.hold_num + this.slide_num + this.break_num + this.touch_num;
    return (sum > 0 ? sum : this.total_notes || 0) * 3;
  }
}

export class SongDifficultyUtage extends SongDifficulty {
  kanji: string;
  description: string;
  diff_id: number;
  is_buddy: boolean;
  buddy_notes?: BuddyNotes;

  constructor(data: any) {
    super(data);
    this.kanji = data.kanji;
    this.description = data.description;
    this.diff_id = data.diff_id;
    this.is_buddy = data.is_buddy;
    this.buddy_notes = data.buddy_notes;
  }
}

export interface SongDifficulties {
  standard: SongDifficulty[];
  dx: SongDifficulty[];
  utage: SongDifficultyUtage[];
}

export class Song {
  id: number;
  title: string;
  artist: string;
  genre: Genre;
  bpm: number;
  map?: string;
  version: number;
  release_date?: string;
  rights?: string;
  aliases?: string[];
  locked?: boolean;
  disabled: boolean;
  difficulties: SongDifficulties;

  constructor(data: any) {
    this.id = data.id;
    this.title = data.title;
    this.artist = data.artist;
    this.genre = data.genre;
    this.bpm = data.bpm;
    this.map = data.map;
    this.version = data.version;
    this.release_date = data.release_date;
    this.rights = data.rights;
    this.aliases = data.aliases;
    this.locked = data.locked;
    this.disabled = Boolean(data.disabled);
    this.difficulties = {
      standard: (data.difficulties?.standard || []).map((d: any) =>
        d instanceof SongDifficulty ? d : new SongDifficulty(d)
      ),
      dx: (data.difficulties?.dx || []).map((d: any) =>
        d instanceof SongDifficulty ? d : new SongDifficulty(d)
      ),
      utage: (data.difficulties?.utage || []).map((d: any) =>
        d instanceof SongDifficultyUtage ? d : new SongDifficultyUtage(d)
      ),
    };
  }

  get_difficulty(type: SongType, level_index: LevelIndex | number): SongDifficulty | undefined {
    if (type === SongType.DX) {
      return this.difficulties.dx.find(diff => diff.level_index === level_index);
    }
    if (type === SongType.STANDARD) {
      return this.difficulties.standard.find(diff => diff.level_index === level_index);
    }
    if (type === SongType.UTAGE) {
      if (typeof level_index === 'number' && level_index >= 100000) {
        return this.difficulties.utage.find(diff => diff.diff_id === level_index);
      }
      return this.difficulties.utage[0];
    }
    return undefined;
  }

  get_difficulties(song_type: SongType | UnsetSentinel = UNSET): SongDifficulty[] {
    if (isUnset(song_type)) {
      return [...this.difficulties.standard, ...this.difficulties.dx, ...this.difficulties.utage];
    }
    if (song_type === SongType.DX) return this.difficulties.dx;
    if (song_type === SongType.STANDARD) return this.difficulties.standard;
    if (song_type === SongType.UTAGE) return this.difficulties.utage;
    return [];
  }

  get_divingfish_id(type: SongType, level_index: LevelIndex | number): number {
    const diff = this.get_difficulty(type, level_index);
    if (diff) {
      if (diff.type === SongType.STANDARD) return this.id;
      if (diff.type === SongType.DX) return this.id + 10000;
      if (diff.type === SongType.UTAGE) return (diff as SongDifficultyUtage).diff_id;
    }
    throw new Error(`No difficulty found for type ${type} and level index ${level_index}`);
  }

  get_divingfish_ids(song_type: SongType | UnsetSentinel = UNSET): Set<number> {
    const ids = new Set<number>();
    for (const difficulty of this.get_difficulties(song_type)) {
      if (difficulty.type === SongType.UTAGE) {
        ids.add((difficulty as SongDifficultyUtage).diff_id);
      } else {
        ids.add(this.get_divingfish_id(difficulty.type, difficulty.level_index as number));
      }
    }
    return ids;
  }
}

export type AuthType = 'oauth' | 'user_token' | 'import_token' | 'cookie';

export class PlayerIdentifier {
  qq?: number;
  username?: string;
  friend_code?: number;
  credentials?: string | Record<string, any>;
  access_token?: string;
  auth_type?: AuthType;

  constructor(data: Partial<PlayerIdentifier> = {}) {
    this.qq = data.qq;
    this.username = data.username;
    this.friend_code = data.friend_code;
    this.credentials = data.credentials;
    this.access_token = data.access_token;
    this.auth_type = data.auth_type;
  }

  private static _isValidPositiveInt(val: number | undefined): val is number {
    return typeof val === 'number' && Number.isInteger(val) && val > 0;
  }

  private static _isValidString(val: string | undefined): val is string {
    return typeof val === 'string' && val.trim().length > 0;
  }

  _is_empty(): boolean {
    return (
      !PlayerIdentifier._isValidPositiveInt(this.qq) &&
      !PlayerIdentifier._isValidString(this.username) &&
      !PlayerIdentifier._isValidPositiveInt(this.friend_code) &&
      this.credentials === undefined &&
      !PlayerIdentifier._isValidString(this.access_token)
    );
  }

  _as_diving_fish(): Record<string, any> {
    if (PlayerIdentifier._isValidPositiveInt(this.qq)) return { qq: this.qq.toString() };
    if (PlayerIdentifier._isValidString(this.username)) return { username: this.username.trim() };
    if (this.friend_code !== undefined) {
      throw new InvalidPlayerIdentifierError("Friend code is not applicable for Diving Fish");
    }
    throw new InvalidPlayerIdentifierError("No valid identifier provided");
  }

  _as_lxns(): string {
    if (PlayerIdentifier._isValidPositiveInt(this.friend_code)) return this.friend_code.toString();
    if (PlayerIdentifier._isValidPositiveInt(this.qq)) return `qq/${this.qq}`;
    if (this.username !== undefined) {
      throw new InvalidPlayerIdentifierError("Username is not applicable for LXNS");
    }
    throw new InvalidPlayerIdentifierError("No valid identifier provided");
  }
}

export abstract class PlayerItem {
  abstract id: number;
  abstract name: string;
}

export interface PlayerItemConstructor<T extends PlayerItem = PlayerItem> {
  new (data: any): T;
  _namespace(): string;
}

export class PlayerTrophy extends PlayerItem {
  id: number;
  name: string;
  color: TrophyColor | string;
  description?: string;
  genre?: string;
  release_date?: string;
  required?: CollectionRequired[];

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
    this.color = data.color;
    this.description = data.description;
    this.genre = data.genre;
    this.release_date = data.release_date;
    this.required = data.required;
  }

  static _namespace(): string {
    return "trophies";
  }
}

export class PlayerIcon extends PlayerItem {
  id: number;
  name: string;
  description?: string;
  genre?: string;
  release_date?: string;
  required?: CollectionRequired[];

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
    this.description = data.description;
    this.genre = data.genre;
    this.release_date = data.release_date;
    this.required = data.required;
  }

  static _namespace(): string {
    return "icons";
  }
}

export class PlayerNamePlate extends PlayerItem {
  id: number;
  name: string;
  description?: string;
  genre?: string;
  release_date?: string;
  required?: CollectionRequired[];

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
    this.description = data.description;
    this.genre = data.genre;
    this.release_date = data.release_date;
    this.required = data.required;
  }

  static _namespace(): string {
    return "nameplates";
  }
}

export class PlayerFrame extends PlayerItem {
  id: number;
  name: string;
  description?: string;
  genre?: string;
  release_date?: string;
  required?: CollectionRequired[];

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
    this.description = data.description;
    this.genre = data.genre;
    this.release_date = data.release_date;
    this.required = data.required;
  }

  static _namespace(): string {
    return "frames";
  }
}

export class PlayerPartner extends PlayerItem {
  id: number;
  name: string;

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
  }

  static _namespace(): string {
    return "partners";
  }
}

export class PlayerChara extends PlayerItem {
  id: number;
  name: string;

  constructor(data: any) {
    super();
    this.id = data.id;
    this.name = data.name;
  }

  static _namespace(): string {
    return "charas";
  }
}

export interface PlayerRegion {
  region_id: number;
  region_name: string;
  play_count: number;
  created_at: Date | string;
}

export class Player {
  name: string;
  rating: number;

  constructor(data: any) {
    this.name = data.name;
    this.rating = data.rating;
  }
}

export class DivingFishPlayer extends Player {
  nickname: string;
  plate: string;
  additional_rating: number;

  constructor(data: any) {
    super(data);
    this.nickname = data.nickname;
    this.plate = data.plate;
    this.additional_rating = data.additional_rating;
  }
}

export class LXNSPlayer extends Player {
  friend_code: number;
  course_rank: number;
  class_rank: number;
  star: number;
  frame?: PlayerFrame;
  icon?: PlayerIcon;
  trophy?: PlayerTrophy;
  name_plate?: PlayerNamePlate;
  upload_time?: string;

  constructor(data: any) {
    super(data);
    this.friend_code = data.friend_code;
    this.course_rank = data.course_rank;
    this.class_rank = data.class_rank;
    this.star = data.star;
    this.frame = data.frame;
    this.icon = data.icon;
    this.trophy = data.trophy;
    this.name_plate = data.name_plate;
    this.upload_time = data.upload_time;
  }
}

export class ArcadePlayer extends Player {
  is_login: boolean;
  icon?: PlayerIcon;
  trophy?: PlayerTrophy;
  name_plate?: PlayerNamePlate;

  constructor(data: any) {
    super(data);
    this.is_login = data.is_login;
    this.icon = data.icon;
    this.trophy = data.trophy;
    this.name_plate = data.name_plate;
  }
}

export class WechatPlayer extends Player {
  friend_code: number;
  star: number;
  trophy?: PlayerTrophy;
  token?: string;

  constructor(data: any) {
    super(data);
    this.friend_code = data.friend_code;
    this.star = data.star;
    this.trophy = data.trophy;
    this.token = data.token;
  }
}

export interface AreaCharacter {
  name: string;
  illustrator: string;
  description1: string;
  description2: string;
  team: string;
  props: Record<string, string>;
}

export interface AreaSong {
  id?: number;
  title: string;
  artist: string;
  description: string;
  illustrator?: string;
  movie?: string;
}

export class Area {
  id: string;
  name: string;
  comment: string;
  description: string;
  video_id: string;
  characters: AreaCharacter[];
  songs: AreaSong[];

  constructor(data: any) {
    this.id = data.id;
    this.name = data.name;
    this.comment = data.comment;
    this.description = data.description;
    this.video_id = data.video_id;
    this.characters = data.characters;
    this.songs = data.songs;
  }
}

export class Score {
  id: number;
  song_name?: string;
  level: string;
  level_index: LevelIndex;
  achievements?: number;
  fc?: FCType;
  fs?: FSType;
  dx_score?: number;
  dx_star?: number;
  dx_rating?: number;
  play_count?: number;
  play_time?: Date | string;
  upload_time?: string;
  last_played_time?: string;
  rate?: RateType;
  type: SongType;

  constructor(data: any) {
    this.id = data.id;
    this.song_name = data.song_name;
    this.level = data.level;
    this.level_index = data.level_index;
    this.achievements = data.achievements;
    this.fc = data.fc;
    this.fs = data.fs;
    this.dx_score = data.dx_score;
    this.dx_star = data.dx_star;
    this.dx_rating = data.dx_rating;
    this.play_count = data.play_count;
    this.play_time = data.play_time;
    this.upload_time = data.upload_time;
    this.last_played_time = data.last_played_time;
    this.rate = data.rate;
    this.type = data.type;
  }

  _compare(other?: Score): Score {
    if (!other) return this;
    if (this.achievements !== other.achievements) {
      if (this.achievements === undefined) return other;
      if (other.achievements === undefined) return this;
      return this.achievements > other.achievements ? this : other;
    }
    if (this.rate !== other.rate) {
      const self_rate = this.rate !== undefined ? this.rate : 100;
      const other_rate = other.rate !== undefined ? other.rate : 100;
      return self_rate < other_rate ? this : other;
    }
    if (this.fc !== other.fc) {
      const self_fc = this.fc !== undefined ? this.fc : 100;
      const other_fc = other.fc !== undefined ? other.fc : 100;
      return self_fc < other_fc ? this : other;
    }
    if (this.fs !== other.fs) {
      const self_fs = this.fs !== undefined ? this.fs : -1;
      const other_fs = other.fs !== undefined ? other.fs : -1;
      return self_fs > other_fs ? this : other;
    }
    if (this.dx_score !== other.dx_score) {
      if (this.dx_score === undefined) return other;
      if (other.dx_score === undefined) return this;
      return this.dx_score > other.dx_score ? this : other;
    }
    return this;
  }

  _join(other?: Score): Score {
    if (!other) return new Score({ ...this });
    const selfNormId = normalizeSongId(this.id, this.type);
    const otherNormId = normalizeSongId(other.id, other.type);
    if (selfNormId !== otherNormId || this.level_index !== other.level_index || this.type !== other.type) {
      throw new Error("Cannot join scores with different song IDs, level indexes, or types");
    }

    const pickMax = (a?: number, b?: number): number | undefined => {
      if (a === undefined) return b;
      if (b === undefined) return a;
      return Math.max(a, b);
    };

    const self_fc = this.fc !== undefined ? this.fc : 100;
    const other_fc = other.fc !== undefined ? other.fc : 100;
    const best_fc = Math.min(self_fc, other_fc);

    const self_fs = this.fs !== undefined ? this.fs : -1;
    const other_fs = other.fs !== undefined ? other.fs : -1;
    const best_fs = Math.max(self_fs, other_fs);

    const self_rate = this.rate !== undefined ? this.rate : 100;
    const other_rate = other.rate !== undefined ? other.rate : 100;
    const best_rate = Math.min(self_rate, other_rate);

    return new Score({
      ...this,
      song_name: this.song_name ?? other.song_name,
      achievements: pickMax(this.achievements, other.achievements),
      fc: best_fc !== 100 ? (best_fc as FCType) : undefined,
      fs: best_fs !== -1 ? (best_fs as FSType) : undefined,
      rate: best_rate !== 100 ? (best_rate as RateType) : undefined,
      dx_score: pickMax(this.dx_score, other.dx_score),
      dx_star: pickMax(this.dx_star, other.dx_star),
      dx_rating: pickMax(this.dx_rating, other.dx_rating),
      play_count: pickMax(this.play_count, other.play_count),
      play_time: this.play_time ?? other.play_time,
      upload_time: this.upload_time ?? other.upload_time,
      last_played_time: this.last_played_time ?? other.last_played_time,
    });
  }
}

export class ScoreExtend extends Score {
  title: string;
  level_value: number;
  level_dx_score: number;
  version: number;

  constructor(data: any) {
    super(data);
    this.title = data.title;
    this.level_value = data.level_value;
    this.level_dx_score = data.level_dx_score;
    this.version = data.version;
  }
}

export class PlateObject {
  song: Song;
  levels: Set<LevelIndex>;
  scores: ScoreExtend[];

  constructor(data: any) {
    this.song = data.song;
    this.levels = data.levels;
    this.scores = data.scores;
  }
}

export class PlayerSong {
  song: Song;
  scores: ScoreExtend[];

  constructor(data: any) {
    this.song = data.song;
    this.scores = data.scores;
  }
}

export class PlayerBests {
  rating: number;
  rating_b35: number;
  rating_b15: number;
  scores_b35: ScoreExtend[];
  scores_b15: ScoreExtend[];
  standard_selections?: ScoreExtend[];
  dx_selections?: ScoreExtend[];

  constructor(data: any) {
    this.rating = data.rating;
    this.rating_b35 = data.rating_b35;
    this.rating_b15 = data.rating_b15;
    this.scores_b35 = data.scores_b35;
    this.scores_b15 = data.scores_b15;
    this.standard_selections = data.standard_selections;
    this.dx_selections = data.dx_selections;
  }

  get scores(): ScoreExtend[] {
    return [...this.scores_b35, ...this.scores_b15];
  }
}
