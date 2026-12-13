# MoGrab Desktop

MoGrab 的 Windows 和 Linux 桌面客户端。安装、数据目录和操作流程见[用户指南](../../docs/guide/user-guide.md)。

## 定位

桌面端使用 Tauri v2 和 TypeScript。Rust 宿主启动或复用本地 `mograb-api`，解析、下载、持久化与导出由 `mograb-core` 提供。

```
Tauri WebView (TypeScript ES Modules)
     │  Tauri IPC (`backend_wait`) + REST/SSE (`127.0.0.1:48721`)
     ▼
mograb-api (Axum, in-process)
     │
     ▼
mograb-core
```

## 职责边界

Desktop **只负责**：UI 与状态展示、任务控制、配置、书架、书源管理、日志查看。

**禁止**在前端层实现：解析器、下载器、数据库、书源执行器。

## 目录结构

```
apps/desktop/
├── src/
│   ├── renderer/             前端代码（浏览器原生 ES Modules）
│   │   ├── index.html
│   │   ├── styles.css
│   │   ├── env.d.ts          window.__TAURI__.core.invoke 类型声明
│   │   ├── main.ts           入口：invoke('backend_wait') 等后端就绪、搭界面
│   │   ├── api.ts            本地 API 客户端
│   │   ├── sse.ts            SSE 读取端（fetch + 手写解析 + 重连）
│   │   ├── dom.ts            极简 DOM 辅助
│   │   └── views/            各页面
│   └── shared/
│       └── types.ts          与 API 契约对应的类型
├── src-tauri/                Tauri v2 Rust 宿主 crate
│   ├── Cargo.toml
│   ├── Cargo.lock
│   ├── build.rs
│   ├── tauri.conf.json
│   ├── capabilities/default.json
│   ├── icons/
│   └── src/
│       ├── main.rs
│       └── lib.rs            进程内启动/复用 mograb-api、导航守卫与优雅退出
├── test/sse.test.mjs         SSE 解析器的测试（node:test）
├── scripts/copy-static.mjs
├── package.json
├── tsconfig.base.json
└── tsconfig.renderer.json    渲染层 → ES modules
```

## 构建方式

**TypeScript + tsc（零 bundler）+ Tauri v2 (`tauri.conf.json`)。**

- 前端使用原生 ES modules（`<script type="module">`），`npm run build` 把 HTML/CSS 与编译产物统一产出到 `dist/`（`frontendDist: "../dist"`）。
- `apps/desktop/src-tauri` 直接链接工作区内的 `mograb-core` 与 `mograb-api` crate，打包时产出的单二进制客户端自带后端服务，无需额外 sidecar。
- Linux 下打包安装运行于只读系统目录时，数据默认落入 `$XDG_DATA_HOME/mograb`（即 `~/.local/share/mograb`）；Windows 与本地开发模式跟随便携/仓库 `data/`，也可通过 `MOGRAB_HOME` 显式指定。

## 开发与打包

