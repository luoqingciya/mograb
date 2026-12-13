# MoGrab REST API v1

MoGrab `1.1.0-beta.2` 使用 Axum 提供本地 REST 和 SSE 服务。请求及响应结构由 [Rust 路由](../../crates/mograb-api/src/routers/)和 [OpenAPI 定义](../../crates/mograb-api/src/openapi.rs)维护。当前 OpenAPI 登记 31 条路径，同一路径可支持多个 HTTP 方法。

## 1. 启动与鉴权

```bash
mog server start --background
mog server status
TOKEN="$(mog server token)"
curl --fail-with-body -H "Authorization: Bearer $TOKEN" \
  http://127.0.0.1:48721/api/v1/books
```

默认监听 `127.0.0.1:48721`。请求 JSON 正文时带 `Content-Type: application/json`。业务接口默认要求 `Authorization: Bearer <token>`，包括 SSE。令牌位于当前数据目录的 `token` 文件。避免将令牌放入 URL 或日志。

`GET /health`、`GET /openapi.json` 和 Swagger UI `/docs` 位于业务前缀之外。健康检查示例为 `{"status":"ok","version":"1.1.0-beta.2"}`。

Desktop 通过 Tauri IPC 获取内嵌 API 地址及令牌，或复用同端口的本机服务。给脚本使用时，确保 CLI 和服务指向同一数据目录。设置、备份、日志和托盘等桌面能力另经 Tauri IPC 提供。

## 2. 路由清单

以下路径均以 `/api/v1` 为前缀。大括号表示 URL 路径参数，调用时替换并编码对应 ID。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET / POST | `/sources` | 列出或安装书源 |
| GET / DELETE | `/sources/{source_id}` | 详情或卸载 |
| POST | `/sources/rescan` | 从磁盘重建书源索引 |
| POST | `/sources/{source_id}/enable` | 启用 |
| POST | `/sources/{source_id}/disable` | 禁用 |
| POST | `/sources/{source_id}/doctor` | 体检 |
| POST | `/source-dev/validate` | 校验未安装草稿 |
| POST | `/source-dev/debug` | 联网预览规则提取 |
| POST | `/source-dev/documents` | 原文安装新书源 |
| GET / PUT | `/source-dev/documents/{source_id}` | 读取或更新原始书源文件 |
| GET | `/search` | 跨源搜索 |
| GET | `/search/local` | 本地正文搜索 |
| GET | `/books` | 书架 |
| GET | `/books/{book_id}` | 书籍详情 |
| POST | `/books/edition-preview` | 预览候选书源目录 |
| GET / PUT | `/books/{book_id}/backup-source` | 查看、设置或清除备用源 |
| GET | `/books/{book_id}/chapters` | 章节摘要列表 |
| GET | `/books/{book_id}/chapters/{chapter_id}` | 查看正文 |
| POST | `/books/{book_id}/update` | 检查或执行增量更新 |
| GET / POST | `/tasks` | 查询或提交任务 |
| GET | `/tasks/{task_id}` | 任务详情 |
| GET | `/tasks/{task_id}/items` | 任务子条目 |
| POST | `/tasks/{task_id}/pause` | 暂停 |
| POST | `/tasks/{task_id}/resume` | 恢复 |
| POST | `/tasks/{task_id}/cancel` | 取消 |
| POST | `/tasks/{task_id}/retry` | 生成重试任务 |
| GET | `/tasks/events` | 全局 SSE |
| GET | `/tasks/{task_id}/events` | 单任务 SSE |
| GET / POST | `/exports` | 查询或提交导出 |
| GET | `/exports/{export_id}` | 导出详情 |

## 3. 书源与草稿

`POST /sources` 支持 `{"mode":"yaml","content":"..."}` 或 `{"mode":"file","path":"/本机路径/source.yaml"}`。文件路径由服务进程读取。可选 `force` 跳过静态 lint 错误，Schema 校验仍会执行。普通详情的 `rules` 是序列化后的规则，需要保留注释和格式时使用文档接口。

`POST /sources/{id}/doctor?live=true` 会按该书源的白名单探测已声明的首页，进行联网探测时返回 `probe_ms`。省略 `live` 执行静态检查。

`POST /source-dev/validate` 接收 `{"content":"..."}`。可解析草稿返回 `id`、`valid`、`domains` 和 `diagnostics`。YAML 或 Schema 解析失败时返回结构化错误，已知的行列放在 `details.errors` 下。

`POST /source-dev/debug` 接收 `content`、`stage`、`input` 和可选的 `chapter_index`。阶段和输入如下。

