# 持续集成与发布

GitHub Actions 的[CI](../../.github/workflows/ci.yml)在向 `main` 推送或开启目标为 `main` 的 PR 时运行。[发布流水线](../../.github/workflows/release.yml)由 `v*` 标签或手动触发开始。

## CI 检查

| 任务 | 平台与内容 |
|---|---|
| Lint & Docs | Ubuntu。Rust 格式、Clippy 和文档内链 |
| Test | Linux 与 Windows。Cargo 工作区测试、示例书源 lint 及离线测试 |
| Release Build & Smoke | Ubuntu。发行模式构建和 CLI/API 冒烟测试 |
| Desktop (tsc) | TypeScript 类型检查、构建、Node 测试 |
| Desktop Tauri | Ubuntu 22.04 与 Windows。宿主格式、Clippy、测试 |

### 本地复现

```bash
cargo fmt --all -- --check
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
cargo run --locked --bin mog -- source lint tests/fixtures/example-source/source.yaml
cargo run --locked --bin mog -- source test tests/fixtures/example-source
python3 scripts/check_docs.py

(cd apps/desktop && npm ci && npm run typecheck && npm run build && npm test)
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked
```

运行 Tauri 宿主检查前先按[开发指南](getting-started.md)安装平台依赖并构建前端。可独立运行纯前端和工作区测试。

## 发布流程

1. 使用 SemVer 版本号，例如 `1.1.0-beta.1`。同步根目录的 `VERSION` 与 `Cargo.toml` 中的 `[workspace.package].version`，以及桌面端的 `src-tauri/Cargo.toml` 和 `tauri.conf.json`。同步两个 `Cargo.lock` 中的 MoGrab 包版本。
2. 在 [CHANGELOG](../../CHANGELOG.md) 增加该版本标题与用户可见变更。用 `python3 scripts/release.py notes --version 1.1.0-beta.1` 核对提取结果。
3. 在已推送的 `main` 提交上创建并推送对应 `v` 前缀标签。以下命令展示版本与标签的对应关系。示例标签已发布。
4. 等待 Verify、四路构建、上传、校验和生成及 Release 创建完成。检查发布状态和下载项。

```bash
git tag -a v1.1.0-beta.1 -m 'MoGrab 1.1.0-beta.1'
git push origin v1.1.0-beta.1
gh release view v1.1.0-beta.1 --json isPrerelease,isDraft,assets
```

带 `-beta.1`、`-rc.1` 等预发行后缀的 SemVer 会自动发布为 **Pre-release**。手动运行 Release workflow 可指定与当前提交版本一致的 `version`，也可通过 `draft` 生成草稿。

## 发布产物

| 平台 | CLI | Desktop |
|---|---|---|
| Windows x64 | `mograb-cli-v<版本>-windows-x64.zip` | `mograb-desktop-v<版本>-windows-x64-setup.exe`、`mograb-desktop-v<版本>-windows-x64.zip` |
| Linux x64 | `mograb-cli-v<版本>-linux-x64.tar.gz` | `mograb-desktop-v<版本>-linux-x64.deb`、`mograb-desktop-v<版本>-linux-x64.rpm` |

发布附带 `SHA256SUMS.txt`。在产物目录运行 `python3 scripts/release.py verify --dir <目录>` 可检查文件。桌面安装包由 Tauri 构建，二进制内嵌本地 API。发布失败时先查看失败平台和步骤，再区分编译、原生打包与上传。打包入口见[桌面开发说明](../../apps/desktop/README.md)。