构建需要 Rust stable、Node.js 22 和平台工具。系统依赖与完整检查命令见 [CI 指南](../../docs/development/getting-started.md#14-桌面端依赖)。

```bash
cd apps/desktop
npm ci
npm run typecheck  # 类型检查
npm run build      # 构建 dist/
npm test           # 运行桌面端测试
npm run dev        # 启动 Tauri 开发窗口（Linux 需先安装 webkit2gtk-4.1 等系统依赖）
npm run pack       # Windows: 生成 NSIS 安装包
npm run pack:linux # Linux: 生成 .deb 与 .rpm 安装包
```

## 鉴权与安全基线

- API 的默认要求 `Authorization: Bearer <token>`。后端在进程内初始化后，通过 `backend_wait` IPC 命令将 `{ baseUrl, token }` 安全递交给前端；SSE 仍通过带请求头的 `fetch` 流式读取。
- `tauri.conf.json` 通过 CSP 限定网络连接地址。Rust 宿主使用 `on_navigation` 校验主窗口导航目标。

## 已实现页面

Beta 2 更新了深浅主题、分组侧栏、右上角通知与阅读器吸顶工具栏。主题按钮位于侧栏底部。

| 页面 | 功能范围 |
|------|----------|
| 搜索 (`views/search.ts`) | 跨启用书源筛选搜索、直链下载、结果条数限制、下载后自动导出与自定义路径 |
| 书架 (`views/shelf.ts`) | 本地藏书列表与过滤、章节目录、内置正文阅读器（字号调节/翻章）、增量检查更新、下载缺失章节、EPUB/TXT/Markdown 导出 |
| 全文检索 (`views/find.ts`) | 本地章节正文关键词检索（按书筛选与高亮）、一键跳转至对应章节阅读 |
| 任务 (`views/tasks.ts`) | 按状态和条数筛选、任务详情与子任务、SSE 实时进度条、暂停/继续/取消/重试控制、近期导出记录 |
| 书源 (`views/sources.ts`) | 粘贴 YAML / 本机文件路径安装、启用/禁用、单个或批量离线/联网体检、YAML 编辑、在线调试、按书源清缓存、脚手架生成、静态检查与离线测试、重新扫描与卸载 |
| 日志 (`views/logs.ts`) | 应用、任务、书源日志末尾查看、筛选和自动跟随 |
| 设置 (`views/settings.ts`) | 路径与生效配置、API 令牌、缓存清理、追更设置、书库备份恢复、正文清洗 |

## 书架与追更

- 搜索按规范化后的书名和作者合并结果，作者未知时分别显示。书源按最近 20 次搜索与联网体检的成功率和耗时评分，搜索优先选择高分书源。目录预览可并排检查多个版本，提示重复链接、重复标题和疑似章号异常。
- 在书籍详情选择「查找其他书源」，预览候选目录后可确认一个备用书源。主源目录仍可读时，下载失败的章节会尝试从已确认的备用源补齐。补章前会重新确认书名和作者，且只接受标题、位置唯一对应的章节。任务详情显示备用源补齐数量。可在书籍详情移除备用源，也可使用 `mog source backup` 管理。
- 书籍详情和阅读器可以切换本地版本。可唯一匹配的已下载章节会直接打开，其他情况会进入目录供手动选择。各版本独立保留已下载章节、书签和追更订阅。
- 在书架勾选书籍即可批量收藏、设置分类和标签。全选只作用于当前筛选结果。批量整理时空字段保留原值，单本整理时可清空字段。排序和筛选作用于当前加载的书籍。
- 自动追更默认关闭。选择间隔后立即检查，桌面端运行期间定时检查，也可在书籍详情、设置或托盘手动触发。已完结的书会停止追更，关闭追更会保留已排队的任务。
- 追更支持按书选择 EPUB、TXT 或 Markdown 自动导出。新章节下载成功后写入默认导出目录下的「追更」子目录，每个书籍版本独立保存。追更结果会显示在书籍详情、应用内提示和系统通知中，通知可见性由操作系统设置决定。
- 在「设置 → 后台追更」启用关闭到托盘后，关闭窗口仍会运行追更。从托盘菜单显示窗口或退出应用。Linux 需要 AppIndicator 运行库和支持 StatusNotifierItem 的桌面面板。
- 阅读时按左右方向键翻章，按 B 添加或移除章节书签，按 Esc 返回目录。目录可只显示已加书签的章节。字号、行距和阅读主题会记住上次的选择。
- 书源页勾选联网体检后，单次或批量检测都会记录首页的可用性。搜索结果与首页探测共用最近 20 次样本统计，显示成功率和成功请求平均耗时。离线检查不计入评分。
- 分类、标签、收藏、书签、阅读偏好、章节与滚动位置、追更状态及体检样本按数据目录隔离，并同步至 SQLite。打开详情页后可点击「继续阅读」。

## 备份恢复与正文清洗

- 在「设置 → 备份与恢复」填写完整文件路径，点击「创建备份」。备份不覆盖已有文件。备份包含配置和书源，未加密，请勿公开。
- 恢复可信文件后，桌面端会在原目录下新建独立的 `restored-…` 目录。重启后切换到该目录。选择「切回原目录」并重启即可回到原书库。切换不会删除数据。CLI 访问恢复后的书库时，需将 `MOGRAB_HOME` 设为设置页显示的实际数据目录。
- 桌面端复用外部 API 时，请通过 CLI 备份恢复。请避免同时编辑配置和书源文件。
- 「设置 → 正文清洗」支持过滤广告行、按顺序替换文字、繁简转换和试用预览。启用并保存后重新打开章节即可看到效果。规则与 CLI 共用，关闭后恢复原文。
- [命令示例和备份范围](../../docs/guide/cli-reference.md)


## 书源编辑与调试

- 选择「书源 → 新建草稿」或已安装书源的「编辑规则」进入 YAML 编辑器。保留缩进和注释，校验结果可定位到已知行列或唯一匹配的字段。保存已有书源时若文件已发生变化，先保留草稿内容，再重新加载文件并合并修改。
- 「在线调试」分为搜索、书籍详情、章节目录和正文。使用当前草稿和声明的网络权限，无需安装即可看到提取结果。结果中的链接可填入下一步。每次最多预览 50 条结果或 12,000 字正文。
- 保存时会显示网络权限增减。调试绕过日常 HTTP 缓存。离线夹具仍可从书源开发工具运行。已保存书源可通过「设置 → 备份与恢复」随书库迁移。
