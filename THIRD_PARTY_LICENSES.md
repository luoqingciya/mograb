# 第三方依赖许可证

MoGrab 自有代码使用 [GPL-3.0-only](LICENSE)。第三方组件的许可证以对应发布版本中的声明为准。

## 主要运行时依赖

下表列出核心、API、CLI 和桌面端的主要直接依赖。版本来自 [工作区 Cargo.lock](Cargo.lock) 和 [桌面端 Cargo.lock](apps/desktop/src-tauri/Cargo.lock)，许可证取自各锁定 crate 的包元数据。

| 组件 | 锁定版本 | 许可证表达式 | 用途 |
|---|---|---|---|
| `tokio` | 1.54.1 | `MIT` | 异步运行时 |
| `serde` | 1.0.229 | `MIT OR Apache-2.0` | 序列化框架 |
| `serde_yaml_ng` | 0.10.0 | `MIT` | YAML 书源规则 |
| `scraper` | 0.29.0 | `ISC` | HTML 和 CSS 选择器 |
| `sxd-xpath` | 0.4.2 | `MIT/Apache-2.0` | XPath 提取 |
| `serde_json_path` | 0.7.2 | `MIT` | JSONPath 提取 |
| `reqwest` | 0.13.5 | `MIT OR Apache-2.0` | HTTP 客户端 |
| `sqlx` | 0.9.1 | `MIT OR Apache-2.0` | SQLite 访问和迁移 |
| `zip` | 9.8.2 | `MIT` | 归档与 EPUB 封装 |
| `opencc-fmmseg` | 0.8.0 | `MIT` | 简繁转换 |
| `tracing` | 0.1.44 | `MIT` | 结构化日志 |
| `axum` | 0.8.9 | `MIT` | HTTP 与 SSE 服务 |
| `utoipa` | 6.0.0 | `MIT OR Apache-2.0` | OpenAPI 文档 |
| `utoipa-swagger-ui` | 10.0.2 | `MIT OR Apache-2.0` | Swagger UI |
| `clap` | 4.6.10 | `MIT OR Apache-2.0` | 命令行参数解析 |
| `tauri` | 2.12.7 | `Apache-2.0 OR MIT` | 桌面宿主 |
| `tauri-plugin-notification` | 2.8.1 | `Apache-2.0 OR MIT` | 桌面系统通知 |

## 构建依赖与平台组件

桌面构建用到 TypeScript 和 Tauri CLI。Node.js 依赖及锁定版本见 [package-lock.json](apps/desktop/package-lock.json)。

| 组件 | 锁定版本 | 许可证 |
|---|---|---|
| `typescript` | 5.9.3 | `Apache-2.0` |
| `@tauri-apps/cli` | 2.12.6 | `Apache-2.0 OR MIT` |

桌面客户端使用系统 WebView。Windows 使用 WebView2，Linux 使用 WebKitGTK 4.1，安装包声明见 [Tauri 配置](apps/desktop/src-tauri/tauri.conf.json)。

检查特定发行产物时，使用该发布标签下的锁文件核对相应目标平台的依赖，并以各组件附带的许可证和版权声明为准。更新依赖时同步核对新增组件和已有声明。

## 简繁转换依赖 opencc-fmmseg 0.8.0

[opencc-fmmseg](https://github.com/laisuk/opencc-fmmseg) 使用 OpenCC 词典。以下为该 Rust 库随包提供的许可证。

```text
MIT License

Copyright (c) 2025 laisuk@yahoo.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
