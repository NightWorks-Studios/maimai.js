# maimai.js

**maimai.js** 是一个将 Python 库 [maimai.py](https://github.com/TrueRou/maimai.py)（已同步至 `v1.7.0`）**移植为 JavaScript/TypeScript 的查分库**，用于获取 maimai DX 玩家信息、曲目与谱面数据、定数拟合曲线、B50 与牌子进度。

## 特性

- **全协议支持** —— 原生支持 **LXNS（落雪咖啡屋）**（Developer API、个人 API `X-User-Token`、OAuth 2.0 `Bearer`）、**DivingFish（水鱼查分器）**（公开 B50 查询、OAuth 2.0 `Bearer`、账号 Cookie 及 `ETag`/`304` 缓存）与 **Wahlap（微信公众号）**。
- **对齐最新游戏规则** —— 同步 `maimai.py v1.7.0` 国服 2027（`MAIMAI_DX_CIRCLE`）与日服（`MAIMAI_DX_MAGICAL`）版本/牌子映射、B15 包含前一代名义版本（`PRiSM PLUS` 起算）、`SSS+`（≥ 100.5%）且 AP/AP+ 额外 `+1` Rating 加成，以及宴会场（`id > 100000`）曲目兼容。
- **轻量与类型安全** —— 基于原生 `fetch`、`lru-cache`（支持 TTL、命名空间清理与并发去重）及 `cheerio/slim`（兼容 Node.js 18+），完整导出 ESM / CJS 与 `.d.ts` 类型定义。

> **致谢**：感谢 [@TrueRou](https://github.com/TrueRou) 与 `maimai.py` 的开源设计与数据模型。

## 安装指南

```bash
npm install maimai.js
```

## Provider 支持状态

| 接口 (Provider) | 导出类名 | 状态 | 说明 |
| -------------- | -------- | ---- | ---- |
| LXNS (落雪) | `LXNSProvider` | 🟢 完整支持 | 支持 Developer API、个人 API (`X-User-Token`)、OAuth 2.0 (`Bearer`) 及全部公开/玩家端点 |
| DivingFish (水鱼) | `DivingFishProvider` | 🟢 完整支持 | 支持公开 B50 查询、OAuth 2.0 (`Bearer`) 与 `ETag`/`304` 缓存；旧版 `Developer-Token` 与 `/dev/*` 已于 2027-01-01 停服（返回 `410 Gone` / `DeprecatedEndpointError`） |
| Wechat (微信公众号) | `WechatProvider` | 🟢 完整支持 | 需在 Node.js 等允许自定义 `Cookie` 请求头的服务端环境运行 |
| Yuzu | `YuzuProvider` | 🟢 完整支持 | 提供曲目别名词典 |
| Local | `LocalProvider` | 🟢 完整支持 | 内嵌与 `maimai.py v1.7.0` 一致的静态收藏品与区域 JSON |
| Hybrid | `HybridProvider` | 🟢 完整支持 | 混合聚合数据源 |
| Arcade (街机 FFI) | `ArcadeProvider` | 🔴 未移植 | 依赖闭源组件 `maimai_ffi`，调用会抛出 `ArcadeError` |

## 快速使用

### 1. LXNS（落雪咖啡屋）

```ts
import { MaimaiClient, PlayerIdentifier, LXNSProvider } from 'maimai.js';

const client = new MaimaiClient();

// 方式一：Developer API（好友码或绑定的 QQ 号）
const lxns = new LXNSProvider('your-developer-token');
const ident = new PlayerIdentifier({ qq: 114514 });

const player = await client.players(ident, lxns);
const bests = await client.bests(ident, lxns);
console.log(player.name, bests.rating, bests.rating_b35, bests.rating_b15);

// 落雪扩展接口
const detail = await lxns.get_bests_detail(ident, client);
const apBests = await lxns.get_scores_ap_best(ident, client);
const recents = await lxns.get_records(ident, client);
const heatmap = await lxns.get_heatmap(ident, client);
const trend = await lxns.get_trend(ident, client);
const jacketUrl = LXNSProvider.assetUrl('jacket', 834);

// 方式二：个人 API 密钥（X-User-Token）或 OAuth 2.0（Bearer）
const personalIdent = new PlayerIdentifier({ credentials: 'your-user-token', auth_type: 'user_token' });
const oauthIdent = new PlayerIdentifier({ access_token: 'your-oauth-access-token' });
const myScores = await lxns.get_scores_all(oauthIdent, client);
```

### 2. DivingFish（水鱼查分器）

```ts
import { MaimaiClient, PlayerIdentifier, DivingFishProvider } from 'maimai.js';

const client = new MaimaiClient();

// 方式一：公开查询 B50（无需 Token，只需用户名或绑定的 QQ，前提是用户未开启隐私保护）
const df = new DivingFishProvider();
const publicIdent = new PlayerIdentifier({ qq: 114514 }); // 或 { username: 'your-username' }
const player = await client.players(publicIdent, df);
const bests = await client.bests(publicIdent, df);
console.log(player.name, bests.rating);

// 方式二：OAuth 2.0 查询全量成绩、单曲成绩与牌子进度（直接传 access_token，无需填 username/qq）
// 注意：水鱼 OAuth 已停用 subject=qq:，换票请使用 ref: / sub: / username:
const oauthIdent = new PlayerIdentifier({ access_token: 'your-oauth-access-token' });
const allScores = await df.get_scores_all(oauthIdent, client);
const plateScores = await df.get_plate_scores(oauthIdent, ['maimai でらっくす'], client);
const coverUrl = DivingFishProvider.coverUrl(834);
```

### 3. 微信数据网页（仅 Node.js 等后端环境）

```ts
import { MaimaiClient, WechatProvider, PlayerIdentifier } from 'maimai.js';

const client = new MaimaiClient();
const ident = new PlayerIdentifier({ credentials: 'your-cookies-session' });
const records = await client.records(ident, new WechatProvider());
```

## 主要扩展方法与异常类型

- **LXNS 扩展方法**：`update_player`、`get_song_list`、`get_song`、`get_bests_detail`、`get_scores_ap_best`、`get_score_best`、`get_records`、`get_heatmap`、`get_trend`、`get_score_history`、`get_collection_progress`、`upload_html`、`get_courses`、`get_course`、`get_trophies`、`get_collection_item`、`get_collection_genres`、`get_collection_genre`、`LXNSProvider.assetUrl()`、`exchange_oauth_token`、`get_oauth_userinfo`、`get_user_profile`、`get_user_token`。
- **DivingFish 扩展方法**：`get_plate_scores`、`get_profile`、`update_profile`、`update_score_one`、`update_scores_html`、`delete_scores`、`get_test_data`、`get_rating_ranking`、`DivingFishProvider.coverUrl()`。
- **细化异常类型**（`src/exceptions.ts`）：`InvalidPlayerIdentifierError`、`InvalidDeveloperTokenError`、`InvalidTokenError`、`PrivacyLimitationError`、`RateLimitError`、`DeprecatedEndpointError`、`InvalidJsonError`、`ArcadeError`。

## 开发、测试与打包

```bash
cd maimai.js
npm install
npm run typecheck
npm test
npm run build
```

目录结构：

```
├── src
│    ├── providers     - 各平台查分与数据源模块（LXNS / DivingFish / Wechat / Yuzu / Local / Hybrid / Arcade）
│    ├── utils         - HTTP 工具、HTML 解析与定数/Rating 计算
│    ├── enums.ts      - 版本/牌子枚举、映射与曲目 ID 归一化
│    ├── models.ts     - 玩家、曲目、谱面、成绩与收藏品数据模型
│    ├── exceptions.ts - 异常类型定义
│    ├── cache.ts      - 基于 lru-cache 的缓存驱动（支持 TTL 与命名空间清理）
│    └── maimai.ts     - MaimaiClient 主入口
└── tests              - Vitest 单元测试套件
```

All Rights Reserved by original `maimai.py` authors.
