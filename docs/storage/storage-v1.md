# MoGrab Storage v1

MoGrab Core 用 SQLx 管理 SQLite 数据库，用数据目录保存配置、书源原文、封面和导出文件。CLI、本地 API 和桌面端共用这套存储。数据目录的选择与覆盖方式见 [用户指南](../guide/user-guide.md#3-数据目录便携模式与路径规则)。

## 数据目录

| 路径 | 用途 |
|---|---|
| `mograb.db` | SQLite 主数据库。运行时可能附带 `-wal` 和 `-shm` 文件 |
| `config.toml` | 应用配置 |
| `token` | 本地 API 令牌 |
| `sources/<source_id>/source.yaml` | 已安装书源的规则原文 |
| `covers/` | 已缓存的书籍封面 |
| `exports/` | 默认导出目录 |
| `logs/` | 应用日志目录 |

## 数据表与查询

[SQL 迁移文件](../../crates/mograb-core/migrations/0001_initial.sql)定义列、约束和索引。[数据库初始化](../../crates/mograb-core/src/storage/database.rs)启用 WAL 和外键，并运行嵌入的 SQLx 迁移。

| 表 | 职责 |
|---|---|
| `sources` | 书源版本、能力、启用状态与健康状态。规则原文保存在文件中 |
| `books` | 书籍详情和目录统计。同一书源内用 `(source_id, source_book_id)` 唯一标识 |
| `chapters` | 章节目录、正文、字数和内容哈希。以 `(book_id, identity_key)` 去重，按 `index` 排序 |
| `tasks` | 下载、更新、导出等作业的状态、计数和恢复游标 |
| `task_items` | 任务项状态、尝试次数和错误。删除任务时级联删除 |
| `exports` | 导出格式、状态、成品路径和大小 |
| `http_cache` | HTTP 响应体、编码、有效期与最后访问时间 |
| `settings` | 应用使用的键值数据，例如清洗规则、备用书源和桌面书库偏好 |

[仓储接口](../../crates/mograb-core/src/storage/repository.rs)定义书源、书籍、章节、任务等异步读写。[SQLite 实现](../../crates/mograb-core/src/storage/sqlite.rs)负责表与领域对象的映射。章节全文搜索在本地正文上执行带转义的 SQLite `LIKE` 查询，可按书籍范围过滤。章节身份字段见 [Domain Model v1](../domain-model/domain-model-v1.md)。

HTTP 缓存支持按有效期淘汰、按书源清理、全量清理和按最近访问时间腾出空间。对应命令见 [CLI 参考](../guide/cli-reference.md)。

## 书源原文与应用偏好

书源重扫会读取数据目录下的规则并同步已安装书源记录。桌面编辑器通过 API 读写原始 YAML。保存已有规则时须提交读取时取得的 `revision`，它由将空白规范化后计算的 BLAKE2b-128 哈希生成。当前版本值与提交值不匹配时，保存返回冲突。参见 [书源 API](../api/api-v1.md#3-书源与草稿)。

清洗规则存于 `content.rules.v1`，在阅读和导出时应用。备用书源绑定存于 `backup-source:<book_id>`。桌面端将阅读进度、书签等偏好同步到 `desktop.library.v1`，可随书库备份恢复。

## 备份与恢复

`.mgbak` 是 MoGrab 可恢复的独立 SQLite 文件。[备份实现](../../crates/mograb-core/src/backup.rs)在事务中复制 `sources`、`books`、`chapters` 和 `settings`，并收集书源原文、配置及可用的关联封面。API 令牌、任务、导出记录及成品、缓存和日志均在备份范围之外。创建时请避免同时修改配置和书源文件。

恢复会检查归档版本与完整性，并在新目录重建数据库和文件。CLI 可用 `MOGRAB_HOME` 指向新书库。桌面端通过「设置 → 备份与恢复」安排切换，重启后读取选定书库。操作步骤见 [用户指南](../guide/user-guide.md) 和 [CLI 参考](../guide/cli-reference.md)。

备份未加密。手工复制运行中的 `mograb.db` 可能遗漏 WAL 内的变更，也无法带上书源原文和封面。
