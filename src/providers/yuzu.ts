import { IAliasProvider } from './base';
import type { MaimaiClient } from '../maimai';
import { InvalidJsonError, MaimaiJsError } from '../exceptions';
import { normalizeSongId } from '../enums';
import { requireJson, withTimeout } from '../utils/http';

export class YuzuProvider extends IAliasProvider {
  base_url = "https://www.yuzuchan.moe/api/";

  _hash(): string {
    return `yuzu:${this.base_url}`;
  }

  async _check_response(resp: Response): Promise<any> {
    if (!resp.ok) {
      throw new MaimaiJsError(`HTTP Error ${resp.status}: ${resp.statusText}`, resp.status);
    }
    return await requireJson(resp);
  }

  async get_aliases(client: MaimaiClient): Promise<Record<number, string[]>> {
    const fetchFn = (client as any)._client?.get
      ? (url: string) => (client as any)._client.get(url)
      : (url: string) => fetch(url, withTimeout(undefined, client._timeout));
    const resp = await fetchFn(this.base_url + "maimaidx/maimaidxalias");
    const resp_json = await this._check_response(resp);
    if (!Array.isArray(resp_json?.content)) {
      throw new InvalidJsonError("Unexpected Yuzu alias response format: missing 'content' array");
    }
    const grouped: Record<number, string[]> = {};
    for (const item of resp_json.content) {
      if (!item || typeof item.SongID !== 'number' || !Array.isArray(item.Alias)) continue;
      const songId = normalizeSongId(item.SongID);
      if (!grouped[songId]) grouped[songId] = [];
      grouped[songId].push(...item.Alias);
    }
    return grouped;
  }
}
