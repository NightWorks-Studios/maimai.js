# maimai.js

**maimai.js** 是一个将 Python 库 [maimai.py](https://github.com/TrueRou/maimai.py) **移植为 JavaScript/TypeScript 的查分库**。它可以用来轻松实现 maimai DX 查分工具，获取玩家数据、谱面数据、定数曲线或分数。

## 特性

- **全协议支持** —— 与 `maimai.py` 一致，原生支持 **LXNS（落雪咖啡屋）**（含 Developer API、个人 API `X-User-Token` 与 OAuth 2.0 `Bearer`）、**DivingFish（水鱼查分器）**（含 OAuth 2.0 `Bearer`、账号 Cookie 及兼容旧版 Developer-Token）与 **Wahlap（微信公众号）** 获取玩家分数、收藏品与游玩记录。
- **现代化架构** —— 原生 `Promise` 操作结合轻量级内置缓存驱动（基于 `lru-cache`，支持 TTL 与并发去重）。利用原生 `fetch` API 访问网络接口，轻量无冗余依赖。
- **完全类型安全** —— 采用 TypeScript 编写，每个字段附带严格接口规范和静态检查，完整导出 `.d.ts` 类型定义。

> **致谢**: 感谢 [@TrueRou](https://github.com/TrueRou) 与 maimai.py 的开源设计与数据抽象模型。

## 安装指南

建议使用 npm 或是同类包管理器进行安装：

```bash
npm install maimai.js
```

## 功能对比

| 接口 (Provider) | 模块导入方法 | 在 `maimai.js` 的状态 | 注解与说明 |
| -------------- | ----------- | ----------------- | --------------- |
| LXNS (落雪) | `LXNSProvider` | 🟢 全部完成 | 支持 Developer API、个人 API (`X-User-Token`)、OAuth 2.0 (`Bearer`) 及全部公开/玩家接口 |
| DivingFish (水鱼) | `DivingFishProvider` | 🟢 全部完成 | 支持 OAuth 2.0 (`Bearer`)、账号密码登录与 ETag 缓存（旧版 `Developer-Token` 与 `/dev/*` 将于 2027-01-01 下线） |
| Wechat (微信公众号) | `WechatProvider` | 🟢 全部完成 | 需在 Node.js 等允许自定义 `Cookie` 请求头的后端环境运行 |
| Yuzu | `YuzuProvider` | 🟢 全部完成 | 提供曲目别名词典支持 |
| Local | `LocalProvider` | 🟢 全部完成 | 读取本地附属文件数据 |
| Hybrid | `HybridProvider` | 🟢 全部完成 | 混合聚合数据源 |
| Arcade (街机 FFI) | `ArcadeProvider` | 🔴 未进行移植 | 依赖闭源的私有打包组件 `maimai_ffi` |

## 快速使用

### LXNS（落雪咖啡屋）

```ts
import { MaimaiClient, PlayerIdentifier, LXNSProvider } from 'maimai.js';

const client = new MaimaiClient();

// 方式一：Developer API（好友码或 QQ）
const lxns = new LXNSProvider('your-developer-token');
const ident = new PlayerIdentifier({ qq: 114514 });
const player = await client.players(ident, lxns);
const bests = await client.bests(ident, lxns);
console.log(player.name, bests.rating);

// 方式二：OAuth 2.0 Access Token 或个人 API 密钥
const oauthIdent = new PlayerIdentifier({ access_token: 'your-oauth-access-token' });
const records = await lxns.get_records(oauthIdent, client);
```

### DivingFish（水鱼查分器）

```ts
import { MaimaiClient, PlayerIdentifier, DivingFishProvider } from 'maimai.js';

const client = new MaimaiClient();

// 推荐：OAuth 2.0 Access Token（Bearer）
const df = new DivingFishProvider({ access_token: 'your-oauth-access-token' });
const ident = new PlayerIdentifier({ username: 'your-username' });
const allScores = await df.get_scores_all(ident, client);
const plateScores = await df.get_plate_scores(ident, ['maimai でらっくす'], client);
```

### 微信数据网页（仅 Node.js 等后端环境）

```ts
import { MaimaiClient, WechatProvider, PlayerIdentifier } from 'maimai.js';

const client = new MaimaiClient();

const ident = new PlayerIdentifier({ credentials: 'your-cookies-session' });
const records = await client.records(ident, new WechatProvider());
records.forEach(r => {
  console.log(`游玩时间: ${r.play_time}, 谱面类型: ${r.type}, 达成率: ${r.achievements}`);
});
```

注意：由于街机通信获取 QR 代码模块涉及到闭源 Python C++ FFI `maimai-ffi`，目前在 JS 暂不支持自动生成 QR 或直接通信，对应 API 默认会抛出 `ArcadeError`。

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
│    ├── providers     - 各平台查分与数据源模块（LXNS / DivingFish / Wechat / Yuzu / Local / Hybrid）
│    ├── utils         - HTTP 工具、HTML 解析与定数/Rating 计算
│    ├── enums.ts      - 枚举、版本映射与曲目 ID 归一化
│    ├── models.ts     - 玩家、曲目、谱面、成绩与收藏品数据模型
│    ├── exceptions.ts - 异常类型定义
│    ├── cache.ts      - 基于 lru-cache 的缓存驱动（支持 TTL 与命名空间清理）
│    └── maimai.ts     - MaimaiClient 主入口
└── tests              - Vitest 单元测试套件
```

All Rights Reserved by original `maimai.py` authors.
