# MoGrab 文档中心

当前文档覆盖 **MoGrab 1.1.0-beta.2**，适用于 Windows x64 和 Linux x64。可在 [Beta 发布页](https://github.com/luoqingciya/mograb/releases/tag/v1.1.0-beta.2)下载预发行产物。

## 使用 MoGrab

- [用户指南](guide/user-guide.md)涵盖安装、书架和阅读、后台追更、换源、备份恢复及配置。
- [CLI 命令参考](guide/cli-reference.md)列出命令、参数、退出码和示例。
- [桌面客户端说明](../apps/desktop/README.md)包含功能入口和构建步骤。

## 编写书源

- [书源开发教程](source-spec/writing-a-source.md)涵盖脚手架、离线测试、编辑器、在线调试和排错。
- [Source Specification v1](source-spec/source-spec-v1.md)定义 YAML 结构、提取与变换语义和权限。
- [示例书源及离线夹具](../tests/fixtures/example-source/README.md)提供四种书源能力的参考文件。

## 开发与集成

- [架构总览](architecture/overview.md)描述 Core、CLI、API 和 Desktop 的边界与数据流。
- [API v1](api/api-v1.md)列出 REST 路由、鉴权、在线调试及 SSE。
- [Domain Model v1](domain-model/domain-model-v1.md)与 [Storage v1](storage/storage-v1.md)描述领域模型、持久化与迁移。
- [开发环境](development/getting-started.md)、[开发约定](development/conventions.md)和 [CI 与发布](development/ci.md)说明本地构建与维护。
- [贡献指南](../CONTRIBUTING.md)说明本地验证和提交规范。
- [第三方依赖和许可证](../THIRD_PARTY_LICENSES.md)列出主要组件及锁文件。
- [安全政策](../SECURITY.md)介绍使用风险和漏洞报告入口。

## 版本与历史

- [项目进度](progress.md)列出当前发布及近期里程碑。
- [更新日志](../CHANGELOG.md)记录各版本变更。
- [架构决策](architecture/decisions/README.md)、[原始规划](planning/项目规划书.md)及[规划评估](evaluation/规划评估报告.md)保留历史背景。
