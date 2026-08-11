# GPT Free Register Desktop

基于 `turb-gpt-free-register` 迁移的 Windows / macOS 桌面版。桌面壳使用
Tauri 2，前端使用 React、Ant Design 和 Redux Toolkit；原有 Python 注册、
邮箱、Codex 与浏览器自动化逻辑作为 PyInstaller sidecar 随应用发布。

## 已实现

- 注册任务：批量提交、并发控制、状态轮询、日志、停止、单个/批量重试与删除、手动 OTP。
- 账号：分页/日期筛选、敏感信息按需读取、套餐与查活、日志、批量备注/归档/复制/导出。
- 提链：CDK 查询、PIX / UPI / Kakao Pay / iDEAL 单个与批量提链、状态轮询及结果复制。
- Codex 与 Agent：OAuth 补跑/停止、Agent Token 生成与 sub2api 同步、本地/CPA 凭证单个和批量管理。
- 邮箱池：Outlook / 通用 API / Cloudflare 域名池、导入、状态与批量管理、CloudMail Token/域名辅助。
- 设置：148 项业务配置动态表单、基础条件校验；普通设置保存后热加载，线程池容量字段会提示重启应用生效。
- 桌面宿主：随机本地端口与临时令牌、Rust IPC API 代理、sidecar 生命周期管理。
- 跨平台数据目录：安装目录只读，账号、日志、凭证和设置均进入系统应用目录。
- 构建：Windows x64、macOS Apple Silicon、macOS Intel 的 GitHub Actions 矩阵；每个平台在打包前实际启动 sidecar 验证鉴权、首次配置初始化与正常退出。

## 配置变化

桌面版不再读取或写入项目根目录 `.env`。首次启动会在系统应用配置目录创建
带 `schema_version` 的 `settings.json`，只补充缺失默认值，不覆盖已有配置。

为了避免把源仓中的个人机器状态带给新用户，以下默认值已清空：

- 代理池 `PROXY_POOL`
- Roxy 工作区 ID
- Roxy 项目 ID

Roxy API 默认地址调整为 `http://127.0.0.1:50000`。WebUI 授权码不再作为用户
设置；Tauri 每次启动生成只在 Rust 内部持有的临时令牌。

应用首次发现注册驱动或邮箱来源缺少必要字段时，会自动进入“设置”页并标出必填项。

## 开发

要求：Node.js 22+、pnpm、Rust stable、Python 3.10+（建议 3.12）。

```powershell
pnpm install
python -m venv .venv
.venv\Scripts\python -m pip install -r backend\requirements-build.txt
pnpm desktop:dev
```

macOS：

```bash
pnpm install
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-build.txt
pnpm desktop:dev
```

也可以只运行前端，并连接一个已启动的开发后端：

```bash
VITE_BACKEND_URL=http://127.0.0.1:5000 pnpm dev
```

## 构建安装包

PyInstaller 不能跨系统冻结二进制，因此 Windows 包必须在 Windows 构建，macOS 包
必须在对应架构的 macOS 构建。

```bash
pnpm desktop:build
```

构建流程会：

1. 冻结 `backend/web.py` 为目标平台 Python sidecar；
2. 复制当前 Node runtime，供 Sentinel VM 使用；
3. 构建 React 前端与 Tauri 安装包。

也可单独验证已冻结的当前平台 sidecar：

```bash
pnpm sidecar:smoke
```

macOS 对外分发仍需 Developer ID 签名和 notarization；Windows 正式分发建议配置代码签名。

## 目录

```text
src/                         React + Ant Design + Redux Toolkit
src-tauri/                   Rust 桌面宿主与 IPC 代理
backend/config, backend/core 原 Python 业务与设置兼容层
backend/sentinel             Sentinel Node VM 资源
scripts/build-sidecars.mjs   Python/Node sidecar 构建
.github/workflows            Windows/macOS 构建矩阵
```

## 安全边界

- React 不持有 Flask 端口或授权令牌；所有 API 经固定 Tauri command 转发。
- Rust 只允许 `/api/` 下的 GET/POST 路径，拒绝 URL 注入与目录穿越。
- Python 仅监听 `127.0.0.1`，每次启动使用随机授权令牌。
- 设置文件在用户应用配置目录创建；macOS/Linux 写入权限收紧为 `0600`。

本项目沿用上游 MIT License。自动化注册、代理与第三方 API 的使用应遵守适用服务条款和当地法律。

## 发布

正式版使用明确版本号创建并推送发布标签：

```bash
pnpm run release -- vX.Y.Z
```

Beta 版可自动递增版本，也可显式指定 beta 标签：

```bash
pnpm run release-beta
pnpm run release-beta -- vX.Y.Z-beta.N
```

普通 `Desktop build` 工作流仅手动触发并生成 Actions artifacts；正式发布由 tag push 自动触发。如需在 Actions 中手动重跑 `Release` 工作流，必须填写已经存在的发布 tag。发布产物包括 Windows MSI、NSIS EXE，macOS arm64/x64 DMG，以及 `SHA256SUMS.txt`。

当前发布流程尚未配置 Windows Authenticode，也未配置 Apple Developer ID 签名与 notarization；面向最终用户分发前需另行完成相应平台签名。
