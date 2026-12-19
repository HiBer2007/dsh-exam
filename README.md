# dsh-exam · 模考

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.2-4d86cf)](https://github.com/HiBer2007/dsh-exam)
[![License: OIHS 1.2](https://img.shields.io/badge/license-OIHS_1.2-1f9b79)](LICENSE)

`dsh-exam` 是 DeepSeek Harness（DSH）的独立模考插件。它增加一个名为 **模考**（预设 id：`exam`）的独立 Agent 预设，并让该预设的会话主界面变成模考页面。

**题型、题量、分值、总分和权重都不是写死的。** 每次考试的 `blueprint` 由当次规则决定，AI 自己读取规则和题库，再调用工具把题型分区和题目发布到页面。本次使用中，AI 曾按用户给出的规则生成“50 单选、30 多选、20 判断、每题 1 分、原始满分 100、最终 ×50%”的试卷；但另一场考试完全可以只有 5 道填空、10 道单选，或采用其它题型标签、配比、分值与权重。插件只校验 AI 提交的 `blueprint` 与题目是否自洽，不替用户规定考试结构。

> 本仓库是私有、源码可见的 OIHS 1.2 许可项目，不是开源许可。使用前请阅读 [许可证](#许可证)。题库压缩包不随仓库分发。

## 功能

- **独立预设模式 `exam`（显示名“模考”）**：只有这个预设挂载 `exam_generate`、`exam_query_answers`、`exam_get_status` 三个模型工具，不侵入标准、极简、Cordis 等其它预设。
- **动态考试蓝图**：`exam_generate` 接受任意顺序、任意名称、任意数量的题型分区 `blueprint`。每区声明 `type / label / mode / count / points?`。支持的作答与自动判分模式：
  - `single`：单选题，选择一个选项字母；
  - `multiple`：多选题，选择两个及以上选项字母；全对得分，少选、多选、错选均不得分；
  - `boolean`：判断题，`Y` / `N` 表示正确 / 错误；
  - `text`：填空题 / 短文本精确匹配题，忽略首尾空白、大小写与重复空格后比较。
- **AI 自主读题、组卷**：插件不内置、不代替 AI 读取题库。预设提示词要求 AI 用文件与终端工具读取真实 `.xlsx`、过滤空行和屏蔽题、核对题库的有效题型与题量，再对照本次规则决定是否足够，并一次性将真实题目与 `blueprint` 交给 `exam_generate`。若规则要求开放论述等主观题，插件不提供自动评分，AI 应按提示词如实说明。
- **会话界面即模考页面**：会话主视图变成模考页，含开始页、动态答题卡、逐题作答、上一题 / 下一题、未答提醒、自动保存、交卷确认、成绩单与逐题回顾。答题卡分区、题号范围、题型提示、分数表全部跟随当轮 `blueprint`，不是固定三栏。
- **上传题库向导**：开始页新增“上传题库”与“直接写提示词”两种方式。“上传题库”可一次选择或拖入多个题库文件（单个默认上限 100 MiB，每个会话最多保留 50 个）；上传列表显示文件名与大小，支持逐个移除并同步删除 Host 文件。已上传列表在刷新或重新进入开始页后仍会从 Host 恢复。支持 `.xlsx / .xls / .xlsm / .csv / .tsv / .ods / .doc / .docx / .pdf / .txt / .md / .json / .ppt / .pptx / .rar / .zip / .7z` 等常见题库与压缩包格式，插件只保存原文件，不解析或改写它。
- **提醒说明、总提示与最终提示词预览**：上传模式可填写“提醒说明”，编辑可复用的“总提示”；下方实时生成并展示最终发给 AI 的完整提示词（总提示 + 已上传文件的 Host 路径清单 + 自动出题要求 + 提醒说明），可一键复制。修改后的总提示可保存为浏览器默认值，随后续上传出题复用。保留“直接写提示词”模式，直接发送自定义文本，不附加文件清单。
- **可自定义的返回按钮**：模考页右上角按钮默认叫 **返回会话**，点击回到内置 AI 会话；旁边的小按钮（或右键主按钮）打开自定义面板，可修改“返回会话”和会话标题栏“返回模考”的按钮文案，也可编辑总提示并恢复默认值。设置保存在当前浏览器 `localStorage`，立即同时作用于模考页与会话标题栏。
- **交卷后注入并唤醒**：交卷时先用 `agent.inject()` 写入 `[dsh-exam · 交卷结束通知]`（轮次、题型结构、作答统计、原始分、折后分、意图），再用 `agent.steer()` 唤醒并下达下一步指令。Agent 空闲时 `steer` 开启新轮次（`wakeMode: "start"`）；正在运行时在下一步继续当前轮次（`wakeMode: "steer"`）。通知先持久化再投递；离线时排队，Agent 恢复或 Host 重新挂载时补发一次，重复交卷不会再次唤醒。
- **两种交卷意图**：`review`（默认，交卷讲评本轮）或 `new_round`（交卷并开启新一轮）。前者让 AI 查询答案并讲评本轮；后者让 AI 核对成绩后按规则调用 `exam_generate` 出新卷。已提交轮次始终保留，不可覆盖或改答。
- **AI 查询用户答案**：`exam_query_answers` 返回权威答案明细与按题型统计；交卷前只返回已保存进度和 `userAnswer`，不泄露标准答案；交卷后返回 `correctAnswer`、`status`、`earned`、原始分、折后分、各题型统计，可按错题或题号筛选。
- **用户专属写操作**：保存答案与交卷只接受带认证 Cookie 的浏览器请求，模型没有代答、保存、修改或提交的工具。
- **本地持久化**：每次作答、生成、交卷与通知状态都写入 Host 的 `$DSH_HOME/exam-data/session-<hash>.json`（默认 `~/.dsh/exam-data`），重开 DSH 后成绩、历史和通知标记仍在。
- **主题与会话集成**：样式只使用 DSH `--dsw-alias-*` 语义 token 和 `color-mix`，跟随明暗主题；中英文字典齐备，含原创 SVG 图标。

## 安装

要求：DeepSeek Harness `^0.3.0-rc.2`（在 `0.3.0-rc.2` 上实现与验证）。

```powershell
git clone https://github.com/HiBer2007/dsh-exam.git
```

在 DSH 的 **Plugins** 页面选择 **Add plugin**，指向本目录；或用插件管理器：

```json
{ "action": "install_bundle", "target": "C:/path/to/dsh-exam" }
```

安装后会得到：

| Loader 行 | 作用 |
| --- | --- |
| `dsh-exam` | Host 服务 `ctx.exam`、五个认证 HTTP 路由、离线 / 重载补发监听 |
| `preset-exam` | `@deepseek-ai/dsh-agent-preset` 声明的 `exam` 预设与通用规则提示词 |
| `@local/dsh-exam/preset` | 仅挂在 `exam` 预设里的三个模型工具 |
| `./client` | 浏览器 UI、会话页面接管、会话标题栏“返回模考”动作 |

可选配置：在 profile 补丁中覆盖 `dsh-exam` 行的 `config.dataDir` 可改变存档目录，`config.uploadDir` 可改变上传题库根目录（默认 `$DSH_HOME/exam-uploads`），`config.maxUploadBytes` 可调整单文件上限（默认 100 MiB，最大 512 MiB；浏览器会采用 Host 报告的值）。更新 Host 代码后需重新加载或重启 DSH，浏览器端热更新不替代 Host 重载。

## 使用

1. 新建会话，在预设中选择 **模考**。新会话尚未产生 Session 时仍是 DSH 的默认欢迎页；首条消息创建 Session 后，主视图立即变为该会话专属的模考页面。若先在开始页操作，填好的提示词会作为该会话的第一条用户消息发给 AI。
2. 在开始页选择出题方式：
   - **上传题库**（默认）：点击“选择题库文件”或把多个文件拖入上传框；等待列表显示“已就绪”。在“提醒说明”里可填写章节范围、难度、配比或希望 AI 特别注意的要求；在“总提示”里可改写通用出题指令并点“保存为默认总提示”。最终提示词预览实时更新，可点“复制预览”。
   - **直接写提示词**：在文本区直接写完整规则与题库路径（例如“50 单选、30 多选、20 判断，每题 1 分，原始满分 100，最终 ×50%”），只发送该字段的内容。
3. 点 **让 AI 出题**。Host 通过 `/dsh-exam/ask` 把最终提示词作为普通用户消息发给 AI；上传模式的文件已经保存在本机 Host，预览中的路径可直接供 AI 使用文件或终端工具读取。AI 读取题库后调用 `exam_generate`，成功后页面自动出现当前轮试卷。生成期间可点右上角 **返回会话** 查看进度。
4. 在模考页答题：左侧逐题作答（选择题点选、填空题输入文本），右侧动态答题卡按 `blueprint` 分组显示已答 / 未答并可跳题；每次选择或输入都会自动保存。
5. 点击 **交卷**。确认框会提醒未答题数量，并提供两种方式：
   - **交卷并讲评本轮**：立即评分并锁定，唤醒 AI 查询答案、给出成绩解读与错题建议；
   - **交卷并开启新一轮**：立即评分并锁定，唤醒 AI 核对成绩后按规则生成新卷。
6. 交卷后页面显示最终成绩、原始分、正确率、答对 / 答错 / 未答数量、按 `blueprint` 动态生成的分题型统计与逐题回顾。点 **查看 AI 讲评** / 右上角 **返回会话** 看 AI 的回复；之后点会话标题栏的 **返回模考** 回到试卷。也可在结果页点 **开始新一轮**，或直接在 AI 对话中提出新一轮、按章节出卷、改变题型配比或逐题讲解。
7. 按钮文案与总提示：在模考页点右上角“返回会话”旁的小按钮，或右键“返回会话”，打开“自定义按钮与总提示”。可填写“右上角返回会话按钮文案”和“会话页返回模考按钮文案”，编辑总提示，点“保存自定义”；留空使用默认值，“恢复默认”清空自定义。设置保存在当前浏览器，不会写入试题存档或发送给模型。

### 题库读取说明

AI 会按你提供的路径读取文件；插件支持不限于某一套题库：

- 单科 `.xlsx` 题库，如“单项选择 / 多项选择 / 判断题”多个工作簿或工作表；
- 按表头识别 `题号、题干、A/B/C/D、答案、难度、是否屏蔽、节点名`（不同题库可自行适配）；
- 答案可为单选字母、多选字母串（如 `ACD`）、`Y/N`（判断题）、文本（填空）；
- 读取时过滤题号为空的行，不要依赖格式化后的 `max_row`，排除 `是否屏蔽 = 是`；`.rar` 先解压到工作目录再读 `.xlsx`；
- 规则要求的主观开放题无法自动判分；精确文本模式只适合答案确定的填空题或简短名词。

上传向导会把所选文件按原始字节保存到本机 `$DSH_HOME/exam-uploads/<session-hash>/`，不会上传到互联网或修改原始文件；AI 是否读取、解压或复制其中的内容取决于会话中的模型与工具。直接写提示词模式不会自动保存任何文件；AI 读取或解压时请不要改动原始题库。

## 模型工具

这些工具只在 `exam` 预设中注册，由 `@local/dsh-exam/preset` 提供，调用同一个 `ctx.exam` 服务。

### `exam_generate`

校验并发布一份符合当前 `blueprint` 的试卷。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `questions` | 是 | 1–500 道题，按显示顺序排列 |
| `blueprint` | 规则有明确题型/配比时必填 | 1–30 个分区：`type`（题目共用的题型键）、`label`（页面显示名称）、`mode`（`single / multiple / boolean / text`）、`count`（题量）、可选 `points`（该题型默认原始分） |
| `title` | 否 | 页面显示标题，≤120 字符，默认“模拟考试” |
| `weightPercent` | 否 | 最终成绩折算百分比，默认 `50`（即 ×50%，原始分 100 → 折后 50）；选填 1–100 的数字，不要传 `0.5` |

题目对象：

```json
{
  "type": "blueprint 中的题型键",
  "stem": "题干",
  "options": ["A 文本", "B 文本", "C 文本", "D 文本"],
  "answer": "单选单字母 / 多选多个字母 / 判断 Y、N / 文本答案",
  "mode": "可省略；省略时由题型键推断，或继承 blueprint",
  "points": 1,
  "sourceId": "题库原题号，可选"
}
```

- `single` 与 `multiple` 必填 `options`（2–8 个，推荐 4 个）与字母答案；多选至少两个字母。
- `boolean` 不填 `options`，答案只能是 `Y` 或 `N`（也接受 true/false、对/错，由工具规范化）。
- `text` 不填 `options`，答案是长度 1–4000 的非空字符串。
- `points` 可选：题目自己的 `points` 优先，其次蓝图分区的 `points`，否则默认 1；每区/每题可为不同原始分。`rawMax = Σ 题目 points`，`weightedMax = rawMax × weightPercent / 100`，均保留至多两位小数。
- 若省略 `blueprint`，工具会按题目首次出现顺序从 `questions` 自动推导题型与数量，便于简单场景；**当用户给出明确规则时，提示词要求 AI 始终传入 `blueprint` 以强制校验该规则**。
- `blueprint` 各 `count` 之和必须等于 `questions` 长度，逐类实际数量必须吻合；空题干、缺选项、字母/判断/文本答案非法、未知 `mode`、`mode` 与题型默认推断冲突、未在 `blueprint` 声明的题型、重复分区、保留字 `__proto__` 等都会返回带题号或分区号的明确错误，不写盘。
- 当前存在未交卷轮次时拒绝覆盖；当前轮次已交卷时允许创建下一轮，历史保留。`exam_generate` 不读文件，也不携带任何预置题目。

### `exam_query_answers`

查询当前或指定轮次的用户答案。**不需要也不允许模型传入 sessionId**，调用会话由工具执行上下文确定。

| 参数 | 说明 |
| --- | --- |
| `roundId` | 可选，如 `r1`；省略为当前轮 |
| `questionNumbers` | 可选，1–当轮总题数的题号数组，用于分批讲评 |
| `onlyIncorrect` | 可选；交卷后仅返回答错题，未答不计入答错 |
| `includePrompt` | 可选，默认 `true`；是否返回题干 |

未交卷时只返回 `blueprint`、`answered / unanswered` 进度与每题 `userAnswer`，状态为 `ungraded`，不含答案键与分数。交卷后返回每题 `status: correct | incorrect | blank`、`mode`、`earned`、`correctAnswer`，以及 `score.rawScore / rawMax / weightedScore / weightedMax / weightPercent / accuracyPercent / correctCount / incorrectCount / blankCount / byType`。`byType` 的键是当轮 `blueprint` 的题型键，数值随规则和分值变化。

### `exam_get_status`

无参数。返回本会话当前轮次、总轮数、各轮 `blueprint`、状态、作答数、通知标记及已交卷轮次的分数，并给出下一步建议（等待作答 / 讲评已交卷轮 / 按用户最新规则出新卷）。

> 没有 `exam_submit`、`exam_save_answer` 之类的模型工具：保存与交卷是用户专属动作，模型无法自行答题或提交。

## 交卷唤醒机制

1. 浏览器向 `POST /dsh-exam/submit` 发送最终答案、轮次 id 和意图（`review` 或 `new_round`）。
2. Host 校验并评分，把 `status: submitted`、`submittedAt`、`intent`、`result`、`notified: false` 原子写入存档。
3. Host 通过 `agent.inject()` 投递结束通知；再用 `agent.steer()` 投递唤醒指令：
   - **Agent 空闲**：`steer` 启动新轮次；
   - **Agent 正在运行**：`steer` 在下一个 step 边界继续当前轮次，不另起无关轮次。
4. 两项均成功派发后，将 `notified: true`、`notifiedAt`、`wakeMode` 写回存档。
5. 若交卷时 Agent 不在线：存档保持 `notified: false`。Host 在 `agent/created`（恢复/新建）时补发一次；插件重新挂载时也会扫描已在线的 Agent 补发待通知的提交。重复交卷为幂等操作，不会再次注入或唤醒。

注入与唤醒消息的 `source` 为 `{ kind: "dsh-exam", event: "round-submitted" | "wake-after-submit", ... }`，参与会话派生历史并写入会话日志。`review` 唤醒消息要求 AI 继续本轮讲评；`new_round` 唤醒消息要求 AI 核对成绩后按规则调用 `exam_generate`。

实测中：AI 先读取 `.xlsx` 题库并发布第 1 轮；页面作答 3 题并提交后，Host 注入结束通知并唤醒 AI，AI 调用 `exam_query_answers` 返回了正确率、原始分 `1/100`、折后分 `0.5/50`、逐题正确答案与讲解，并自动生成结构相同的第 2 轮（`ready`，历史第 1 轮保留）。

## 数据、权限与评分

### 存档

- 位置：`$DSH_HOME/exam-data/session-<sha256(sessionId) 前 40 位>.json`；可用 `config.dataDir` 覆盖根目录。
- 内容：轮次、`blueprint`、试卷（含正确答案）、已保存答案、交卷时间、评分结果、通知状态。
- 每个会话可有多个历史轮次，但最多一个 `ready` 当前轮。新轮发布会把 `activeRoundId` 指向新轮。
- 写入采用临时文件 + 重命名；读到损坏或版本不匹配的存档会拒绝覆盖，不静默清空。
- 兼容更早版本留下的、没有 `blueprint` 字段的 `ready` / 已提交轮次：Host 与页面会按题目原有题型推导显示结构，仍可作答与提交。
- 存档是 Host 本地文件，不加密，也不同步到其他设备；删除会丢失该会话的历史，请先备份。

### 上传题库存储

- 位置：`$DSH_HOME/exam-uploads/<sha256(sessionId) 前 40 位>/`，可用 `config.uploadDir` 覆盖根目录。
- 每个文件以原始字节保存；文件名仅保留基名、替换 Windows 非法字符并规避保留设备名，重名文件自动追加 `-2`、`-3` 后缀，不覆盖已有文件。
- 单文件默认不超过 100 MiB（`config.maxUploadBytes` 可调，最高 512 MiB），每会话最多保留 50 个；超限返回 `413 EXAM_UPLOAD_TOO_LARGE` 或 `409 EXAM_UPLOAD_LIMIT`，空文件返回 `400 EXAM_UPLOAD_EMPTY`。
- 上传列表来自实际目录；移除会从该会话专属目录删除文件。会话删除或历史清理不会自动删除上传目录，需用户在开始页逐个移除或手动清理 `exam-uploads`；文件可能包含私人题库，请勿把该目录提交到版本库。
- 上传目录与考试存档分离，不写入成绩存档。开始页只是把文件绝对路径拼入最终提示词；是否读取、如何读取由 AI 通过正常文件/终端工具完成。

### 界面接口（仅浏览器 Cookie）

| 路由 | 方法 | 作用 |
| --- | --- | --- |
| `/dsh-exam/state?sessionId=…` | GET | 读取当前轮公开视图（含 `blueprint`、题型 `mode/label`）；作答中不返回答案键/评分结果 |
| `/dsh-exam/answers` | POST | 保存页面当前答案映射（单选/判断字母、多选排序字母串、填空文本）；已交卷返回 `409 EXAM_ALREADY_SUBMITTED` |
| `/dsh-exam/submit` | POST | 最终评分、锁定、注入、唤醒；重复调用幂等 |
| `/dsh-exam/ask` | POST | 用户从页面发出的普通提示：首次出题或请求开启新一轮 |
| `/dsh-exam/uploads?sessionId=…` | GET / POST / DELETE | 列出本会话上传文件；POST 以原始二进制上传（`name` 查询参数为文件名）；DELETE 按 `storedName` 移除。列表响应含 `maxBytes` |

所有路由都用 `connection.requestRejection` 校验浏览器会话，响应带 `cache-control: no-store`。模型工具没有 HTTP Cookie，无法调用这些路由；`/dsh-exam/ask` 也不暴露给模型。

### 计分

- `single`：选对字母得本题分值；
- `boolean`：选对 `Y` / `N` 得本题分值；
- `multiple`：所选字母集合与正确集合完全一致才得本题分值，否则 0；
- `text`：规范化文本（Unicode NFKC、去除首尾空白、合并连续空白、忽略大小写）完全相等才得分；
- 未答：0；
- `原始分 = Σ 答对题分值`；`最终成绩 = 原始分 × weightPercent / 100`。默认每题 1 分、权重 50%；但题型数量、总分和权重都由当次蓝图决定，并不假定必须 100 题或 50 分满分。

## 架构与文件

| 文件 | 说明 |
| --- | --- |
| `core.js` | 动态蓝图校验、按模式判分、公开视图、持久服务、认证路由、多选题库上传存储、结束通知与唤醒 |
| `index.js` | Host 入口：提供 `ctx.exam`、注册路由与 `agent/created` / 启动补发监听 |
| `preset.js` | 仅预设内可见的三个工具定义；`exam_generate` 接受动态 `blueprint` |
| `client.js` | 浏览器端：字典、主题 token 样式、上传向导与实时总提示/预览、本地自定义设置、状态轮询、动态模考/答题卡/成绩/回顾 UI、预设路由与会话标题栏动作 |
| `cordis.patch.yml` | 插入 Host 行与独立 `exam` 预设及“不固定题型”的通用规则提示词 |
| `locale/{zh,en}.json` | 插件管理器的标题、描述与详情入口 |
| `icon.svg` | 原创试卷与对勾图标 |
| `test/core.test.mjs` | 规则校验、50/30/20 回归与任意蓝图场景、混合模式判分、持久化、幂等交卷、空闲/运行中/离线唤醒、答案查询、认证路由、上传文件名与存储隔离及大小/数量限制 |
| `test/host.test.mjs` | Host 挂载、重载补发、三个工具的参数与真实执行路径 |

浏览器端每约 900 ms 读取一次 Host 状态；本地交卷提交会使更早发出的轮询响应失效，避免旧状态把页面回滚成“作答中”。作答保存在 Host，页面刷新后从存档恢复；正在编辑的本地答案不被轮询覆盖。AI 发布新一轮时 `activeRoundId` 变化，页面重置题号、作答与草稿。上传向导在挂载时读取已保存文件列表；总提示、按钮文案等界面偏好只保存在当前浏览器 `localStorage`（键 `dsh-exam:ui-prefs`），不会同步到其他设备；最终提示词由客户端按“总提示 → 文件清单与读取说明 → 本次出题要求 → 提醒说明”顺序拼接。

## 开发与测试

```powershell
node --test test/core.test.mjs test/host.test.mjs
```

测试只依赖 Node.js 内置模块，不需要安装 npm 依赖。30 个测试覆盖：

- 50 单选 / 30 多选 / 20 判断 的回归蓝图：全对得分、多选部分选择 0 分、未答、79 分原始 → 39.5 分折后、重复交卷幂等、运行中 `steer`、离线补发、启动补发；
- 任意蓝图：2 个自定义单选 + 2 个文本填空 + 1 个正误判断 + 1 个多选，共 6 题、题型键自定义、分区分值不同；文本忽略大小写/空白；原始分 8/15、权重 40% → 3.2/6；`onlyIncorrect` 只返回答错题；
- 蓝图缺失模式、冲突、重复、超上限、未知题型、错误答案格式等拒绝路径；
- 未带 `blueprint` 的旧轮次兼容；
- 上传安全文件名（路径穿越、Windows 保留名、Unicode）、同会话重名不覆盖、跨会话隔离、移除、原始二进制读取、大小与空文件拒绝、认证及方法检查。

在真实 DSH `0.3.0-rc.2` 桌面版中另做了一轮核心流程实机验证：安装并激活插件、默认预设在预设选择器出现“模考”、实际 AI 读题库并发布第 1、2 轮，模考页完成单选/多选/判断点击、自动保存、提交、结果回顾、AI 被唤醒并调用查询工具讲评，以及从结果页请求新一轮。界面截图与运行时证据保存在交付说明中，不随源码仓库提交。开始页的上传向导、提示词实时拼接、自定义弹窗、重置、刷新持久化与失败恢复另用 jsdom + React 对真实 `client.js` 做了无头交互冒烟验证；上传存储与路由用 Node 内置测试验证，不随仓库引入这些前端测试依赖。

## 已知边界

- 一场会话同时只能有一份未交卷试卷；新一轮只能在上一轮提交后发布。
- 自动判分只支持 `single / multiple / boolean / text` 四类客观模式；开放论述、作文、需要人工或主观评分标准的题型不在自动判分范围内，提示词要求 AI 如实告知用户。文本题只做规范化精确匹配，不做同义答案或语义评分。
- 插件不自行解析 `.xlsx`，题库真实性、乱码/答案准确性由 AI 读取与用户核验；工具只保证提交的题目与蓝图、格式和计分一致。
- 无自动倒计时交卷、无多选部分给分、无人工调分。
- 浏览器页面只对 `agentPreset === "exam"` 的会话接管主视图；其它预设完全不受影响。
- 页面依赖同源的 `/dsh-exam/*` 认证路由；若反代剥离 Cookie 或 WebServer 路由，将无法读取/保存，页面会显示错误与重试，不会静默丢答案。
- 本地存档是单机事实源；多进程同时写同一会话存档不属于支持场景。
- DSH 预设修订版在会话创建时固定；升级本插件的预设提示词后，旧会话的 Agent 可能仍保留旧提示词与工具清单，新建会话即可使用新规则。
- 上传仅保存原始文件，**不解析、不校验格式、不自动解压或杀毒**；隐藏扩展名、恶意宏或伪装文档仍可能有害，请只上传可信题库。提示词只写路径，AI 读取和压缩包解压需有可用工具；没有工具时 AI 应如实说明。
- 界面偏好保存在浏览器，换浏览器或清理站点数据会恢复默认按钮文案与默认总提示；已上传文件保存在 Host，与浏览器偏好互不影响。最终提示词超过 Host 的 64,000 字符上限时会被拒绝并显示错误，不会静默截断；可精简总提示、提醒说明或上传文件数后重试。

## 许可证

本项目采用 **OH IT'S HiBer'S SHIT 私有许可证（OIHS）版本 1.2**。OIHS 是私有、源码可用的许可证，**不是开源许可证**，不向公众授予使用许可。

除 OIHS 1.2 明确允许的情形外，任何使用均须取得单独的书面 OIHS-UAL；商业使用须取得明确允许商业使用的 UAL。官方发布的二进制发行文件可无需 UAL 用于非商业用途。贡献受 OIHS-CLA 管辖（参见 <https://github.com/HiBer2007/OIHS>）。英文正式文本优先于中文译本。

- 英文正式文本：[LICENSE](LICENSE)
- 中文译本：[LICENSE.CN](LICENSE.CN)
- 版权与许可标识：[NOTICE](NOTICE)

SPDX-License-Identifier: `LicenseRef-OIHS-1.2`

依据 OIHS 1.2（含 AI 生成内容条款），任何包含 AI 生成的修改在提交、合并、发布或使用前，必须由提交者本人审阅并确认合格；维护者/提交者承担相应审阅责任。本 README 不构成法律意见。

## English summary

`dsh-exam` adds an independent **Mock exam** Agent preset (`exam`) with three scoped tools and a full-page exam UI for that preset's Sessions. **Question types and composition are not fixed:** AI reads each exam's own rules and question bank, then calls `exam_generate` with a dynamic `blueprint` (type key, display label, mode, count, optional points per section). Supported response modes are single-choice, multiple-choice, true/false, and normalized exact-match text. The page builds its answer sheet, type labels, hints, score table, and review from that blueprint. Defaults are 1 raw point per question and a 50% weight (raw × 0.5), but sections, totals, points, and weight are supplied per exam.

The start page offers two composing modes: **Upload banks** (the new default) accepts multiple question-bank files by picker or drag-and-drop, stores raw bytes in an authenticated per-Session directory under `$DSH_HOME/exam-uploads/<hash>/` (100 MiB per file and 50 files by default, with list/remove and persistent restoration), and combines an editable reusable master prompt, the uploaded-file paths and reading instructions, automatic exam-authoring rules, and optional reminder notes into a live final-prompt preview with copy support. **Write a prompt** sends exactly one custom prompt. The upper-right action defaults to **Back to chat**; its label, the in-chat **Back to exam** label, and the master prompt can be customized in a settings dialog (slider button or right-click) stored in browser `localStorage`.

Browser autosaves and submissions go through authenticated Host routes. Submitting locks and grades the round, injects an end-of-exam context with `agent.inject`, then wakes or continues AI with `agent.steer`. AI reads the authoritative answer sheet with `exam_query_answers`, checks rounds with `exam_get_status`, and either reviews the round or calls `exam_generate` for a fresh paper while history is retained. Saving, uploading, removing, and submitting are user-only and are not exposed as tools. Exam data lives under `$DSH_HOME/exam-data`; uploaded files live separately under `$DSH_HOME/exam-uploads`. The built-in Node test suite has 30 tests covering core/host behavior and uploads. Licensed privately under OIHS 1.2; see [LICENSE](LICENSE) and [LICENSE.CN](LICENSE.CN).
