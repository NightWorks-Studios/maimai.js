import { LRUCache } from 'lru-cache';

export class SimpleMemoryCache {
  private cache: LRUCache<string, any>;

  constructor(max: number = 50000) {
    this.cache = new LRUCache({
      max,
    });
  }

  private _key(key: any, namespace?: string): string {
    return `${namespace || 'default'}:${key}`;
  }

  async get(key: any, default_value: any = undefined, namespace?: string): Promise<any> {
    const k = this._key(key, namespace);
    const val = this.cache.get(k);
    return val !== undefined ? val : default_value;
  }

  async set(key: any, value: any, ttl?: number, namespace?: string): Promise<void> {
    const k = this._key(key, namespace);
    this.cache.set(k, value, ttl !== undefined && ttl > 0 ? { ttl: ttl * 1000 } : undefined);
  }

  async multi_set(items: Iterable<[any, any]>, namespace?: string, ttl?: number): Promise<void> {
    const opts = ttl !== undefined && ttl > 0 ? { ttl: ttl * 1000 } : undefined;
    for (const [key, value] of items) {
      this.cache.set(this._key(key, namespace), value, opts);
    }
  }

  async multi_get(keys: Iterable<any>, namespace?: string): Promise<any[]> {
    const results = [];
    for (const key of keys) {
      const val = this.cache.get(this._key(key, namespace));
      if (val !== undefined) results.push(val);
    }
    return results;
  }

  async clear_namespace(namespace: string): Promise<void> {
    const prefix = `${namespace}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }
}