| 阶段 | 输入 |
|---|---|
| `search` | 搜索关键词 |
| `book` / `chapters` | 书籍详情页链接 |
| `content` | 章节链接，可用从目录提取的 `index` 填入 `chapter_index` |

调试使用当前草稿的权限，绕过业务 HTTP 缓存。响应包含 `elapsed_ms`、`total`、`shown`、`rows` 和 `content`。结构化结果最多预览 50 条，正文最多预览 12,000 个字符。

使用 `POST /source-dev/documents` 保存新书源。读取已有文档时返回 `id`、原始 `content`、`revision` 和 `domains`。更新使用 `PUT /source-dev/documents/{id}`，传入新 `content` 及上次读取的 `revision`。文件发生变化会返回 HTTP 409 与 `SOURCE_DOCUMENT_CONFLICT`。可保留本地草稿并重新读取后合并。

## 4. 搜索、书籍与换源

- `GET /search?q=三体&source=example&limit=20`。可重复传 `source`，默认搜索所有启用且支持搜索的书源。`limit` 单位是每源条数，范围 1–100。返回 `keyword`、`total`、`items`、`errors` 与每源搜索耗时样本 `samples`。Desktop 使用这些样本计算评分，并在展示时聚合同名同作者版本。
- `GET /search/local?q=关键词&book_id=...`。省略 `book_id` 则搜索整个书库。`limit` 范围 1–500，默认 50。匹配数据库原文。
- `GET /books?limit=50&offset=0` 支持偏移分页，单页上限 200。章节详情可应用当前清洗规则。
- `POST /books/{id}/update?dry_run=true` 计算目录差异。默认仅预览。设为 `false` 由该请求直接执行更新。需要进度和任务控制时，用 `POST /tasks` 提交 `update_book`。

目录预览接收 `{"source_id":"example","url":"https://example.com/book/1"}`。返回书名、作者、章数、章节摘要及重复标题、重复链接和疑似章号异常计数。

设置备用源的请求体如下。用 `{"edition":null}` 清除。设置时校验候选书名、已知作者和目录。主源目录可读取且有单章失败时，核心才会尝试补齐唯一对应的章节。

```json
{
  "edition": {
    "source_id": "other",
    "url": "https://example.org/book/1"
  }
}
```

## 5. 任务与导出

`POST /tasks` 接收 `type`、可选的 `book_id`、`source_id`、`url`、`priority`、`params`。创建后返回 HTTP 201。可用类型包括 `download_book`、`update_book`、`export_book`、`refresh_source`。

```json
{
  "type": "download_book",
  "source_id": "example",
  "url": "https://example.com/book/1",
  "params": {"auto_export": true, "format": "epub"}
}
```

已入库书籍使用 `book_id`。任务列表支持 `status` 与 `limit`，默认 50，上限 200。状态包括 `pending`、`running`、`paused`、`retrying`、`success`、`failed`、`cancelled`。任务详情内 `params.backup_recovered` 可记录备用源补齐章数，导出成功时可记录实际路径。

导出推荐提交 `POST /exports`。请求形如 `{"book_id":"book_...","format":"epub","output":null}`。`format` 支持 `epub`、`txt`、`markdown`，默认 EPUB。省略 `output` 或传 `null` 时使用默认输出位置。列表支持 `limit`，默认 50，上限 200。完成后可读取 `path`、`size_bytes` 或 `error_message`。

## 6. SSE

```bash
curl --no-buffer -H "Authorization: Bearer $TOKEN" \
  http://127.0.0.1:48721/api/v1/tasks/events
```

任务状态变化使用 `event: task`，`data` 是包含 `task_id`、`type`、`status`、`total`、`completed`、`failed` 及可空错误字段的 JSON。大约每 15 秒发送一个 `heartbeat` 事件。全局流的心跳 `task_id` 为 `null`。服务端发送实时通知，断线重连后通过任务列表和详情重建状态。

## 7. 错误响应

领域错误返回 `{"code":"...","message":"...","details":{}}`。Axum 拒绝格式不合法的请求时可能返回其他响应格式。客户端应先检查 HTTP 状态，再按可用的结构化错误码处理。

| HTTP | 常见场景 |
|---|---|
| 400 | 任务或调试参数无效 |
| 401 | Bearer 令牌缺失或无效 |
| 404 | 书源、书籍或任务不存在 |
| 409 | 书源文档版本冲突、任务状态不允许该操作 |
| 422 | Schema、内容或导出参数校验失败 |
| 502 | 网络、HTTP 状态、超时或限流错误 |
| 500 | 存储操作失败及其他服务端错误 |

更多字段与状态码见运行中的 Swagger UI，或者[路由及错误映射源码](../../crates/mograb-api/src/errors.rs)。
