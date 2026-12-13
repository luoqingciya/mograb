# 用户使用指南

> 适用于 MoGrab `1.1.0-beta.2`（Windows x64 / Linux x64 桌面端与命令行）。如果你想亲自编写网站书源规则，请看 [写书源从入门到实战教程](../source-spec/writing-a-source.md)。

---

## 1. 安装与获取

从 [Beta 发布页](https://github.com/luoqingciya/mograb/releases/tag/v1.1.0-beta.2) 选择对应平台的 x64 产物。需要正式版时可在 [Releases](https://github.com/luoqingciya/mograb/releases) 选择稳定版本。

| 组件 | 平台 | 安装包 / 压缩包 | 说明 |
|------|------|----------------|------|
| **桌面端** | Windows x64 | `mograb-desktop-v<版本>-windows-x64-setup.exe` | 标准 NSIS 安装向导 |
| **桌面端（便携）** | Windows x64 | `mograb-desktop-v<版本>-windows-x64.zip` | 解压即用，数据留在同目录 `data/` |
| **桌面端** | Linux x64 (Debian/Ubuntu) | `mograb-desktop-v<版本>-linux-x64.deb` | `sudo apt install ./mograb-desktop-*.deb` |
| **桌面端** | Linux x64 (Fedora/RHEL) | `mograb-desktop-v<版本>-linux-x64.rpm` | `sudo dnf install ./mograb-desktop-*.rpm` |
| **命令行** | Windows x64 | `mograb-cli-v<版本>-windows-x64.zip` | 内含单二进制 `mog.exe`，无外部依赖 |
| **命令行** | Linux x64 | `mograb-cli-v<版本>-linux-x64.tar.gz` | 内含单二进制 `mog`，无外部依赖 |

下载后建议用随附的 `SHA256SUMS.txt` 校验压缩包完整性：

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt
```

> **重要说明**：MoGrab 不内置任何第三方网站书源。首次使用前请先自行编写或安装合法的 `.yaml` 书源（参考 [写书源教程](../source-spec/writing-a-source.md) 与示例夹具 [example-source](../../tests/fixtures/example-source/README.md)）。

---

## 2. 桌面端使用指南（Tauri v2）

MoGrab Desktop 已在 Rust 宿主进程内直接嵌入本地 API 服务（监听 `127.0.0.1:48721`，若本机已有同端口服务运行则自动复用），启动即可使用，无需手动额外起后台服务。

侧栏分为阅读检索与管理两组，可打开「搜索」「书架」「全文检索」「任务」「书源」「日志」「设置」。底部「主题」按钮可在深色、浅色和跟随系统之间切换。操作提示浮在右上角。

### 2.1 搜索与下载

输入书名或作者，可通过书源芯片限定范围。一个作品的同名同作者结果会合并，作者未知时分别显示。下拉框可选择版本，优先显示评分较高的书源。「对比目录」可并排查看章数和疑似重复、顺序或章号异常。选择「下载并导出」和格式即可在下载后自动生成文件，也可填写自定义输出路径。

已有书籍地址时，展开「按 URL 直接下载」，选择书源并粘贴书籍详情页链接。「预览目录」可先检查该地址的章节。

### 2.2 书架、阅读器与换源

- 「书架」支持分类、标签、收藏、排序和批量整理。全选作用于当前筛选结果。
- 详情页的「检查更新」先列出目录差异，可确认后下载。也可用「下载缺失章节」直接排队，或选择格式和输出路径后导出。
- 阅读器记住章节、滚动位置、字号、行距和主题。按左右方向键翻章，按 **B** 切换书签，按 **Esc** 返回目录。目录可只显示书签章节。
- 切换本地版本时，只有标题和位置能唯一对应的已下载章节会直接打开。匹配不确定时从目录手动选择。
- 在书籍详情点「查找其他书源」，预览候选目录后可确认一个备用源。主源目录仍可读取且单章下载失败时，核心引擎才会尝试备用源。作者、书名和对应章节都需校验，补齐数量可在任务详情查看。

### 2.3 自动追更与托盘

在书籍详情选择追更间隔，可选更新后导出 EPUB、TXT 或 Markdown。桌面端运行期间会自动检查，也可从详情、设置或托盘手动触发。已完结书籍会停止追更，关闭订阅会保留已排队的任务。自动导出按版本分别保存到默认导出目录下的「追更」子目录。

在「设置 → 后台追更」启用「关闭窗口时保留后台运行」后，可用托盘菜单重新打开或退出。该选项默认关闭。Linux 需要 AppIndicator 运行库及支持 StatusNotifierItem 的桌面面板。原生通知受操作系统设置影响，书籍详情也会显示最近结果。

### 2.4 全文检索、任务与日志

| 页面 | 操作 |
|---|---|
| 全文检索 | 对已下载原文进行本地搜索，可限定书籍。点击命中结果打开对应章节。 |
| 任务 | 按状态和条数筛选，从 SSE 接收进度变化。可查看详情及子任务，按状态暂停、继续、取消或重试。页面下方可查导出路径。 |
| 日志 | 查看应用、任务或书源日志文件末尾，选择行数、筛选或自动跟随。当前运行日志主要写入 `app.log`。 |

### 2.5 书源管理与开发

从「安装 / 更新书源」粘贴 YAML 或填写本地文件路径，也可以到「新建草稿」或「编辑规则」进入 YAML 编辑器。校验结果可定位到行列或规则字段。在线调试使用当前草稿，依次检查搜索、详情、目录和正文。保存时会提示网络域名变更，文件被其他操作修改后会拒绝覆盖。

通过「体检」单独或批量检查书源，勾选联网才会请求站点。评分来自最近 20 次搜索和联网体检。也可启用、禁用、清理该源缓存、重扫磁盘文件或卸载。命令行及离线夹具用法见[书源开发教程](../source-spec/writing-a-source.md)。

### 2.6 设置、备份与正文清洗

- 「设置」显示运行模式、实际数据目录和生效配置。可编辑核心参数、复制 API 令牌和清理内嵌服务的 HTTP 缓存。部分配置重启后生效。
- 「备份与恢复」可生成单文件 `.mgbak`，包含书籍、正文、书源、封面、配置和已同步偏好。备份没有加密。恢复会新建独立书库，重启后切换。可用「切回原目录」恢复原书库。复用外部 API 时请用 CLI 操作对应目录。
- 「正文清洗」支持正则整行过滤、顺序文字替换和繁简转换，可在试用框预览。保存的规则应用于重新打开的章节及后续导出。数据库原文和全文检索保持原样。

## 3. 数据目录、便携模式与路径规则

MoGrab 按运行环境自动确定数据根目录（优先级从高到低）：

1. **环境变量 `MOGRAB_HOME`** 指定基础数据目录。Desktop 恢复书库后会在该目录下选用独立子目录，以设置页显示的实际数据目录为准。
2. **Linux 桌面发布构建**（包括 `.deb` / `.rpm`）：自动使用 `$XDG_DATA_HOME/mograb`（未设则 `~/.local/share/mograb`）。
3. **源码开发模式**使用 `data/`。CLI/API 以当前工作目录为基准，Desktop 在仓库内优先定位仓库根。
4. **Windows / CLI 便携模式**：自动使用 `<可执行文件所在目录>/data/`，整个文件夹可直接拷贝迁移。

数据目录内部结构如下：

```text
data/
├── config.toml       # 主配置文件
├── token             # 本地 API Bearer 访问令牌（首次启动自动生成）
├── mograb.db         # SQLite WAL 主数据库（books / chapters / tasks / exports / http_cache）
├── covers/           # 下载缓存的书籍封面图片
├── exports/          # 默认导出文件保存目录
├── sources/          # 已安装的书源规则文件（<id>/source.yaml）
└── logs/             # 应用日志（app.log）及已有的任务或书源日志
```

---

## 4. 配置文件 `config.toml` 全项参考

运行 `mog config init` 可在数据目录下生成带注释的默认 `config.toml`；运行 `mog config show` 查看合并环境变量覆盖后的当前最终生效配置。

```toml
[server]
host = "127.0.0.1"          # API 监听地址
port = 48721                # API 监听端口（1024..=65535）
health_timeout_ms = 5000    # 健康检查等待超时（>= 100）
auth = true                 # 是否启用 Bearer 令牌校验

[download]
concurrency = 4             # 全局并发上限（1..=64）
per_source_concurrency = 2  # 单书源默认并发上限（1..=32）
retry = 3                   # 单请求重试次数（0..=10）
request_interval_ms = 500   # 最小请求间隔（0..=60000 ms）
timeout_ms = 15000          # 单请求超时（100..=120000 ms）
# proxy = "http://127.0.0.1:7890"  # 未配置时自动读取系统 HTTPS_PROXY / HTTP_PROXY / ALL_PROXY

[cache]
enabled = true              # 是否开启 SQLite HTTP 响应缓存
max_size = "5GB"            # 支持 B / KB / MB / GB / TB
ttl_seconds = 1800          # 配置字段，当前请求引擎使用自身默认值
content_ttl_seconds = 604800 # 保留配置字段

[output]
directory = "exports"                   # 导出目录（相对 data/ 或绝对路径）
format = "epub"                         # 默认导出格式：epub / txt / markdown
template = "{{author}} - {{title}}"     # 导出文件名模板（支持 {{title}} / {{author}} / {{source_id}} / {{book_id}}）
chapter_template = "{{index}}. {{title}}" # 保留配置字段

[output.metadata]
# EPUB 自定义 Dublin Core 元数据（identifier 为系统保留键，不可覆盖）
# 值支持模板变量 {{title}}、{{author}}、{{source_id}}
publisher = "个人整理"
subject = "{{author}} 作品"

[logging]
level = "INFO"              # DEBUG / INFO / WARNING / ERROR
json_output = false         # 是否以 JSON 行格式落盘
max_bytes = 10485760        # 保留配置字段，当前日志追加写入
backup_count = 5            # 保留配置字段
```

### 用环境变量覆盖配置

标量配置可用 `MOGRAB_<SECTION>__<FIELD>` 覆盖。`output.metadata` 请写在 TOML 中。Desktop 内嵌服务固定使用 `127.0.0.1:48721`。

```bash
MOGRAB_DOWNLOAD__CONCURRENCY=8 mog download <book_id>
MOGRAB_SERVER__PORT=49000 mog server start
HTTPS_PROXY=http://127.0.0.1:7890 mog download --source my_site --url "https://..."
```

---

## 5. 本地 API 与脚本自动化

如需自己写脚本或通过 HTTP 调用核心能力：

1. 启动服务并读取访问令牌：

   ```bash
   mog server start --background
   mog server token
   ```

2. 携带 `Authorization: Bearer <token>` 访问接口（Swagger 交互文档见 `http://127.0.0.1:48721/docs`，完整接口契约见 [API v1](../api/api-v1.md)）：

   ```bash
   TOKEN="$(mog server token)"
   curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:48721/api/v1/books
   ```

3. 支持 `--json` 的 CLI 子命令可用于 Shell 流水线。具体选项见各子命令帮助。

   ```bash
   # 导出书架第一本书为 EPUB
   BOOK_ID="$(mog book --json | jq -r '.[0].id')"
   mog export --format epub "$BOOK_ID"
   ```

---

## 6. 日常运维与常见问题

- **下载一半中断怎么续传？** 直接重跑同一条 `mog download`（或对已入库书籍跑 `mog update <book_id>`）。引擎优先按来源章节 ID 或规范化 URL 对齐。缺少这两项时才使用序号和标题。
- **想确认某条请求为什么失败或被跳过？** 查看实时日志流：
  ```bash
  mog logs -t app -n 100
  mog logs -t source -f
  ```
- **需要删除旧页面缓存迫使重新拉取最新目录？** `mog cache clear-source <source_id>` 或 `mog cache clear -y`。
- **完整 CLI 命令参数查询**：见 [CLI 命令完全参考](cli-reference.md)。
