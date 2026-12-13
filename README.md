<img src="assets/icon.png" width="88" align="right" alt="MoGrab" />

# MoGrab

开源的小说抓取与电子书整理工具。纯 Rust 技术栈，核心引擎 + 本地 API + 命令行 + Tauri 2 跨平台桌面端。

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0--only-blue.svg)](LICENSE)
[![Rust](https://img.shields.io/badge/rust-edition%202024-orange.svg)](https://www.rust-lang.org/)

## 这个项目想解决什么

现有的小说下载工具大多围绕 Legado 书源格式做兼容，结果是书源规则越写越复杂，
一个站点改版就要靠一堆正则和脚本去救。MoGrab 换个思路：不兼容 Legado，
自己定一套书源规范，规则只描述"请求什么、从哪取、怎么提取、怎么转换"，
重试、并发、缓存、调度全部交给程序。

书源通过 YAML 声明请求、提取与变换规则。引擎只执行规范定义的操作，支持静态检查和离线测试。

```yaml
spec_version: 1
id: example
name: 示例书源
version: 1.0.0
capabilities: [search, content]
permissions:
  network: ["example.com"]

search:
  request: { method: GET, url: "https://example.com/search", query: { q: "{{keyword}}" } }
  result:
    list: ".book-item"
    fields:
      title: ".title"
      author: ".author"
      url: "a@href"

content:
  request: { method: GET, url: "{{chapter.url}}" }
  body: { selector: "#content" }
  clean:
    remove: ["script", "style", ".advert"]
```

完整的四能力配置见[示例书源](tests/fixtures/example-source/README.md)。

## 当前版本

最新 Beta 为 [`v1.1.0-beta.2`](https://github.com/luoqingciya/mograb/releases/tag/v1.1.0-beta.2)，GitHub 标为 **Pre-release**。最新正式版为 [`v1.0.0`](https://github.com/luoqingciya/mograb/releases/tag/v1.0.0)。

- Beta 2 更新了深浅主题、页面布局、阅读器工具栏和浮动通知。
- 桌面端支持书架分类、批量整理、章节书签、阅读进度和本地版本切换。
- 搜索支持多源聚合、目录对比和按质量评分推荐。已确认的备用书源可补齐能唯一对齐的失败章节。
- 后台追更支持托盘、系统通知和更新后自动导出。
- 书源开发支持 YAML 编辑、错误定位、离线夹具验证和在线调试。
- Desktop 和 CLI 均支持书库备份与恢复，以及阅读和导出时的正文清洗。

查看[更新日志](CHANGELOG.md)和[项目进度](docs/progress.md)。

## 怎么用

| 入口 | 适用场景 |
|---|---|
| Desktop | 日常下载、整理和阅读，管理追更、编辑书源 |
| `mog` | 命令行与脚本，检查书源、下载、导出、备份或调试 |
| REST API | 通过 HTTP 查询、调试书源或提交任务，通过 SSE 订阅进度 |

三种入口共享核心引擎。桌面设置、备份恢复和日志同时提供原生 IPC 入口，具体能力见[用户指南](docs/guide/user-guide.md)和[API 文档](docs/api/api-v1.md)。

### 方式一：用发布包（推荐）

到 [Releases](https://github.com/luoqingciya/mograb/releases) 下载
`mograb-cli-v<版本>-windows-x64.zip` 或 `mograb-cli-v<版本>-linux-x64.tar.gz`，解压即用：

```
mograb-cli/
├── mog.exe        （Linux 下为 mog，单二进制，无需运行时）
├── LICENSE
├── THIRD_PARTY_LICENSES.md
└── data/          ← 首次运行自动创建，也可 `mog init` 显式建出来
```

**CLI 以原生二进制发布，可直接在对应平台运行。**
整个目录可以拷到 U 盘上带走，`data/` 跟着走。

### 方式二：从源码跑（开发用）

需要 Rust 工具链（`rustc` / `cargo`，edition 2024）：

```bash
git clone https://github.com/luoqingciya/mograb.git
cd mograb
cargo build --workspace

cargo run --bin mog -- --help    # 跑 CLI
cargo test --workspace           # 跑测试
```

开发时数据落在 `<仓库根>/data/`（已在 `.gitignore` 里排除），
和发布包的 `<程序目录>/data/` 是同一套逻辑。

### 方式三：桌面端（Windows / Linux）

到 [Releases](https://github.com/luoqingciya/mograb/releases) 下载对应平台产物：

- **Windows**：`mograb-desktop-v<版本>-windows-x64-setup.exe`（安装包）或 `mograb-desktop-v<版本>-windows-x64.zip`（便携压缩包）
- **Linux**：`mograb-desktop-v<版本>-linux-x64.deb`（Debian / Ubuntu）或 `mograb-desktop-v<版本>-linux-x64.rpm`（Fedora / RHEL）

桌面端基于 Tauri v2 并在进程内直接嵌入 `mograb-api`，打开即用，无需手工开服务（Linux 安装包数据默认落在 `~/.local/share/mograb`，也可通过 `MOGRAB_HOME` 覆盖）。

## 命令行教程

下面按「第一次用」的顺序走一遍。**书源要自己准备** —— 项目不内置任何书源，
理由见下面的「不做什么」。

### 0. 准备数据目录（可选）

数据目录会在第一次跑命令时自动建出来。想先把它建好（比如要提前把书源文件
放进 `data/sources/`），或者只是想确认环境装对了：

```bash
mog init
```

初始化会准备配置、SQLite 数据库、书源目录和 API 令牌。可以重复执行。运行 `mog config path` 查看实际路径。

### 1. 装一个书源

书源是一份 YAML，描述怎么从某个站点取书。

```bash
mog source install my-source.yaml
mog source list
```

```
┌───────────┬─────────────────────┬───────┬────────────────────────────┬──────┐
│ ID        │ 名称                │ 版本  │ 能力                       │ 状态 │
├───────────┼─────────────────────┼───────┼────────────────────────────┼──────┤
│ bqgnovels │ 笔趣阁（bqgnovels） │ 1.0.0 │ search,book,chapters,cont… │ 正常 │
└───────────┴─────────────────────┴───────┴────────────────────────────┴──────┘
```

写书源的工具链：

```bash
mog source init my-source          # 脚手架，产物直接能过 lint
mog source lint my-source          # 只查规则能不能编译
mog source test my-source          # 用离线快照真跑一遍提取，查结果是否为空
mog source doctor bqgnovels --live # 在线搜索探测
```

> 从零开始编写第一个书源，推荐阅读手把手教程 **[写书源从入门到实战](docs/source-spec/writing-a-source.md)**。

### 2. 搜书

```bash
mog search 斗罗大陆
```

```
┌───────────┬────────────────────┬──────────────┬──────────────────────────────┐
│ 来源      │ 书名               │ 作者         │ URL                          │
├───────────┼────────────────────┼──────────────┼──────────────────────────────┤
│ bqgnovels │ 斗罗大陆3龙王传说  │ 唐家三少     │ https://…/book/49907         │
└───────────┴────────────────────┴──────────────┴──────────────────────────────┘
用 `mog download --url <URL> --source <来源>` 下载
```

### 3. 下载

```bash
mog download --url https://www.bqgnovels.com/book/49907 --source bqgnovels
```

进度条就地刷新，跑完打印结果：

```
⠦ 下载章节 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 2036/2036 0:35:03
完成：新下载 2036 章，失败 0 章，共 2036 章
本地已有 2036 章 / 4512103 字
```

下载中断后可重跑同一条命令。程序会比对本地和远端目录，跳过仍可识别且已有正文的章节。

### 4. 查书架、读章节

`book_id` 是一串 ULID，记不住 —— **不给 ID 就是书架列表**：

```bash
mog book
```

```
┌─────────────────────────────────┬───────────────────┬──────────┬──────┬────────────┐
│ ID                              │ 书名              │ 作者     │ 章节 │ 更新       │
├─────────────────────────────────┼───────────────────┼──────────┼──────┼────────────┤
│ book_01M4590M0VAKH0ND8G62G8G290 │ 斗罗大陆3龙王传说 │ 唐家三少 │ 2036 │ 2026-10-05 │
└─────────────────────────────────┴───────────────────┴──────────┴──────┴────────────┘
用 `mog book <ID>` 看详情（含字数），`mog export <ID>` 导出
```

```bash
mog book book_01M4590M0VAKH0ND8G62G8G290                 # 详情
mog book book_01M4590M0VAKH0ND8G62G8G290 --chapters      # 章节列表
mog book book_01M4590M0VAKH0ND8G62G8G290 --chapter 1     # 读第 1 章正文
```

### 5. 导出

```bash
mog export --format epub book_01M4590M0VAKH0ND8G62G8G290
```

```
已导出 → …\data\exports\唐家三少 - 斗罗大陆3龙王传说.epub
```

支持 `txt` / `markdown` / `epub`。输出路径默认按配置里的模板生成，
也可以用 `--output` 指定。也可从导出任务中查找路径。先运行 `mog task list`，再将对应任务 ID 赋给 `TASK_ID`。

```bash
mog task list                       # 找那条 export_book
mog task show "$TASK_ID"           # 参数里带 path
```

### 6. 在已下载的正文里搜

```bash
mog find 荔枝
```

纯本地、不联网，搜的是**已下载的章节正文**（和 `mog search` 搜书源是两件事）。

### 7. 盯着一个任务

`mog download` 是就地跑、跑完就退出。如果是通过 API 或桌面端起的任务，
可另开一个窗口查看服务内的任务。用 `mog task list` 获取任务 ID 后，把它赋给 `TASK_ID`。

```bash
mog task watch "$TASK_ID"     # 盯着一个，进终态自动退出
mog task watch               # 盯着所有，Ctrl+C 停
```

```
task_585c00a1c9474198   download_book   running   119/2036
task_585c00a1c9474198   download_book   running   121/2036
task_585c00a1c9474198   download_book   success   2036/2036
```

```bash
mog task pause "$TASK_ID"     # 暂停
mog task resume "$TASK_ID"    # 继续
mog task cancel "$TASK_ID"    # 取消
```

> 这几条和 `watch` 一样**需要本地 server 在跑**（`mog server start`）——
> 任务状态在 server 进程的内存里。`mog download` 不需要。

### 其它

把书架中的书籍 ID 赋给 `BOOK_ID`，可检查该书更新。

```bash
mog update "$BOOK_ID"              # 增量更新
mog cache stats                   # 缓存占用
mog config show                   # 当前生效的配置
mog server start                  # 起本地 API
```

部分命令支持 `--json`，可用于脚本。可用选项见 [CLI 参考](docs/guide/cli-reference.md)。

```bash
mog book --json | jq '.[0].id'
```

## 数据放在哪

便携构建通常在可执行文件旁使用 `data/`。Linux 桌面安装包默认使用 `$XDG_DATA_HOME/mograb`，未设置时为 `~/.local/share/mograb`。桌面端可在「设置」查看实际目录，CLI 可运行 `mog config path`。

```
<程序目录>/
├── mog.exe              （或 mog / mograb-api）
└── data/
    ├── config.toml
    ├── token            ← API 访问令牌，首次启动自动生成
    ├── mograb.db        ← 书 / 章节 / 任务 / HTTP 缓存
    ├── covers/
    ├── logs/
    ├── exports/
    └── sources/
```

从仓库根运行开发构建时使用 `<仓库根>/data/`，可用 `MOGRAB_HOME` 指定其他位置。迁移书库可使用 [备份和恢复](docs/guide/user-guide.md#26-设置备份与正文清洗)。

## 配置

配置文件是 `data/config.toml`，`mog config init` 生成带注释的模板，
`mog config show` 看当前生效的值。

最常改的几项：

```toml
[download]
concurrency = 4          # 全局并发上限
retry = 3                # 单请求重试次数
timeout_ms = 15000
# proxy = "http://127.0.0.1:7890"

[cache]
enabled = true
max_size = "5GB"

# 导出到 EPUB 时补的元数据。键是 Dublin Core 元素名，
# 值支持 {{title}} {{author}} {{source_id}} 等变量。
[output.metadata]
publisher = "个人整理"
subject = "{{author}} 作品"
```

导出 EPUB 时会带上**封面**（如果书源声明了 `cover` 字段，且封面域名在书源的
`permissions.network` 里 —— 封面常在 CDN 上，记得把 CDN 也列进去）。

**代理**有两条路，都行：

1. `[download] proxy = "http://127.0.0.1:7890"` —— 写进配置文件
2. 环境变量 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` —— 不填配置时自动读

第 2 条对「本机挂了 TUN 模式代理」之外的场景够用，比如只给 MoGrab 单独走代理：

```bash
HTTPS_PROXY=http://127.0.0.1:7890 mog download --url ... --source ...
```

标量配置支持环境变量覆盖，前缀 `MOGRAB_`、嵌套用 `__`，
例如 `MOGRAB_DOWNLOAD__CONCURRENCY=8`、`MOGRAB_SERVER__PORT=9000`。完整配置见[用户指南](docs/guide/user-guide.md#4-配置文件-configtoml-全项参考)。

## 结构

```
MoGrab/
├── Cargo.toml                 Rust 工作区根
├── crates/
│   ├── mograb-core/           核心库
│   │   ├── migrations/        SQLite 迁移脚本
│   │   └── src/
│   │       ├── app.rs         composition root（CLI 与 API 共用）
│   │       ├── domain/        领域模型
│   │       ├── source/        书源加载、校验、执行、fixture 测试
│   │       ├── network/       HTTP、缓存、限流、重试
│   │       ├── task/          队列、Worker、调度
│   │       ├── storage/       SQLx 仓储、SQLite
│   │       ├── content/       清洗、规范化、校验
│   │       ├── export/        TXT / Markdown / EPUB
│   │       ├── config/        配置与路径
│   │       └── logging/       结构化日志
│   ├── mograb-api/            本地 API，Axum（二进制 mograb-api）
│   └── mograb-cli/            命令行，clap（二进制 mog）
├── apps/
│   └── desktop/               桌面端，Tauri v2 + TypeScript
├── sources/                   本地书源工作区（不进仓库）
├── tests/fixtures/            书源离线夹具
└── docs/                      文档
```

书源不进远程仓库 —— 涉及第三方站点的抓取规则不适合随主仓库分发。
`sources/` 已在 `.gitignore` 里，留给你本地开发和调试。
规范的参考实现和测试数据放在 `tests/fixtures/example-source/`。

架构上就一条硬规则：CLI 和桌面端都不许自己实现业务逻辑，一切走 Core 或 API。
其他的边界写在[架构总览](docs/architecture/overview.md)里。

版本号以根目录 [`Cargo.toml`](Cargo.toml) 的 `[workspace.package].version` 与 [`VERSION`](VERSION)
为唯一基准，核心库单元测试会自动校验两者一致。

## 文档

- [文档中心](docs/README.md) —— 按用户、书源作者与开发者分类的全部文档索引
- [用户使用指南](docs/guide/user-guide.md) —— 安装、桌面端、后台追更、备用书源、备份和配置
- [CLI 命令完全参考](docs/guide/cli-reference.md) —— `mog` 全局选项、退出码与全部主命令及其参数
- [写书源从入门到实战教程](docs/source-spec/writing-a-source.md) —— 脚手架、静态检查、离线夹具和在线调试
- [项目进度](docs/progress.md) —— 当前发布和能力覆盖
- [架构总览](docs/architecture/overview.md) —— 分层、边界、数据流、技术选型
- [Source Specification v1](docs/source-spec/source-spec-v1.md) —— 书源规范，最重要的一份
- [Domain Model v1](docs/domain-model/domain-model-v1.md) —— 领域模型与任务状态机
- [Storage v1](docs/storage/storage-v1.md) —— 表结构
- [API v1](docs/api/api-v1.md) —— 接口契约
- [开发指南](docs/development/getting-started.md) —— 环境、命令、提交规范
- [开发约定与容易踩的坑](docs/development/conventions.md) —— 约定背后的理由，和踩过的坑
- [CI 与发布](docs/development/ci.md) —— 流水线与打包
- [规划评估报告](docs/evaluation/规划评估报告.md) —— 对原始规划书的评估，以及几个关键裁决的理由
- [原始规划书](docs/planning/项目规划书.md) —— 历史存档，**不是规范**，只用来追溯出处
- [ADR](docs/architecture/decisions/) —— 架构决策记录

## 不做什么

MoGrab 是个人工具，不是通用爬虫框架。以下明确不做：

- 兼容 Legado 全部规则
- 执行任意第三方脚本
- 复杂反爬对抗、验证码破解
- 绕过付费墙或访问控制
- 多用户服务器、移动端、分布式爬虫

发布包不内置第三方网站书源。 书源描述的是针对具体站点的抓取规则，
随主仓库分发容易让项目被误解成「某个站点的专用工具」，也会把站点改版、
失效、条款变动带进仓库历史。规范、引擎和工具链在这里，书源由你自己写、自己留。

## 使用须知

仅供个人学习研究，抓取公开可访问的内容。

使用者需要自己遵守目标站点的服务条款、robots.txt 和所在地法律。
不要用于商业用途、批量分发版权内容，也不要给站点造成不合理负载 ——
程序默认单源并发 2、请求间隔 500ms，别改得比这更激进。

项目本身不提供、不内置任何版权内容。书源只描述如何访问公开页面，
不含内容数据。

按 GPL-3.0 分发，不提供任何担保。

## 许可证

[GNU General Public License v3.0](LICENSE)，`GPL-3.0-only`。

第三方依赖的许可证清单在 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)，
里面也说明了为什么这个项目刻意避开 AGPL 依赖。
