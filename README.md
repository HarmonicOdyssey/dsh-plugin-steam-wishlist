# Steam 愿望单雷达 · DSH 插件

`dsh-plugin-steam-wishlist` 是 DeepSeek Harness（DSH）的 Host-only 插件：采集 [SteamDB Most Wishlisted](https://steamdb.info/stats/mostwished/) 前 100 条，用 Steam 官方商店公开元数据补全信息，再按你的资源画像筛选“小体量、一人或几个人可能做得动”的候选，并按 ISO 周保存品类趋势与筛选结果。

- 源码与 Release：[GitHub · HarmonicOdyssey/dsh-plugin-steam-wishlist](https://github.com/HarmonicOdyssey/dsh-plugin-steam-wishlist)
- npm 包（安装与更新通道）：`dsh-plugin-steam-wishlist`
- 运行要求：DSH `^0.3.0-rc.4` 或 `^0.4.0-rc.2`、Node.js `>=22`；零第三方运行时依赖，无需 API Key。

## 先看口径

1. **SteamDB 没有公开愿望单数量。** 页面原文：*“Number of wishlists is unknown as Steam does not publicise it. Number of followers is separate.”* 页面提供的可排序公开数字是 **Follows（关注者）** 和 **7d Gain（7 日新增关注）**。本插件把它们当作需求热度代理，不把它们写成愿望单数、销量或“经核实的真实流量”。
2. **前 100 名是热度区间，不是“每个都适合小团队”。** 2026-W51 快照中，动作冒险/动作 RPG 有 25 款、多人在线 24 款，大量条目来自 Valve、Capcom、SEGA、Nexon、网易等大型组织。
3. **“小体量”是待验证的启发式。** 插件只读取公开品类、商店功能、开发商/发行商、标题与简介措辞；它不知道真实团队人数、外包成本或工期。报告用“优先验证”而不是“保证能做”。
4. **分数是决策辅助，不是预测。** 所有分数是当周 Top 100 内的相对规则分；人时、预算与品类基准都是可调整的规划假设。

## 从 GitHub 安装与自动更新

本插件按 DSH 的标准发布链路发布：**GitHub 管源码与 Release；推送 `v*` 标签后由 GitHub Actions 测试并发布到 npm；DSH 从 npm 安装并按包名保存依赖；更新 UI 由 DSH 内置插件管理器提供。**

1. 打开 DSH 的 **插件 → 添加插件**。
2. 输入包名 `dsh-plugin-steam-wishlist`，安装并启用。用户不需要粘贴 GitHub URL。
3. 打开已安装插件详情页，DSH 会自动检查 npm `latest`。有新版本时显示 **更新到 x.y.z**；确认后由内置管理器更新，失败会尝试恢复旧版。
4. 这是“自动检查、用户确认后更新”，不是后台静默升级。本插件**没有也不会**自己实现版本检查、更新按钮或绕过确认/回滚流程。

命令行等价方式（profile 名按实际替换）：

```sh
dsh plugin --profile desktop add dsh-plugin-steam-wishlist
```

发布维护者的新版本步骤：

1. 更新 `package.json.version` 与本文件 `CHANGELOG.md`，运行 `npm test`。
2. 提交并推送 main；创建与版本一致的 tag，例如 `git tag v1.0.0 && git push origin main v1.0.0`。
3. 确认 GitHub Actions 的 `Publish` 成功、GitHub Release 已创建、`npm view dsh-plugin-steam-wishlist version` 等于新版本。
4. 在 DSH 插件详情页点 **重新检查**，应出现新版本更新项。

首次发布由维护者用本机 npm 登录发布；之后的 Actions 使用 `NPM_TOKEN` secret 或在 npm 包设置中配置的 Trusted Publishing（GitHub OIDC）。不要提交任何 token 或 cookie。

## 在 DSH 里怎么用

直接用自然语言告诉助手，例如：

- “用 Steam 愿望单雷达更新我的资源画像：我是 1 个人，每周 20 小时，能做 9 个月，预算 500 美元；编程 3 分，设计 2 分，2D 美术 1 分，3D 0 分，音频 0 分。然后重新看 2026-W51 周报。”
- “刷新本周 Steam 愿望单雷达，并告诉我优先验证什么。”
- “SteamDB 浏览器检查拦住了，我已经把页面另存为 `C:\...\mostwished.html`，导入它。”
- “查看品类趋势，和上周相比哪些品类变多、哪些热度上升？”

首次使用建议顺序：**设置真实资源画像 → 刷新或导入本周 → 看周报 → 下周再刷新 → 看趋势**。

### 五个模型工具

| 工具 | 作用 |
| --- | --- |
| `steam_wishlist_refresh` | 直接访问 SteamDB 当前页，取前 100，补全 Steam 商店元数据，按 Asia/Shanghai ISO 周保存，重算筛选与趋势。默认不覆盖已有周快照；确实要替换才传 `force:true`。 |
| `steam_wishlist_import` | 导入用户在真实浏览器中保存的完整 HTML 或包含 100 行的紧凑 JSON 采集文件；后续补全、筛选、报告与 refresh 相同。用于直接访问被 Cloudflare 拦截时。 |
| `steam_wishlist_profile` | `action:"get"` 查看；`action:"set"` 传部分 `profile` 字段合并保存，并重算全部已记录周的筛选与报告。 |
| `steam_wishlist_report` | 用当前资源画像重算周报，返回有界的优先清单、可考虑项与报告路径。默认最新周，可传 `week:"2026-W51"`。 |
| `steam_wishlist_trends` | 重建 `trends.json` 和趋势报告，返回品类结构；有两周以上才给出周环比，首周不会编造比较。 |

工具默认数据目录是当前工具工作区下的 `steam-wishlist-analysis/data`；可在插件配置 `dataDir` 或每次调用传 `dataDir` 覆盖。报告写到数据目录同级的 `reports/`。

## 个人资源画像

首次运行会创建 `data/profile.json`，其中的初始画像是**明确标注的示例假设**（1 人、每周 20 小时、9 个月、$500、技能占位值）。它只让流程可跑，不代表你的真实资源；请先更新，再据此做决策。

| 字段 | 含义 | 取值 |
| --- | --- | --- |
| `label` | 画像名称 | 非空文本，≤120 字符 |
| `teamSize` | 实际可投入人数 | 1–20 整数 |
| `hoursPerWeek` | 每人每周可投入小时 | 1–100 |
| `monthsAvailable` | 规划周期（月） | 1–60 |
| `budgetUsd` | 可用于外包、工具、素材的预算（美元） | ≥0 |
| `skills` | 自评能力：`0` 不会、`1` 入门、`2` 能独立交付、`3` 强项 | 每项 0–3 |
| `preferredCategories` | 想优先看的品类 | 品类 ID 数组，资源分 +8 |
| `avoidCategories` | 回避的品类 | 品类 ID 数组，资源分 −35 并标记回避；不能与偏好重叠 |
| `notes` | 备注 | ≤2000 字符 |

技能键：`programming`、`design`、`writing`、`art2d`、`art3d`、`audio`、`marketing`。

`skillsConfirmed` 是插件管理的状态字段，不需要手动填写。只有一次 `set` 同时提供全部 7 个技能键时才会标记为已确认；如果只填写了人数、时间、预算等已知事实，报告会继续明确警告“技能自评仍为示例占位”，不会把占位技能分当成真实个人匹配结论。

可控品类 ID（固定的启发式分类法 `TAXONOMY_VERSION=1`）：

| 品类 ID | 报告名称 | 小体量基线 | 人时基准 | 预算基准 |
| --- | --- | ---: | ---: | ---: |
| `puzzle_casual` | 解谜 / 休闲 | 82 | 350 h | $200 |
| `cozy_life_sim` | 温馨生活 / 经营 | 72 | 900 h | $600 |
| `simulation_strategy` | 模拟 / 策略 | 66 | 1300 h | $800 |
| `narrative_adventure` | 叙事 / 悬疑冒险 | 64 | 700 h | $500 |
| `roguelike_arcade` | 肉鸽 / 动作街机 | 57 | 1100 h | $800 |
| `turn_based_rpg` | 回合制 / 剧情 RPG | 52 | 2200 h | $1500 |
| `systems_sandbox` | 系统沙盒 / 沉浸模拟 | 50 | 1800 h | $1500 |
| `horror_survival` | 恐怖 / 生存恐怖 | 40 | 1600 h | $1200 |
| `multiplayer_online` | 多人联机 / 在线 | 36 | 2600 h | $2000 |
| `sandbox_survival` | 开放世界 / 生存建造 | 30 | 3200 h | $2500 |
| `action_adventure` | 动作冒险 / 动作 RPG | 18 | 4600 h | $5000 |
| `other` | 其他 / 待归类 | 35 | 1800 h | $1500 |

品类由标题/英文简介关键词与 Steam 官方 genres/features 规则判定，例如 MMO/F2P 优先归入在线，生活模拟/农场归入温馨经营，生存建造归入重制作风险。它是可解释的启发式，不是人工逐条编辑的分类；`other` 表示元数据不足或未命中规则。

## 筛选规则

### 小体量分 `scopeScore`（0–100）

从品类基线出发：

- Steam 标记 `Indie`：+4；Steam 仅列 **1 个开发主体**且发行主体 ≤1：+8。报告会写“不等于个人或实际人数”。
- 命中大型开发商或大型发行商名单：−45；标题命中成熟 IP/续作：−22。
- F2P / MMO / 持续运营：−22；Steam 功能只有多人/合作、没有单人：−12。
- 简介/标题命中重制作信号（开放世界、电影化、第一/第三人称、大规模、持续在线等）：每个 −8，最多 −24。
- 公开描述过短或缺少商店元数据：仅记录不确定性。

判定：`≥60` 小体量候选；`38–59` 需核实体量；`<38` 体量偏重。DLC/非 `game` 条目直接剔除。

### 需求分 `marketDemandScore`（0–100）

在该周非 DLC 游戏内做相对比较：`65% × log10(Follows) 的 min–max 归一化 + 35% × (7d Gain / Follows) 的 min–max 归一化`。因此它是“本周 Top 100 内谁的热度代理更强”，不是绝对市场大小。关注者合计、7 日新增关注合计和每款原始数字都保留在 JSON/CSV/报告里。

### 个人资源分 `resourceFitScore`（0–100）

- `skillFit`：画像技能（0–3）按品类技能权重加权，归一化到 0–100。
- `timeFit = clamp(100 × teamSize × hoursPerWeek × 4.33 × monthsAvailable / 品类人时基准)`；例如 1 人 × 20 h × 9 个月 ≈ 779 人时。
- `budgetFit = clamp(100 × budgetUsd / 品类预算基准)`。
- `resourceFit = 55% × skillFit + 30% × timeFit + 15% × budgetFit + 偏好/回避调整`，再截断到 0–100。
- 报告显示高权重技能（权重 ≥2）自评 ≤1 的短板，以及时间/预算比例。

### 综合与建议

`priorityScore = 35% × 需求分 + 40% × 小体量分 + 25% × 资源分`，按当周综合分排序。

- **优先验证 `priority_validate`**：小体量分 ≥60 且资源分 ≥55。
- **可考虑 `consider`**：小体量分 ≥45 且资源分 ≥45，但未同时达到两条优先线；包括“项目看起来适合小团队，但当前资源需补 1–2 块短板”的候选。
- **热度高但当前资源不匹配 `watch_demand_not_fit`**：小体量分 ≥60，但资源分 <45，先放观察池。
- **暂缓 `low_priority`**：其他；**回避 `avoid`**：位于 `avoidCategories`；**剔除 `exclude`**：DLC。

## 周度记录与文件

一次成功刷新/导入会产出：

```text
steam-wishlist-analysis/
  data/
    profile.json                 当前资源画像
    weeks/2026-W51.json          该 ISO 周完整快照：100 条原始字段、Steam 元数据、分类、分数与筛选结果
    trends.json                  跨周聚合、品类序列、周环比、画像 fingerprint
  reports/
    2026-W51.md                  中文周报（优先验证证据、可考虑、观察池、品类结构）
    2026-W51.csv                 UTF-8 BOM，全部 100 条的排序、分数、标签、信号和链接
    trends.md                    最新周环比与各周品类汇总
```

- 周次按 **Asia/Shanghai** 的 ISO-8601 周。每周只保留一份最新快照；同一周再采集默认拒绝，避免不小心覆盖基线，确认传 `force:true`。
- 每个周快照保存当时采集到的公开数字、分类与筛选。更新资源画像时，所有已记录周会用新画像重算派生筛选并更新报告；原始排行与关注数字不变。
- 品类趋势按启发式主品类聚合：款数、份额、关注者合计/中位数、7 日新增关注合计/中位数、增量/关注、平均排名、小体量候选数、优先/可考虑数。至少两个周快照才产生对比（款数 Δ、份额 Δ、关注者变化、7 日新增变化、平均排名改善、筛选数量变化）。如果中间少了 ISO 周，报告会明确写成“跨周对比（缺少中间周）”，不冒充严格单周环比。
- `trends.json` 保留每个品类的完整周序列；`trends.md` 展示最新对比和每周汇总。

## 数据来源、访问限制与隐私

- 排行来源：`https://steamdb.info/stats/mostwished/` 页面前 100 条。
- 元数据来源：`https://store.steampowered.com/api/appdetails?appids=<id>&cc=us&l=english`，Steam 官方公开商店接口，无需 key；一次一个 AppID，默认 4 并发、节流、重试有限。补全失败不会让整次采集失败，会在质量字段与报告中标记缺失。
- 插件网络访问只到 `steamdb.info` 与 `store.steampowered.com`；不上传资源画像，不接入遥测，不需要登录任何第三方账号。
- **Cloudflare：** SteamDB 可能对普通 HTTP 客户端返回 `403` 和浏览器检查。插件只尝试读取一次，不自动重试、不绕过、不伪造挑战结果，并返回可操作的错误。
- 被拦时的两条合法路径：
  1. 在用户已能正常访问的浏览器里打开该页面，**保存完整 HTML**；把路径告诉助手，调用 `steam_wishlist_import`。也可由已授权的人工采集流程生成紧凑 JSON（`rows` 中每行含 `rank`、`appId`、`title`、`follows`、`gain7d`、`release`、`price` 等字段）。若浏览器条目文本把 `DLC` 标记加在名称末尾，插件可识别并从独立游戏统计中剔除。
  2. 若用户已有合法会话，可在启动 DSH 的进程中设置 `STEAMDB_COOKIE`（包含合法的 SteamDB/Cloudflare cookie 头），refresh 会把它作为普通请求头发送。不要把 cookie 写进聊天、仓库或 `cordis.patch.yml`；它会过期，并受 IP/浏览器环境约束。没有配置时直接 refresh 很可能被拦，这属于数据源限制，不是更新机制的一部分。
- 本插件不抓取或保存 Steam 登录凭据，不读取浏览器 cookie 数据库。浏览器采集材料的来源与采集时间由用户提供或从文件时间推断，并写入快照来源元数据。

## 本地开发与验证

```sh
npm test
npm pack --dry-run
```

测试使用 Node 内置 `node:test`，网络全部通过依赖注入模拟。测试覆盖：SteamDB HTML/紧凑 JSON 解析、商品元数据归一化、DLC 排除、品类规则、小体量/资源/需求打分、画像校验与合并、ISO 周界、首周基线与第二周趋势 Δ、报告/CSV 生成、插件五个工具注册与生命周期。

本仓库的 `data/raw/` 是 2026-W51 的首次实证采集材料：SteamDB 已加载页面在 Microsoft Edge 中读取，Steam 官方商店接口返回 100/100 条。普通 Node HTTP 客户端直连 SteamDB 在该环境收到 Cloudflare `403`，因此插件也提供 `import` 路径；插件代码本身不依赖这些本地 raw 文件，它们也不进入 npm 包。

## License

[MIT](./LICENSE)
