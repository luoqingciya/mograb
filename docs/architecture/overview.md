# MoGrab 架构总览

## 分层与边界

| 层 | 位置 | 职责 |
|---|---|---|
| 核心 | `crates/mograb-core` | 书源规则、HTTP、书籍与章节、存储、调度、导出、清洗、备份 |
| API | `crates/mograb-api` | Axum 本地 REST 与 SSE、鉴权、OpenAPI |
| CLI | `crates/mograb-cli` | `mog` 命令、脚本输出、本机 API 服务和任务控制 |
| Desktop | `apps/desktop` | TypeScript 页面、Tauri WebView 宿主、平台交互 |

```mermaid
flowchart LR
    CLI["CLI · mog"] --> Core["mograb-core"]
    CLI -->|"后台任务控制"| API["本机 Axum API"]
    UI["Desktop WebView"] -->|"REST / SSE"| API
    UI -->|"Tauri IPC"| Host["Tauri 宿主"]
    Host -->|"启动或复用"| API
    Host --> Core
    API --> Core
    Core --> DB["SQLite 与本地文件"]
    Core --> Web["书源白名单站点"]
```

CLI 业务命令可就地运行核心，任务控制和事件订阅通过 API。Desktop 宿主内嵌同一个 Axum API。服务默认监听 `127.0.0.1:48721`。Desktop 启动时通过 IPC 获取地址和令牌，可复用已经监听该端口的健康服务。设置、缓存管理、日志、备份和托盘也使用 IPC。REST 字段与状态见[API v1](../api/api-v1.md)。

书源引擎只解析声明式规则。网络层负责白名单、重定向校验、限流、重试与缓存。仓储层负责 SQLite 和本地书源文件。导出器接受已经读取的书籍和章节数据。工具前端将业务逻辑交给核心与 API。

## 数据流

### 搜索与书源开发

API 并发执行启用书源的搜索规则，收集结果、每源错误及耗时样本。Desktop 聚合同名同作者的作品，并用近期搜索和联网体检计算推荐顺序。本地全文检索查询已下载的正文。

草稿验证检查 Schema、提取规则、模板变量和域名。在线调试使用同一个书源引擎和当前草稿，读取结构化结果，不写入下载缓存或书库。编辑已有书源时，原文及其内容版本用于避免覆盖其他修改。

### 下载、更新与换源

下载先按书籍身份获取或建立书籍记录，再获取目录并与本地章节对比。匹配优先根据来源章节 ID 和规范化 URL。缺少两者时才使用序号和标题。新增、变化或缺少正文的章节会进入下载计划。

用户确认备用源后，主源目录可读且单章失败时，下载器可尝试备用版本。书名与已知作者必须一致，章节位置与标题必须能唯一对齐。补齐时保留原书和原章节身份。查看[领域模型](../domain-model/domain-model-v1.md)了解身份与任务状态。

### 任务与追更

任务管理器负责排队、工作线程、取消令牌和状态持久化。API 将状态变化转为实时 SSE。客户端重连后应通过任务查询重新同步状态。

追更偏好以数据目录隔离，Desktop 运行期间由 Tauri 宿主定时触发前端检查。检查通过 API 计算差异并提交任务。可配置后台托盘、系统通知及每书自动导出。

### 本地阅读、导出与备份

书架和搜索读取已入库数据。用户清洗规则作用于章节阅读和后续导出，正文存储和检索使用原文。导出器支持 EPUB、TXT 和 Markdown。备份从 SQLite 取得一致快照，并收集书源原文、配置、关联封面和偏好。恢复在独立目录校验和重建。详见[Storage v1](../storage/storage-v1.md)。

## 仓库与验证

`crates/` 包含 Cargo 工作区，`apps/desktop/src-tauri/` 为独立 Cargo 包。验证包括 Rust 工作区、TypeScript、Tauri 宿主及多平台发布冒烟测试。命令见 [开发指南](../development/getting-started.md) 和 [CI 与发布](../development/ci.md)。

### 书源为什么不进仓库

站点规则独立于引擎，由使用者维护。仓库提供可离线验证的[示例与夹具](../../tests/fixtures/example-source/README.md)，用于演示规范和验证执行器。

[架构决策记录](decisions/README.md)保留关键设计的背景和取舍。
