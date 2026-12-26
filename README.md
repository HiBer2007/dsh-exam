# dsh-exam · 模考

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.2-4d86cf)](https://github.com/HiBer2007/dsh-exam)
[![License: OIHS 1.3](https://img.shields.io/badge/license-OIHS_1.3-blue)](LICENSE)

`dsh-exam` 是 DeepSeek Harness（DSH）的独立模考插件。它增加一个名为 **模考**（预设 id：`exam`）的独立 Agent 预设，并让该预设的会话主界面变成模考页面。

**题型、题量、分值、总分和权重都不是写死的。** 每次考试的 `blueprint` 由当次规则决定，AI 自己读取规则和题库，再调用工具把题型分区和题目发布到页面。本次使用中，AI 曾按用户给出的规则生成“50 单选、30 多选、20 判断、每题 1 分、原始满分 100、最终 ×50%”的试卷；但另一场考试完全可以只有 5 道填空、10 道单选，或采用其它题型标签、配比、分值与权重。插件只校验 AI 提交的 `blueprint` 与题目是否自洽，不替用户规定考试结构。

> 本仓库采用 **OIHS 1.3 有限开源许可证**。使用前请阅读[许可证](#许可证)；商业使用、再分发等未授予的权利须取得 OIHS-UAL。题库压缩包不随仓库分发。

## 功能

- **独立预设模式 `exam`（显示名“模考”）**：只有这个预设挂载 `exam_generate`、`exam_query_answers`、`exam_get_status`、`exam_grade_answers`、`exam_add_explanations` 五个模型工具，不侵入标准、极简、Cordis 等其它预设。
- **动态考试蓝图**：`exam_generate` 接受任意顺序、任意名称、任意数量的题型分区 `blueprint`。每区声明 `type / label / mode / count / points? / grading?`。作答模式：
  - `single`：单选题，选择一个选项字母；
  - `multiple`：多选题，选择两个及以上选项字母；全对得分，少选、多选、错选均不得分；
  - `boolean`：判断题，`Y` / `N` 表示正确 / 错误；
  - `text`：填空题 / 文本题，不提供 `options`。默认 `grading: "auto"` 是固定答案的精确匹配题；设 `grading: "ai"` 后成为可由 AI 批改的填空题 / 简答 / 材料分析 / 长文本题，**无需固定答案**。
- **升级版填空题与 AI 批改**：`grading: "ai"` 的 `text` 题可省略 `answer`，没有唯一措辞限制；可提供 `referenceAnswer`（参考答案 / 关键词 / 提纲）与 `rubric`（评分标准、要点、扣分点），两者都可选。作答保留换行与段落，最多 **100,000 字符**，可写大段文字；交卷后状态为 `pending` 或（未答时）`blank`，AI 调用 `exam_grade_answers` 按要点逐题给 `earned`（0 到 `points`，支持部分分）与 `feedback`。Host 校验分值并重新计算原始分、折后分与题型统计；可重复提交以修订 AI 自己负责的题。固定答案题（`grading: "auto"`）不进入 AI 批改，也不能被改分。
- **文字 + 图片作答**：`grading: "ai"` 的 `text` 题默认 `allowImages: true`，页面提供多图片上传、缩略图预览、查看原图与移除；可只交图片、只交文字或两者结合。图片按会话 / 轮次 / 题目隔离存储，单张默认 10 MiB、每题最多 8 张，支持 PNG、JPEG、WEBP、GIF、BMP、TIFF、HEIC/HEIF、AVIF（按文件魔数识别，不信任扩展名）。交卷后锁定图片，`exam_query_answers` 返回图片的本地路径供 AI 使用图像/文件工具查看。可对单题设置 `allowImages: false` 禁用图片。
- **AI 自主读题、组卷**：插件不内置、不代替 AI 读取题库。预设提示词要求 AI 用文件与终端工具读取真实 `.xlsx`、过滤空行和屏蔽题、核对题库的有效题型与题量，再对照本次规则决定是否足够，并一次性将真实题目与 `blueprint` 交给 `exam_generate`。对于需要按意思给分的开放题，AI 可按规则设为 `mode: "text", grading: "ai"` 并提供参考要点/评分标准；不再声称主观题无法处理。
- **会话界面即模考页面**：会话主视图变成模考页，含开始页、动态答题卡、逐题作答、上一题 / 下一题、未答提醒、自动保存、交卷确认、成绩单与逐题回顾。填空题使用可拉伸的多行文本区（AI 批改题默认更高）；AI 批改题显示“AI 批改”标记、图片作答区；交卷后待批改成绩显示“当前暂计 / 待 AI 批改”，AI 回填后自动更新为最终成绩、部分得分、逐题反馈、参考答案与可展开的评分标准。答题卡分区、题号范围、题型提示、分数表全部跟随当轮 `blueprint`，不是固定三栏。
- **上传题库向导**：开始页新增“上传题库”与“直接写提示词”两种方式。“上传题库”可一次选择或拖入多个题库文件（单个默认上限 100 MiB，每个会话最多保留 50 个）；上传列表显示文件名与大小，支持逐个移除并同步删除 Host 文件。已上传列表在刷新或重新进入开始页后仍会从 Host 恢复。支持 `.xlsx / .xls / .xlsm / .csv / .tsv / .ods / .doc / .docx / .pdf / .txt / .md / .json / .ppt / .pptx / .rar / .zip / .7z` 等常见题库与压缩包格式，插件只保存原文件，不解析或改写它。
- **提醒说明、总提示与最终提示词预览**：上传模式可填写“提醒说明”，编辑可复用的“总提示”；下方实时生成并展示最终发给 AI 的完整提示词（总提示 + 已上传文件的 Host 路径清单 + 自动出题要求 + 提醒说明），可一键复制。修改后的总提示可保存为浏览器默认值，随后续上传出题复用。保留“直接写提示词”模式，直接发送自定义文本，不附加文件清单。
- **可自定义的返回按钮**：模考页右上角按钮默认叫 **返回会话**，点击回到内置 AI 会话；旁边的小按钮（或右键主按钮）打开自定义面板，可修改“返回会话”和会话标题栏“返回模考”的按钮文案，也可编辑总提示并恢复默认值。设置保存在当前浏览器 `localStorage`，立即同时作用于模考页与会话标题栏。
- **交卷后注入、唤醒并批改**：交卷时先用 `agent.inject()` 写入 `[dsh-exam · 交卷结束通知]`（轮次、题型结构、作答统计、客观题暂计分、待批改数量、意图），再用 `agent.steer()` 唤醒并下达下一步指令。通知会列出 `pending` 的 AI 批改题，要求 AI 先调用 `exam_query_answers` 读取文字、参考要点、评分标准和图片路径，再用 `exam_grade_answers` 批改；评分后为所有错题 / 部分得分题调用 `exam_add_explanations` 写入逐题解析。Agent 空闲时 `steer` 开启新轮次（`wakeMode: "start"`）；正在运行时在下一步继续当前轮次（`wakeMode: "steer"`）。通知先持久化再投递；离线时排队，Agent 恢复或 Host 重新挂载时补发一次，重复交卷不会再次唤醒。
- **两种交卷意图**：`review`（默认，交卷讲评本轮）或 `new_round`（交卷并开启新一轮）。两种意图都先完成待定 AI 批改；之后前者结合最终分数与反馈讲评，后者按规则调用 `exam_generate` 出新卷。仍有 `pendingCount > 0` 时 `exam_generate` 拒绝出新卷，避免上一轮分数永久停留在暂计状态。已提交轮次始终保留，不可覆盖、改答或重新提交；AI 只能更新自己负责题目的分数与反馈，不能改动用户答案。
- **AI 查询用户答案**：`exam_query_answers` 返回权威答案明细与按题型统计；交卷前只返回已保存进度、`userAnswer` 与图片数量，不泄露标准答案、参考答案、评分标准或解析；交卷后返回自动题的 `correctAnswer`，AI 题的 `referenceAnswer`、`rubric`、`images`（含本地路径）、`status`（`pending / correct / partial / incorrect / blank`）、`earned`、`feedback`，以及原始分、折后分、各题型统计、`pendingCount / gradingStatus`、每题 `explanationPending` 与已保存的 `explanation`。`onlyIncorrect` 只返回已评分的 `incorrect` 或 `partial`，不包含 `pending`、`blank` 与答对题。
- **逐题 AI 针对性解析**：每道题的回顾区在原有“你的答案 / 正确答案 / 得分”下方新增一个独立解析位。交卷后 Host 自动为所有已评定的错题（`incorrect`、`partial`）建立解析请求；AI 批改题在 `exam_grade_answers` 揭示为错误 / 部分得分时也会自动加入请求。AI 查询题干、作答、答案 / 参考要点和评分标准后，通过 `exam_add_explanations` 为每题写入一条针对性解析（为什么错、正确思路、易混点、如何避免再错，保留段落）。AI 尚未写入时该位置显示旋转加载动画；调用工具保存后，页面轮询自动以解析正文替换，无需刷新。答对题、未答题或不存在的题默认不生成解析，也不会自动出现加载；每道尚无解析的此类题在回顾区提供 **让 AI 生成解析** 按钮，点击后通过仅浏览器可调用的 `POST /dsh-exam/explain` 持久化请求并 `steer` 当前 / 空闲 AI（离线时排队，恢复后恰补发一次），该题解析位立即切换为旋转加载，AI 写入后同样自动填充。请求失败时加载会结束并显示错误与可重试按钮。所有解析持久化在轮次中，每题至多一条，AI 可修订替换。
- **用户专属写操作**：保存答案、上传/移除答案图片、点击请求解析与交卷只接受带认证 Cookie 的浏览器请求，模型没有代答、保存、改答案或提交的工具。`exam_grade_answers` 是交卷后给 AI 批改题评分 / 反馈的模型工具，不能用于客观题；`exam_add_explanations` 只能为已交卷的错题 / 部分得分题或用户已请求的题写解析，不能改分、改答案或主动为未请求的答对题写入。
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
| `dsh-exam` | Host 服务 `ctx.exam`、七个认证 HTTP 路由、离线 / 重载补发监听 |
| `preset-exam` | `@deepseek-ai/dsh-agent-preset` 声明的 `exam` 预设与通用规则提示词 |
| `@local/dsh-exam/preset` | 仅挂在 `exam` 预设里的五个模型工具（含 AI 评分与逐题解析工具） |
| `./client` | 浏览器 UI、会话页面接管、会话标题栏“返回模考”动作 |

可选配置：在 profile 补丁中覆盖 `dsh-exam` 行的 `config.dataDir` 可改变存档目录，`config.uploadDir` 可改变上传题库根目录（默认 `$DSH_HOME/exam-uploads`），`config.maxUploadBytes` 可调整题库单文件上限（默认 100 MiB，最大 512 MiB；浏览器会采用 Host 报告的值）。`config.answerImagesDir` 可改变答案图片根目录（默认 `$DSH_HOME/exam-answer-images`），`config.maxAnswerImageBytes` 可调整单张答案图片上限（默认 10 MiB，最高 50 MiB）。更新 Host 代码后需重新加载或重启 DSH，浏览器端热更新不替代 Host 重载。

## 使用

1. 新建会话，在预设中选择 **模考**。新会话尚未产生 Session 时仍是 DSH 的默认欢迎页；首条消息创建 Session 后，主视图立即变为该会话专属的模考页面。若先在开始页操作，填好的提示词会作为该会话的第一条用户消息发给 AI。
2. 在开始页选择出题方式：
   - **上传题库**（默认）：点击“选择题库文件”或把多个文件拖入上传框；等待列表显示“已就绪”。在“提醒说明”里可填写章节范围、难度、配比或希望 AI 特别注意的要求；在“总提示”里可改写通用出题指令并点“保存为默认总提示”。最终提示词预览实时更新，可点“复制预览”。
   - **直接写提示词**：在文本区直接写完整规则与题库路径（例如“50 单选、30 多选、20 判断，每题 1 分，原始满分 100，最终 ×50%”），只发送该字段的内容。
3. 点 **让 AI 出题**。Host 通过 `/dsh-exam/ask` 把最终提示词作为普通用户消息发给 AI；上传模式的文件已经保存在本机 Host，预览中的路径可直接供 AI 使用文件或终端工具读取。AI 读取题库后调用 `exam_generate`，成功后页面自动出现当前轮试卷。生成期间可点右上角 **返回会话** 查看进度。
4. 在模考页答题：左侧逐题作答（选择题点选、填空题在多行文本区输入，可写大段文字并保留段落）。标有 **AI 批改** 的填空题可在下方“图片作答”中一次选择多张图片：上传后显示缩略图，可点图查看原图或逐张移除；只上传图片不写文字也算已作答。右侧动态答题卡按 `blueprint` 分组显示已答 / 未答并可跳题；每次选择、输入和图片上传/移除都会保存。图片正在上传或移除时交卷按钮会暂时禁用。
5. 点击 **交卷**。确认框会提醒未答题数量，并提供两种方式：
   - **交卷并讲评本轮**：锁定客观题与图片，立即计算可自动评分的部分；唤醒 AI 先批改所有已作答的 AI 题，再结合最终分数与反馈讲评；
   - **交卷并开启新一轮**：同样先唤醒 AI 完成 AI 题批改，再按规则生成并发布新卷。
6. 含 AI 批改题时，交卷后先显示 **当前暂计 / 待 AI 批改**：成绩只计入已得分项，统计栏显示“待批改”数量，答题卡对应题号为“待批改”，新轮按钮暂不显示。AI 评分写入后页面自动刷新为最终成绩，显示“部分得分”等统计与逐题反馈；点击带 AI 批改标记的题可查看完整作答、图片、参考答案 / 要点、可展开的评分标准与 AI feedback。点 **查看 AI 讲评** / 右上角 **返回会话** 看 AI 的回复；之后点会话标题栏的 **返回模考** 回到试卷。全部批改完成后可点 **开始新一轮**，或直接在 AI 对话中要求复核、改分、按新规则出卷或逐题讲解。
7. 逐题解析：答错或部分得分的题，在回顾区原有答案与得分下方会显示 **AI 正在生成这道题的针对性解析…** 与旋转加载动画；AI 按提示完成针对性解析并调用 `exam_add_explanations` 后，页面自动显示带 ✦ 标记的 **AI 针对性解析**，保留段落，每题仅一条。看到“答对”但想了解思路、或未答题需要讲解时，点该题解析位的 **让 AI 生成解析**；按钮立即切换为旋转加载，Host 把请求写入存档并 `steer` AI，生成完成后自动填写。若 AI 离线，解析位保持加载，待 Agent 恢复补发请求并写入后自动显示；网络请求失败则退出加载、显示错误并允许重试。开始新一轮后旧轮次解析仍保存在历史存档中。
8. 按钮文案与总提示：在模考页点右上角“返回会话”旁的小按钮，或右键“返回会话”，打开“自定义按钮与总提示”。可填写“右上角返回会话按钮文案”和“会话页返回模考按钮文案”，编辑总提示，点“保存自定义”；留空使用默认值，“恢复默认”清空自定义。设置保存在当前浏览器，不会写入试题存档或发送给模型。

### 题库读取说明

AI 会按你提供的路径读取文件；插件支持不限于某一套题库：

- 单科 `.xlsx` 题库，如“单项选择 / 多项选择 / 判断题”多个工作簿或工作表；
- 按表头识别 `题号、题干、A/B/C/D、答案、难度、是否屏蔽、节点名`（不同题库可自行适配）；
- 答案可为单选字母、多选字母串（如 `ACD`）、`Y/N`（判断题）、文本（填空）；
- 读取时过滤题号为空的行，不要依赖格式化后的 `max_row`，排除 `是否屏蔽 = 是`；`.rar` 先解压到工作目录再读 `.xlsx`；
- 题库没有固定文字答案的开放题，可保留题目与参考要点 / 评分标准，让 AI 用 `mode: "text", grading: "ai"` 发布；有固定唯一答案的仍建议用 `grading: "auto"`。必须由 AI 可靠掌握的事实题不要让 AI 凭空补答案，应核对题库来源或补充答案依据。

上传向导会把所选文件按原始字节保存到本机 `$DSH_HOME/exam-uploads/<session-hash>/`，不会上传到互联网或修改原始文件；AI 是否读取、解压或复制其中的内容取决于会话中的模型与工具。直接写提示词模式不会自动保存任何文件；AI 读取或解压时请不要改动原始题库。

## 模型工具

这些工具只在 `exam` 预设中注册，由 `@local/dsh-exam/preset` 提供，调用同一个 `ctx.exam` 服务。

### `exam_generate`

校验并发布一份符合当前 `blueprint` 的试卷。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `questions` | 是 | 1–500 道题，按显示顺序排列 |
| `blueprint` | 规则有明确题型/配比时必填 | 1–30 个分区：`type`（题目共用的题型键）、`label`（页面显示名称）、`mode`（`single / multiple / boolean / text`）、`count`（题量）、可选 `points`（该题型默认原始分）、可选 `grading`（仅 `text`：默认 `auto` 或 `ai`） |
| `title` | 否 | 页面显示标题，≤120 字符，默认“模拟考试” |
| `weightPercent` | 否 | 最终成绩折算百分比，默认 `100`（即 ×100%，不折算，原始分等于最终成绩）；仅当规则明确要求折算时传较小的 1–100 数字（例如 50 表示 ×50%），不要传 `0.5` |

题目对象：

```json
{
  "type": "blueprint 中的题型键",
  "stem": "题干",
  "options": ["A 文本", "B 文本", "C 文本", "D 文本"],
  "answer": "单选单字母 / 多选多个字母 / 判断 Y、N / 固定文本答案 / AI题可选参考要点",
  "grading": "text 题可选 auto 或 ai；单/多/判断不能为 ai",
  "referenceAnswer": "AI 批改题可选：参考答案、关键词或提纲",
  "rubric": "AI 批改题可选：评分标准/要点，≤16000 字符",
  "allowImages": true,
  "mode": "可省略；省略时由题型键推断，或继承 blueprint",
  "points": 1,
  "sourceId": "题库原题号，可选"
}
```

- `single` 与 `multiple` 必填 `options`（2–8 个，推荐 4 个）与字母答案；多选至少两个字母。
- `boolean` 不填 `options`，答案只能是 `Y` 或 `N`（也接受 true/false、对/错，由工具规范化）。
- `text` 不填 `options`。默认 `grading: "auto"`：`answer` 必填，为长度 1–100000 的非空字符串；自动判分按 Unicode NFKC、去首尾空白、合并连续空白、忽略大小写后精确比较，不建议用于需要同义改写的长答案。
- `grading: "ai"` 可写在 `blueprint` 分区或题目上（分区 `ai` 时题目继承，不能反向覆盖为 `auto`）：这是 AI 批改的填空题 / 长文本题，可完全省略 `answer` / `referenceAnswer` 表示无固定答案；也可用 `answer` 或 `referenceAnswer` 提供参考要点（≤100000 字符），用 `rubric` 提供评分标准（≤16000 字符）。`allowImages` 默认 `true`，允许上传多张图片；设为 `false` 时才只收文字。`single / multiple / boolean` 使用 `grading: "ai"` 会被拒绝。
- AI 批改题的固定答案不是判分的唯一依据：AI 按题干、参考要点、rubric、用户文本与图片综合评分，可给 0 到 `points` 的部分分。自动题仍全对得分、否则 0；两道题的 `text` 分组可以一个有 `grading` 一个没有，也可用两个不同 `type` 键区分“固定填空”与“AI 批改材料题”。
- `points` 可选：题目自己的 `points` 优先，其次蓝图分区的 `points`，否则默认 1；每区/每题可为不同原始分。`rawMax = Σ 题目 points`，`weightedMax = rawMax × weightPercent / 100`，均保留至多两位小数。
- 若省略 `blueprint`，工具会按题目首次出现顺序从 `questions` 自动推导题型与数量，便于简单场景；**当用户给出明确规则时，提示词要求 AI 始终传入 `blueprint` 以强制校验该规则**。
- `blueprint` 各 `count` 之和必须等于 `questions` 长度，逐类实际数量必须吻合；空题干、缺选项、字母/判断/文本答案非法、未知 `mode`、`mode` 与题型默认推断冲突、未在 `blueprint` 声明的题型、重复分区、保留字 `__proto__` 等都会返回带题号或分区号的明确错误，不写盘。
- 当前存在未交卷轮次时拒绝覆盖；当前轮次已交卷且 `pendingCount === 0` 时允许创建下一轮，历史保留。若上一轮仍待 AI 批改，返回 `409 EXAM_GRADING_PENDING`，要求先调用 `exam_grade_answers`。`exam_generate` 不读文件，也不携带任何预置题目。

### `exam_query_answers`

查询当前或指定轮次的用户答案。**不需要也不允许模型传入 sessionId**，调用会话由工具执行上下文确定。

| 参数 | 说明 |
| --- | --- |
| `roundId` | 可选，如 `r1`；省略为当前轮 |
| `questionNumbers` | 可选，1–当轮总题数的题号数组，用于分批讲评 |
| `onlyIncorrect` | 可选；交卷后仅返回已评分的 `incorrect` 或 `partial`，不含 `pending`、`blank` 与答对题 |
| `includePrompt` | 可选，默认 `true`；是否返回题干 |

未交卷时只返回 `blueprint`、`answered / unanswered` 进度与每题 `userAnswer`（图片只返回数量），状态为 `ungraded`，不含答案键、参考答案、评分标准、解析或分数。交卷后返回每题 `grading`、`mode`、`status`、`answered`、`userAnswer`、`earned`、`points` 和题型等；自动题含 `correctAnswer`；AI 题含可选 `referenceAnswer` / `rubric`、本轮的 `images`（每张有 `id / name / mime / size / uploadedAt / path`）以及已评分后的 `feedback` / `gradedAt`。`status` 为 `correct / partial / incorrect / pending / blank`，`isCorrect` 对 `partial` 与 `pending` 为 `false` 或 `null`。每题还有 `explanationPending`（是否等待 AI 解析，含用户点击请求的正确 / 未答题或自动请求的错题）和已保存时的 `explanation / explanationSource / explanationUpdatedAt`；`report.notes` 会提醒 AI 对错题与 `explanationPending=true` 的题调用 `exam_add_explanations`。

`score` 含 `rawScore / rawMax / weightedScore / weightedMax / weightPercent / accuracyPercent / correctCount / partialCount / incorrectCount / blankCount / pendingCount / gradedCount / gradingStatus / byType`。`pendingCount > 0` 时 `gradingStatus` 为 `pending`，分数只是已评分题的暂计；`byType` 每个分区含 `total / answered / correct / partial / incorrect / blank / pending / earned / max`。键为当轮 `blueprint` 的题型键，数值随规则和分值变化。

### `exam_get_status`

无参数。返回本会话当前轮次、总轮数、各轮 `blueprint`、状态、作答数、通知标记及已交卷轮次的分数；已交卷行还含 `pendingCount / partialCount / gradingStatus / explanationCount / explanationPendingCount`。`guidance` 会根据情况提示等待作答、先查询并批改 `pending` 题、再为待解析题调用 `exam_add_explanations`、全部批改与解析完成后讲评，或按用户最新规则出新卷。

### `exam_grade_answers`

交卷后由 AI 给自己负责的 `grading: "ai"` 题型评分并写入反馈。不能修改用户答案，不能给自动评分题改分，也不能给未作答（文字空白且无图片）的 blank 题刷分。

| 参数 | 说明 |
| --- | --- |
| `roundId` | 可选；已提交轮次 id，省略为当前轮 |
| `grades` | 必填，1–500 项。每项 `{questionNumber, earned, feedback?}`；`questionNumber` 1–当轮题数，`earned` 为 0 到该题 `points` 的数字，支持小数与部分分；`feedback` 最长 8000 字符，原样保存换行并展示给用户 |

同一题在一次调用中不可重复；可以多次调用批改剩余题或修订自己的 AI 评分。成功后 Host 原子写入 `aiGrades` 并重算 `result`；返回 `gradingStatus`、`pendingCount`、`pendingQuestionNumbers`、本次 `graded` 明细与 `score`。批改后若某 AI 题成为 `incorrect` 或 `partial` 且尚无解析，会自动建立解析请求（已有 AI 解析时保留，供 AI 复核时修订）。未交卷调用返回 `409 EXAM_NOT_SUBMITTED`；非 AI 批改题返回 `400 EXAM_NOT_AI_GRADED`；越界分值、缺少/重复题号、过期题号等带题号报错且不改变存档。`pendingCount` 归零时 `gradingStatus: complete`，若用户要求新一轮，可继续生成；但完整的讲评 / 新轮提示要求先完成所有解析。

### `exam_add_explanations`

交卷后由 AI 为错题和用户主动请求的题写入逐题针对性解析。只在用户交卷后可用；每题只保留一条正文，重复写入是替换 / 修订，不会堆积多份。

| 参数 | 说明 |
| --- | --- |
| `roundId` | 可选；已提交轮次 id，省略为当前轮 |
| `explanations` | 必填，1–500 项。每项 `{questionNumber, explanation}`；`questionNumber` 为当轮有效题号，`explanation` 为非空字符串，最长 16000 字符，保存时规范化换行并去除首尾空白、保留内部段落与空格 |

允许写入的条件：该题当前 `status` 为 `incorrect` 或 `partial`（自动错题与新评出的 AI 错题 / 部分得分题）；或该题存在待处理 / 已手动请求的解析请求；或该题已有手动来源解析时 AI 修订。用户点击按钮请求正确题或未答题后，`explanationPending=true`，AI 必须正常生成解析，不能以“答对了”为由拒绝。对既非错题也未被用户请求的题主动写入会被拒绝并返回 `400 EXAM_EXPLANATION_NOT_REQUESTED`。未交卷返回 `409 EXAM_NOT_SUBMITTED`；待批改的 AI 题（`pending`）在没有用户手动请求时不能提前写解析。空数组、空正文、超长、重复题号、非法题号或非字符串正文都会在写盘前拒绝，整批原子生效。

成功后返回 `saved: [{questionNumber, source: "wrong" | "manual", characters, updatedAt}]`、`savedCount`、`remainingRequestNumbers` 与 `message`。`source:"wrong"` 是自动错题解析；若 AI 后续复核把该题改判为 `correct`，这条自动生成的解析会被移除（若再次判错则重新建立请求）；`source:"manual"` 是用户点击请求的解析，即使后来改分仍保留。`exam_query_answers` 可读回完整 `explanation` 供 AI 修改或核对。

> 没有 `exam_submit`、`exam_save_answer`、图片上传/移除或点击请求解析之类的模型工具：保存答案、上传/移除图片、请求某题解析与交卷是用户专属动作，模型无法自行答题、改图或提交；`exam_grade_answers` 只能对已交卷的 AI 题评分与反馈，`exam_add_explanations` 只能保存解析，不能修改得分、答案或评分标准。

## 交卷唤醒机制

1. 浏览器向 `POST /dsh-exam/submit` 发送最终答案、轮次 id 和意图（`review` 或 `new_round`）。
2. Host 校验文字/字母答案并锁定答案与答案图片，自动评分单选、多选、判断与 `grading: "auto"` 的文本题；已作答的 `grading: "ai"` 文本题（包含仅有图片的作答）记为 `pending`，未答记 `blank`。为已评定的自动错题 / 部分得分题建立 `explanationRequests`（`source: "wrong"`），把 `status: submitted`、`submittedAt`、`intent`、暂计 `result`、`explanations: {}`、`explanationRequests`、`notified: false` 原子写入存档。
3. Host 通过 `agent.inject()` 投递结束通知（含待批改数量、当前暂计分）；再用 `agent.steer()` 投递唤醒指令：
   - **Agent 空闲**：`steer` 启动新轮次；
   - **Agent 正在运行**：`steer` 在下一个 step 边界继续当前轮次，不另起无关轮次。
4. 两项均成功派发后，将 `notified: true`、`notifiedAt`、`wakeMode` 写回存档。
5. 若交卷时 Agent 不在线：存档保持 `notified: false`。Host 在 `agent/created`（恢复/新建）时补发一次；插件重新挂载时也会扫描已在线的 Agent 补发待通知的提交。重复交卷为幂等操作，不会再次注入或唤醒。

注入与唤醒消息的 `source` 为 `{ kind: "dsh-exam", event: "round-submitted" | "wake-after-submit", ... }`，参与会话派生历史并写入会话日志。存在待批改题时，通知与唤醒都会要求 AI **先批改，再写针对性解析，最后讲评 / 出新卷**：调用 `exam_query_answers` 读取 `pending` 题的 `userAnswer / referenceAnswer / rubric / images`，必要时使用图像/文件工具查看本地图片，用 `exam_grade_answers` 提交 `earned` 与 `feedback`；评分后重新查询，对每个 `status` 为 `incorrect / partial` 的错题与 `explanationPending=true` 的题调用 `exam_add_explanations`。无待批改题时同样先为错题与用户请求题写入解析，再按意图讲评或生成下一轮。

AI 批改是第二轮写入：`exam_grade_answers` 只写入 `aiGrades` 并重算 `result`，不会修改锁定的 `answers`、`answerImages`、客观题得分或交卷时间。页面约每 900 ms 轮询，发现 `pendingCount` 变为 0 后自动将“当前暂计”切换为“最终成绩”，无需刷新或重新提交。若 AI 当前离线、未调用评分工具或只批改了一部分，页面会继续明确显示待批改与暂计分，不会伪造最终成绩；之后可由 AI 继续批改，或在用户要求下调用 `exam_grade_answers` 复核。

解析请求同样持久化：自动错题请求随交卷或评分写入，已由本次提交唤醒消息覆盖。用户点击某题的 **让 AI 生成解析** 时，浏览器调用 `POST /dsh-exam/explain`，Host 为该题写入 `{source: "manual", notified: false}` 后向在线 Agent 发送一条 `agent.steer`，消息开头为 `[dsh-exam · 用户请求生成针对性解析]`，携带 `roundId` 与 `questionNumbers`，`source.event = "explanation-requested"`；Agent 空闲时启动新轮，正在讲评时在下一步继续。派发成功才标记该请求 `notified: true`，重复点击或重复补发不会重复投递。若 Agent 离线，请求保留为待通知；`agent/created` 或 Host 重新挂载调用 `notifyPending()` 时，先完成原有交卷补发，再为未通知的手动请求补发一次。AI 调用 `exam_add_explanations` 后删除对应请求并写入解析；页面下一次轮询自动渲染，不依赖全页刷新。若 AI 复核改分使自动解析的题重新变为答对，该自动解析与未完成自动请求会被清除，需要时再重新建立。

实测中：AI 先读取 `.xlsx` 题库并发布第 1 轮；页面作答 3 题并提交后，Host 注入结束通知并唤醒 AI，AI 调用 `exam_query_answers` 返回了正确率、原始分 `1/100`、折后分 `0.5/50`、逐题正确答案与讲解，并自动生成结构相同的第 2 轮（`ready`，历史第 1 轮保留）。该次实机验证是升级 AI 批改之前的客观题流程；新增的 AI 长文本/图片作答、部分给分、重算与二次批改由自动化及无头浏览器交互覆盖，见“开发与测试”。

## 数据、权限与评分

### 存档

- 位置：`$DSH_HOME/exam-data/session-<sha256(sessionId) 前 40 位>.json`；可用 `config.dataDir` 覆盖根目录。
- 内容：轮次、`blueprint`、试卷（含正确答案）、已保存答案、交卷时间、评分结果、通知状态、逐题 `explanations`（正文、来源、更新时间）与 `explanationRequests`（请求时间、来源、是否已通知）。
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

### 答案图片存储

- 位置：`$DSH_HOME/exam-answer-images/<sha256(sessionId) 前 40 位>/<roundId>/<questionId>/<uuid>.<ext>`，可用 `config.answerImagesDir` 覆盖根目录。与题库上传目录分离，不会出现在开始页文件列表。
- 只有当前未交卷轮次中 `grading: "ai"` 且未禁用图片的文字题可接收图片；单张默认不超过 10 MiB（`config.maxAnswerImageBytes` 可调，最高 50 MiB），每题最多 8 张。支持 PNG、JPEG、WEBP、GIF、BMP、TIFF、HEIC/HEIF、AVIF；Host 只按原始字节魔数判断类型，客户端文件名仅作为安全的显示名，存储文件名由 Host 随机生成。
- 图片元数据（id、显示名、MIME、大小、存储名、本地绝对路径、上传时间）写入对应轮次的 `answerImages`；浏览器公开视图与图片 GET 只使用 id，不暴露本地路径。AI 的 `exam_query_answers` 在交卷后才返回每张图片的 `path`。
- 未交卷时可逐张移除；点击“清除本题”同时移除该题文字与全部图片。交卷时一并锁定：之后上传/移除 API 返回 `409 EXAM_ALREADY_SUBMITTED`，文件保留供 AI 查看与复核。存档不自动清理已交卷轮次的图片；如需释放磁盘请先归档再手动删除对应会话 / 轮次目录。
- 插件不内嵌 OCR 或图像理解模型；它负责安全保存、提供路径与评分流程。AI 必须用自己实际可用的图像/文件读取工具查看图片，无法读取时应如实说明，不能假装看过。图片按普通不透明字节存储，未做恶意软件扫描或内容审核，请仅上传自己的可信作答图片。

### 界面接口（仅浏览器 Cookie）

| 路由 | 方法 | 作用 |
| --- | --- | --- |
| `/dsh-exam/state?sessionId=…` | GET | 读取当前轮公开视图（含 `blueprint`、题型 `mode/label`）；作答中不返回答案键/评分结果 |
| `/dsh-exam/answers` | POST | 保存页面当前答案映射（单选/判断字母、多选排序字母串、填空文本）；已交卷返回 `409 EXAM_ALREADY_SUBMITTED` |
| `/dsh-exam/submit` | POST | 最终评分、锁定、注入、唤醒；重复调用幂等 |
| `/dsh-exam/ask` | POST | 用户从页面发出的普通提示：首次出题或请求开启新一轮 |
| `/dsh-exam/uploads?sessionId=…` | GET / POST / DELETE | 列出本会话上传文件；POST 以原始二进制上传（`name` 查询参数为文件名）；DELETE 按 `storedName` 移除。列表响应含 `maxBytes` |
| `/dsh-exam/answer-images?sessionId=…&roundId=…&questionId=…&imageId=…` | GET / POST / DELETE | GET 返回原始图片字节（`imageId` 必填，`content-type` 为嗅探出的真实 MIME，`x-content-type-options: nosniff`，`cache-control: private, no-store`）；POST 原始字节，`name` 为显示名；DELETE 移除一张。只能操作本会话当前进行中的 AI 批改题，提交后仅 GET 仍可用 |
| `/dsh-exam/explain` | POST | 用户从回顾页点击“让 AI 生成解析”。JSON `{sessionId, roundId, questionNumber}`；仅允许当前已交卷轮次、非 `pending` 批改中的题；若已有解析则幂等返回已完成，不重复请求。成功写入手动解析请求并尝试 `steer` AI，返回公开 `exam`、`requested / alreadyRequested / alreadyExplained`、`woken`、`wakeMode`。模型工具不能调用 |

所有路由都用 `connection.requestRejection` 校验浏览器会话，响应带 `cache-control: no-store`。模型工具没有 HTTP Cookie，无法调用这些路由；`/dsh-exam/ask` 与 `/dsh-exam/explain` 也不暴露给模型。公开 `exam.active` 只返回解析正文 / 来源 / 更新时间和待处理请求的 `requestedAt / source`，不泄露内部 `notified` 等调度字段。

### 计分

- `single`：选对字母得本题分值；
- `boolean`：选对 `Y` / `N` 得本题分值；
- `multiple`：所选字母集合与正确集合完全一致才得本题分值，否则 0；
- `text` + `grading: "auto"`：规范化文本（Unicode NFKC、去除首尾空白、合并连续空白、忽略大小写）完全相等才得全部分值；
- `text` + `grading: "ai"`：作答文字（保留段落与内部空白）与图片由 AI 综合评分。`exam_grade_answers` 的 `earned` 限制在 `0 ≤ earned ≤ question.points`，允许小数与部分分；`earned === points` 记 `correct`，`0 < earned < points` 记 `partial`，`earned === 0` 且已作答记 `incorrect`。未答（文字为空且无图片）直接记 `blank` 得 0，不进入待批改；已作答但尚无有效 AI 评分记 `pending` 得 0 并只计入暂计分。
- 未答：0；
- `原始分 = Σ 各题 earned`；`最终成绩 = 原始分 × weightPercent / 100`。默认每题 1 分、权重 100%（不折算）；只有规则明确指定时才降低权重（如 50 表示 ×50%）。题型数量、总分、评分方式与权重都由当次蓝图决定，并不假定必须 100 题或 50 分满分。`correct / partial / incorrect / blank / pending` 五类计数互斥，合计等于总题数；`answeredCount = total - blank`（含已答待批改）。

## 架构与文件

| 文件 | 说明 |
| --- | --- |
| `core.js` | 动态蓝图校验、自动与 AI 批改混合评分、部分分与总分重算、逐题解析持久化 / 校验 / 自动与手动请求、公开视图、持久服务、认证路由、多选题库上传存储、答案图片安全存储、结束通知、解析唤醒与补发 |
| `index.js` | Host 入口：提供 `ctx.exam`、注册路由与 `agent/created` / 启动补发监听 |
| `preset.js` | 仅预设内可见的五个工具定义；`exam_generate` 接受动态 `blueprint` 与 `grading:"ai"`，`exam_grade_answers` 回填 AI 评分与反馈，`exam_add_explanations` 保存逐题针对性解析 |
| `client.js` | 浏览器端：字典、主题 token 样式、上传向导与实时总提示/预览、本地自定义设置、状态轮询、长文本与图片作答/预览、待批改暂计与部分分/反馈回顾、逐题解析加载 / 正文 / 生成按钮与失败重试、预设路由与会话标题栏动作 |
| `cordis.patch.yml` | 插入 Host 行与独立 `exam` 预设及“不固定题型”的通用规则提示词 |
| `locale/{zh,en}.json` | 插件管理器的标题、描述与详情入口 |
| `icon.svg` | 原创试卷与对勾图标 |
| `test/core.test.mjs` | 规则校验、50/30/20 回归与任意蓝图场景、自动/AI 混合模式判分、长文本与无固定答案、图片上传/读取/移除/锁定、部分分与改分、错题解析自动 / 手动请求、原子校验、持久化与补发、幂等交卷、唤醒、答案查询、认证路由与上传限制 |
| `test/host.test.mjs` | Host 挂载、七条路由、离线/重载补发、五个工具的参数与真实执行路径（含 AI 批改与解析工具端到端） |

浏览器端每约 900 ms 读取一次 Host 状态；本地交卷提交会使更早发出的轮询响应失效，避免旧状态把页面回滚成“作答中”。作答保存在 Host，页面刷新后从存档恢复；正在编辑的本地答案不被轮询覆盖。AI 发布新一轮时 `activeRoundId` 变化，页面重置题号、作答与草稿。上传向导在挂载时读取已保存文件列表；总提示、按钮文案等界面偏好只保存在当前浏览器 `localStorage`（键 `dsh-exam:ui-prefs`），不会同步到其他设备；最终提示词由客户端按“总提示 → 文件清单与读取说明 → 本次出题要求 → 提醒说明”顺序拼接。

## 开发与测试

```powershell
node --test test/core.test.mjs test/host.test.mjs
```

测试只依赖 Node.js 内置模块，不需要安装 npm 依赖。36 个测试（core 28 + host 8）覆盖：

- 50 单选 / 30 多选 / 20 判断 的回归蓝图：全对得分、多选部分选择 0 分、未答、79 分原始 → 39.5 分折后、重复交卷幂等、运行中 `steer`、离线补发、启动补发；
- 默认权重为 100%：省略 `weightPercent` 时原始分 100 → 最终满分 100，答对 1 分原始题得最终 1 分；显式传 50 等规则值仍按该权重折算，`null` 使用默认，非法 0 被拒绝；
- 任意蓝图：2 个自定义单选 + 2 个文本填空 + 1 个正误判断 + 1 个多选，共 6 题、题型键自定义、分区分值不同；文本忽略大小写/空白；原始分 8/15、权重 40% → 3.2/6；`onlyIncorrect` 只返回答错题；
- 蓝图缺失模式、冲突、重复、超上限、未知题型、错误答案格式等拒绝路径；
- 未带 `blueprint` 的旧轮次兼容；
- 上传安全文件名（路径穿越、Windows 保留名、Unicode）、同会话重名不覆盖、跨会话隔离、移除、原始二进制读取、大小与空文件拒绝、认证及方法检查。
- AI 批改填空题：无固定答案、可选 `referenceAnswer` / `rubric`、超过 4000 字且保留段落的长回答、仅图片作答、待批改暂计分、7.5/10 部分得分、满分与自动客观题合并、`rawScore 4 → 21.5 → 22`、折后分与题型桶重算、反馈换行保存、二次复核改分、改分后放行新一轮；
- AI 评分边界：只允许已提交且 `grading:"ai"` 的已作答题；拒绝给客观题/固定答案题改分、负分/超过题目分值/非数字、重复题号、空评分、过长反馈、未交卷评分，待批改时 `exam_generate` 拒绝出新卷；
- 答案图片：魔数识别、空/伪造/超大/超数量拒绝、仅 AI 文字题支持、认证上传与读取字节一致、`nosniff`、逐张移除、提交后锁定且仍可由 AI 读取；图片元数据与文件路径持久化在轮次存档中。
- 逐题解析：交卷自动为答错的客观题建立请求，答对 / 未答不自动请求；AI 批改后仅为新判定的错题 / 部分得分题建立请求；保存正文保留段落、去首尾空白与统一换行；每题只保留一条，重复写入替换修订；只允许错题、已请求题或现有手动解析，整批原子拒绝空 / 超长 / 重复 / 未请求 / 非字符串；`exam_add_explanations` 工具端到端及输出；`explain` 路由认证 / 方法检查；手动请求正确 / 未答题、离线排队、恢复后 `agent/steer` 恰补发一次、重复点击幂等、重新加载服务后解析仍在；AI 题重新判对时自动解析被移除，再次判错重新请求，手动解析在改分后保留。

在真实 DSH `0.3.0-rc.2` 桌面版中另做了一轮核心流程实机验证：安装并激活插件、默认预设在预设选择器出现“模考”、实际 AI 读题库并发布第 1、2 轮，模考页完成单选/多选/判断点击、自动保存、提交、结果回顾、AI 被唤醒并调用查询工具讲评，以及从结果页请求新一轮。该实机流程早于本轮 AI 批改/图片升级，界面截图保存在交付说明中，不随源码仓库提交。

AI 批改与图片作答界面另用 jsdom + React 对真实 `client.js` 做了无头交互冒烟：`text` 题渲染为多行 textarea（自动题默认 3 行、AI 题 8 行、maxLength 100000），>4000 字多段回答自动保存；图片多选上传、缩略图、相对认证 URL、上传失败保留原列表、逐张移除、仅图片算已答与交卷确认计数正确；交卷后暂计/待批改/禁新轮、AI 回填后轮询自动切最终成绩、部分得分与逐题反馈、参考答案、评分标准、图片查看正常。该轮截图包括 `ai-fill-long-text-images.png`、`ai-grading-pending.png`、`ai-grading-complete.png` 与 `ai-grading-partial-feedback.png`。

逐题解析界面用 jsdom + React 驱动真实 `client.js` 与真实 `ExamService` 联调：错题交卷即显示旋转加载，AI 工具写入后轮询自动切换为多段正文渲染；答对题显示生成按钮；点击后慢 POST 尚未返回就立即显示加载且只发送一次请求、Host 持久化并 `steer` AI、工具写入后以手动来源显示；模拟 503 时加载退出、按钮恢复并显示错误。headless Edge 对真实样式渲染检查的截图为 `explanation-wrong-loading.png`、`explanation-wrong-ready.png`、`explanation-correct-generate.png`、`explanation-correct-loading.png`、`explanation-correct-ready.png`（保存在工作区交付目录，不随仓库分发）。这些临时前端验证依赖不写入本仓库。

## 已知边界

- 一场会话同时只能有一份未交卷试卷；新一轮只能在上一轮提交后发布。
- 自动判分仍只支持 `single / multiple / boolean / text` 四类：`text` 的自动模式只做规范化精确匹配，不做同义或语义评分。需要按意思给分的开放题 / 作文 / 材料分析必须显式使用 `grading: "ai"`；AI 批改依赖会话中模型的能力、可用工具与是否按通知调用 `exam_grade_answers`，不是确定性评分，也不保证与教师评分一致。插件只校验结构、分值与状态，不内置学习质量模型。
- 图片仅支持 `grading: "ai"` 且未设 `allowImages:false` 的文本题；选择/判断/固定答案题不能贴图代替选项。AI 若无图像读取工具则无法真正理解图片，提示词要求如实说明；截图文字、手写识别与图表理解效果取决于模型和工具，插件自身不做 OCR。HEIC/HEIF/AVIF/TIFF 浏览器预览兼容性取决于 WebView，至少可查看文件名或原图链接，PNG/JPEG/WEBP 最稳妥。
- AI 评分采用 0–`points` 的数值与文本反馈，不提供人工评分细则流程、字数自动统计、查重、自动反作弊或评分校准界面；AI 可在核对后修订自己负责的题，客观题不能改分。用户未作答的题不能由 AI 给分；AI 未及时批改时成绩保持暂计，用户可返回会话提醒 AI 继续。
- 解析正文由 AI 调用 `exam_add_explanations` 生成，质量取决于模型、可用图像 / 文件工具及是否遵循提示；插件只校验可写入的题、非空与长度，不评判解析正确性。Host 保存的是请求和结果，不内嵌生成模型；若 Agent 离线，手动请求会排队并保持加载，恢复后才补发。若模型未调用解析工具，请求会保持待处理并继续显示加载；若 AI 回复声称已解析但工具没有成功写入，页面不会伪造正文，可让 AI 修正工具调用参数后重试。手动请求的网络失败会退出加载并显示重试按钮；对 AI 未响应的已派发请求没有自动超时取消。AI 批改题在评分前不显示解析生成按钮，评分后自动处理错题或提供按钮。
- 插件不自行解析 `.xlsx`，题库真实性、乱码/答案准确性由 AI 读取与用户核验；工具只保证提交的题目与蓝图、格式和计分一致。
- 无自动倒计时交卷、无多选部分给分、无人工调分界面；部分分仅用于 AI 批改的 `text` 题。
- 浏览器页面只对 `agentPreset === "exam"` 的会话接管主视图；其它预设完全不受影响。
- 页面依赖同源的 `/dsh-exam/*` 认证路由；若反代剥离 Cookie 或 WebServer 路由，将无法读取/保存，页面会显示错误与重试，不会静默丢答案。
- 本地存档是单机事实源；多进程同时写同一会话存档不属于支持场景。
- DSH 预设修订版在会话创建时固定；升级本插件的预设提示词后，旧会话的 Agent 可能仍保留旧提示词与工具清单，新建会话即可使用新规则。
- 上传仅保存原始文件，**不解析、不校验格式、不自动解压或杀毒**；隐藏扩展名、恶意宏或伪装文档仍可能有害，请只上传可信题库。提示词只写路径，AI 读取和压缩包解压需有可用工具；没有工具时 AI 应如实说明。
- 界面偏好保存在浏览器，换浏览器或清理站点数据会恢复默认按钮文案与默认总提示；已上传文件保存在 Host，与浏览器偏好互不影响。最终提示词超过 Host 的 64,000 字符上限时会被拒绝并显示错误，不会静默截断；可精简总提示、提醒说明或上传文件数后重试。

## 许可证

本项目采用 **OH IT'S HiBer'S SHIT 有限开源许可证（OIHS）版本 1.3**。OIHS 是有限开源许可证：公众可在本许可证规定的条件和范围内，为非商业目的使用作品。

商业使用、再分发以及其他未明确授予的权利，须取得单独的书面 OIHS-UAL。官方发布的二进制发行文件可无需 UAL 用于非商业用途。贡献受 OIHS-CLA 管辖（参见 https://github.com/HiBer2007/OIHS）。

- 英文正式文本：[LICENSE](LICENSE)
- 中文译本：[LICENSE.CN](LICENSE.CN)

SPDX-License-Identifier: LicenseRef-OIHS-1.3

## English summary

`dsh-exam` adds an independent **Mock exam** Agent preset (`exam`) with five scoped tools and a full-page exam UI for that preset's Sessions. **Question types, grading and composition are not fixed:** AI reads each exam's own rules and question bank, then calls `exam_generate` with a dynamic `blueprint` (type key, display label, mode, count, optional points and grading per section). Supported response modes are single-choice, multiple-choice, true/false, and text. Text defaults to `grading:"auto"`: a fixed exact-match answer is required. Setting `grading:"ai"` (on a blueprint section or question) makes it an AI-graded fill-in or free-response question with no required fixed answer; optional `referenceAnswer` and `rubric` supply key points and scoring criteria. AI-graded text supports long multi-paragraph answers up to 100,000 characters, may attach multiple images by default, and can receive partial credit. Defaults are 1 raw point per question and `weightPercent: 100` (×100%, no conversion); pass a lower weight only when this exam's rules explicitly specify conversion.

The start page offers two composing modes: **Upload banks** (the new default) accepts multiple question-bank files by picker or drag-and-drop, stores raw bytes in an authenticated per-Session directory under `$DSH_HOME/exam-uploads/<hash>/` (100 MiB per file and 50 files by default, with list/remove and persistent restoration), and combines an editable reusable master prompt, the uploaded-file paths and reading instructions, automatic exam-authoring rules, and optional reminder notes into a live final-prompt preview with copy support. **Write a prompt** sends exactly one custom prompt. The upper-right action defaults to **Back to chat**; its label, the in-chat **Back to exam** label, and the master prompt can be customized in a settings dialog (slider button or right-click) stored in browser `localStorage`.

Browser autosaves and submissions go through authenticated Host routes. A long-text answer uses a multiline textarea with paragraph breaks preserved. AI-graded questions show an image-answer area supporting PNG, JPEG, WEBP, GIF, BMP, TIFF, HEIC/HEIF and AVIF; default limits are 10 MiB per image and eight images per question, with magic-byte validation, thumbnails, original-image links, removal before submission and locked archives after it. Image bytes live separately under `$DSH_HOME/exam-answer-images/<sessionHash>/<roundId>/<questionId>/`; the model sees their local paths only through `exam_query_answers` after submission and must use an available image/file tool to inspect them.

On submit, the Host locks answers and images, auto-grades objective questions, marks answered AI-graded questions `pending`, persists a provisional result, and automatically creates explanation requests for every wrong/partial objective item. It injects an end-of-exam context with `agent.inject`, then wakes or continues AI with `agent.steer`. The notice directs AI to read pending items (full text, optional reference points and rubric, image paths) and call `exam_grade_answers` with `{questionNumber, earned, feedback}`. Each `earned` must be between 0 and that question's points and may be fractional; the Host validates it, stores feedback, recomputes raw and weighted totals and type statistics, and keeps the locked user response untouched. Grading also queues explanation requests for any AI-graded item that is newly incorrect or partial. The page polls and switches from **Provisional / Awaiting AI** to the final score, partial-credit count, per-question feedback, reference answer and rubric automatically. Objective questions cannot be regraded and blank answers cannot receive AI points. A new round is refused while `pendingCount > 0`, then allowed after grading; AI may revise its own grade later. Saving answers, uploading/removing pictures, clicking a generate-explanation button and submitting remain user-only and are not exposed as tools.

Under each question's review block is one dedicated **AI targeted explanation** slot. During AI generation the slot is temporarily replaced by a rotating loading spinner. AI must query the authoritative stem, user response, answer/reference points and rubric, then call `exam_add_explanations` with one `{questionNumber, explanation}` per wrong/partial question or per item marked `explanationPending=true` (which includes correct or blank questions the user explicitly requested). Explanations should diagnose the user's specific answer, explain the correct reasoning and pitfalls, preserve readable paragraphs, be at most 16,000 characters, and never just repeat the answer key. The Host validates submitted rounds and eligible items, saves atomically, removes the fulfilled request, and the page's polling replaces the spinner with the saved text automatically. A question has at most one explanation; another tool call replaces it. For a correct/blank question with no explanation, the slot shows **Generate explanation with AI**. Clicking it immediately shows the optimistic spinner and posts `{sessionId, roundId, questionNumber}` to the cookie-only `/dsh-exam/explain` route. The Host persists a manual request and steers an idle or running Agent with `[dsh-exam · 用户请求生成针对性解析]`, including the round and question numbers; offline requests are delivered exactly once when the Agent resumes. Network failure exits loading and shows an error with a retry button. If a later AI regrade makes an automatically explained item correct, its automatic explanation is removed; manual explanations survive regrades. Exam save files hold `explanations` and `explanationRequests`; `exam_query_answers` exposes each item's `explanationPending` and saved explanation, while `exam_get_status` reports counts and guidance for pending explanations.

AI reads the authoritative answer sheet with `exam_query_answers`, checks round and grading status with `exam_get_status`, grades with `exam_grade_answers`, saves explanations with `exam_add_explanations`, and either reviews the round or calls `exam_generate` for a fresh paper while history is retained. Exam data lives under `$DSH_HOME/exam-data`; question-bank uploads and answer images live separately under `$DSH_HOME/exam-uploads` and `$DSH_HOME/exam-answer-images`. The built-in Node suite has 36 tests (28 core + 8 host) covering deterministic and AI grading, partial credit, regrading, long answers, images, uploads, tools, routes, explanation requests/validation/dispatch/regrading, and the 100% default weight with explicit overrides; real-client jsdom interaction against the real service and headless Edge visual checks additionally cover the UI. AI grading and explanation quality depend on the session model and its available image-reading tools; the plugin adds no OCR, semantic grader, or explanation-generating model. Licensed under the OIHS 1.3 Limited Open-Source License; Commercial Use, Redistribution, and other rights not expressly granted require a written OIHS-UAL. See [LICENSE](LICENSE) and [LICENSE.CN](LICENSE.CN).
