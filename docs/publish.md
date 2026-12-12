# PrismReel Git 提交与发版操作规范

> 本文档为 PrismReel 的 **Git 提交、版本号递增与 GitHub Release 发版标准操作手册（SOP）**。
> 当由本地 AI 助手或维护者代理执行本地 Git 提交、打标签与推送操作时，**必须严格按本文档逐条执行**，禁止跳过检查或擅自臆测版本号。

---

## 1. 为什么提交与发版必须绝对严谨

本仓库已配置自动发版流水线（[.github/workflows/release.yml](../.github/workflows/release.yml)）：

- **只要向远端推送任意 `v*` 格式标签（如 `v0.1.2`）**，GitHub Actions 会立刻自动触发：
  1. 校验标签与仓库版本号一致性 + 全仓 `lint` / `format:check` / `typecheck` / `test`；
  2. 矩阵打包 **Windows x64**（`.exe` / `.zip`）、**macOS arm64**（`.dmg` / `.zip`）与 **macOS x64**（`.dmg` / `.zip`）；
  3. 在 Windows 正式构建上执行桌面冒烟、导出审计及窗口生命周期检查，失败时阻止发布。
  4. 核对各平台发行包附带的 FFmpeg，生成许可证与源码说明、`SHA256SUMS.txt` 和更新清单 `latest.json`，随后发布 GitHub Release。[FFmpeg 分发说明](./ffmpeg.md)
- 客户端检查更新时读取最新公开发行版的 `latest.json`，用版本号、操作系统和 CPU 架构选择附件。清单返回 404 时会尝试从历史 Release 元数据中恢复更新信息。[更新流程](../apps/main/src/core/update-runner.ts)

安装包按当前版本生成，例如 `PrismReel-<version>-win-x64-setup.exe`、`PrismReel-<version>-win-x64.zip` 以及 `PrismReel-<version>-mac-<arch>.dmg` / `.zip`。其中 macOS 的 `<arch>` 为 `arm64` 或 `x64`。Linux 的 AppImage 与 deb 已配置为本地打包目标，GitHub Release 工作流当前发布 Windows 和 macOS 的附件。[打包目标](../apps/main/electron-builder.base.yml) · [发布附件收集](../scripts/release-helper.mjs)

### 在验证分支验收发行包

用 `gh workflow run release.yml --ref <验证分支> -f verify_only=true` 验收指定分支。流水线执行同一套版本检查、测试和三平台打包，在运行记录中保留安装包与 FFmpeg 报告，发布步骤会跳过。`CI` 和 `Release` 都会运行 Windows 桌面冒烟、导出审计和窗口恢复检查。默认分支包含该选项后，也可以在 GitHub Actions 的 `Run workflow` 表单中勾选 `verify_only`。

---

## 2. 版本号递增铁律（绝对禁止猜测）

1. **先查再算，严禁凭记忆猜版本**：
   - 修改版本号或打标签前，必须先同时查询 **本地最新 Git 标签**、**远端最新 Git 标签** 与 **根目录 `package.json` 的 `version` 字段**。
   - 若三者不一致（例如有人已改了 `package.json` 但尚未打标签，或远端有更新标签尚未拉取），**必须立即停止并向用户汇报现状，等待用户指示**，不得自行覆盖。
2. **默认只将修订号（Patch）加 1**：
   - 版本号遵循 SemVer `MAJOR.MINOR.PATCH`（如 `0.1.1`）。
   - **默认规则**：每次常规发版一律将最后一位修订号 `+1`，例如：
     - `0.1.1` → `0.1.2`（标签 `v0.1.2`）
     - `0.1.9` → `0.1.10`（标签 `v0.1.10`）
   - **跨版本例外**：**只有当用户在本次指令中明确声明**“升级次版本 / 升级大版本 / 发布 `v0.2.0` 或 `v1.0.0`”时，才允许跨越 Minor 或 Major 版本号；否则严禁擅自进位！
3. **全仓 5 个 `package.json` 必须完全同步**：
   发版前必须保证以下 5 个文件的 `"version"` 字段改为同一个目标版本号（[release-helper.mjs](../scripts/release-helper.mjs) 会强校验一致性）：
   - [package.json](../package.json)
   - [apps/main/package.json](../apps/main/package.json)
   - [apps/renderer/package.json](../apps/renderer/package.json)
   - [packages/preload/package.json](../packages/preload/package.json)
   - [packages/shared/package.json](../packages/shared/package.json)

---

## 3. 先区分任务类型：普通提交 vs 正式发版

开始任何 Git 操作前，先明确用户本次要的是哪一种：

| 场景                            | 是否改 `package.json` 版本号 | 是否打 `v*` 标签         | 是否触发 GitHub Release     |
| ------------------------------- | ---------------------------- | ------------------------ | --------------------------- |
| **场景 A：普通代码提交与推送**  | ❌ 不改                      | ❌ 不打                  | ❌ 不触发（仅触发 CI 检查） |
| **场景 B：正式发版（Release）** | ✅ 全仓 5 处同步 `+1`        | ✅ 创建并推送 `v<x.y.z>` | ✅ 触发三平台自动构建发版   |

> 若用户只说“帮我提交并推送代码”，**只执行场景 A**，严禁自作主张打 `v*` 标签触发发版！仅当用户明确要求“发版 / 发布新版本 / 打 tag 触发 Release”时，才执行场景 B。

---

## 4. Commit Message 规范（Husky + Commitlint 强拦截）

仓库启用了 [commitlint.config.mjs](../commitlint.config.mjs) 与 Husky 钩子，所有提交信息必须严格遵循 Conventional Commits：

```text
<type>: <清晰简洁的提交说明>
```

允许的 `type` 白名单：
`feat` · `fix` · `docs` · `style` · `refactor` · `perf` · `test` · `build` · `ci` · `chore` · `revert`

规范示例：

- 业务提交：`feat: add local-controlled updater and aurora dashboard`
- 修复提交：`fix: resolve Electron net redirect error during update check`
- 文档提交：`docs: add git commit and release publishing guide`
- 发版提交：`chore: release v0.1.2`

---

## 5. 场景 A：普通代码提交与推送流程（不发版）

```powershell
# 1. 确认当前分支、变更文件与无敏感/临时产物
git branch --show-current
git status

# 2. 审查改动摘要，确认没有误带 .env、密钥、release/ 或临时 MP4 文件
git diff --stat

# 3. 提交前执行质量检查（全部零报错才允许提交）
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test

# 4. 暂存并按 Conventional Commits 规范提交（严禁加 --no-verify）
git add -A
git commit -m "feat: <准确描述本次改动>"

# 5. 推送当前分支（不推送任何新 tag）
git push origin main
```

---

## 6. 场景 B：正式发版完整流程（严格 7 步 SOP）

> Windows PowerShell 5.1 环境下注意使用 `;` 分隔命令并检查 `$LASTEXITCODE`，不要使用 `&&`。

### 第 1 步：核对分支与远端标签状态

```powershell
git branch --show-current
git fetch origin --tags
git status
```

确认：

1. 当前位于主分支 `main`，且已与 `origin/main` 同步（若落后于远端先处理同步，勿强推）；
2. `git status` 中没有 `.env`、私密文件、测试导出的 `.mp4`、`release/`、`release-assets/` 等垃圾文件。

### 第 2 步：查询当前版本号并计算目标版本

```powershell
# 查看远端/本地最新 v* 标签（按语义化版本倒序）
git tag --list "v*" --sort=-v:refname | Select-Object -First 5

# 查看全仓 5 个 package.json 当前版本
@(
  "package.json",
  "apps/main/package.json",
  "apps/renderer/package.json",
  "packages/preload/package.json",
  "packages/shared/package.json"
) | ForEach-Object {
  $v = (Get-Content $_ -Raw | ConvertFrom-Json).version
  "$_ => $v"
}
```

核对规则：

- 确认最新标签（如 `v0.1.1`）与 5 个 `package.json` 的版本（如 `0.1.1`）完全一致；
- 按默认规则计算下一版本号：**修订号 +1**（`0.1.1` → `0.1.2`，目标标签 `v0.1.2`）；
- **仅当用户明确声明跨版本（如升级到 `0.2.0` 或 `1.0.0`）时，才采用用户指定的版本号**；
- 确认目标标签在本地和远端均不存在：

```powershell
git rev-parse -q --verify "refs/tags/v<目标版本>"
```

（若该命令有输出说明标签已存在，**必须立即中止并汇报用户**！）

### 第 3 步：先提交尚未入库的业务改动

如果工作区存在尚未提交的功能、修复或文档改动，先按业务维度做一次（或多次）清晰提交，不要把大量业务代码和 `chore: release` 混在同一个 Commit 中：

```powershell
git add -A
git commit -m "feat: <本次功能/修复摘要>"
```

### 第 4 步：执行全仓质量门禁预检（全绿方可继续）

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

在 Windows 上同步验证实际桌面包。以下命令与 CI 的打包和验收步骤一致。[Windows CI](../.github/workflows/ci.yml)

```powershell
pnpm package --dir; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node scripts/verify-packaged-ffmpeg.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node apps/main/tests/smoke/packaged-app.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node apps/main/tests/smoke/export-audit.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node apps/main/tests/smoke/window-lifecycle.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```

若任意一项失败，**立即停止发版流程**并向用户汇报完整报错信息，修复后再重新执行本步骤。

### 第 5 步：同步更新全仓 5 个 `package.json` 版本号并提交

将以下 5 个文件中的 `"version"` 字段统一更新为目标版本号 `<目标版本>`（例如 `0.1.2`）：

- `package.json`
- `apps/main/package.json`
- `apps/renderer/package.json`
- `packages/preload/package.json`
- `packages/shared/package.json`

使用自动化复核命令确认 5 处修改干净无误（且符合 Prettier 格式）：

```powershell
git diff -- "*package.json"
pnpm format:check
```

提交发版 Commit：

```powershell
git add package.json apps/main/package.json apps/renderer/package.json packages/preload/package.json packages/shared/package.json
git commit -m "chore: release v<目标版本>"
```

### 第 6 步：运行发版元数据预检并创建附注标签

使用本仓自带的发版校验脚本做本地预演验证，确保 CI 不会因为版本不一致失败：

```powershell
$env:EVENT_NAME="push"; $env:REF_NAME="v<目标版本>"; node scripts/release-helper.mjs verify
```

确认终端输出 `Release metadata verified` 且无报错后，创建附注标签（Annotated Tag）：

```powershell
git tag -a "v<目标版本>" -m "Release v<目标版本>"
```

推送前最后复核：

```powershell
git status
git log -n 3 --oneline
git tag -n1 "v<目标版本>"
```

### 第 7 步：先推主分支，再推版本标签触发 Release

```powershell
# 1. 先推送 main 分支代码
git push origin main

# 2. 确认上一步退出码为 0 后，再精确推送本次单个新标签（严禁使用 --tags 误推旧草稿标签）
if ($LASTEXITCODE -eq 0) { git push origin "v<目标版本>" }
```

推送成功后，向用户清晰回报：

1. 本次推送的 Commit 哈希与提交说明；
2. 变更前版本号 → 变更后版本号及新标签名（如 `v0.1.1 → v0.1.2`）；
3. 提醒用户可在 GitHub Actions 的 `Release` 工作流中观察 Win / macOS 打包及 `latest.json` / `SHA256SUMS.txt` 发布进度。

---

## 7. 本地 AI 代理执行硬性禁令（Red Lines）

以下操作一律**绝对禁止**：

1. **严禁**使用 `git commit --no-verify` 绕过 `lint-staged` 或 `commitlint`。
2. **严禁**使用 `git push --force` / `--force-with-lease` 改写 `main` 分支历史或覆盖已发布的远程 `v*` 标签。
3. **严禁**使用 `git push --tags` 一次性推送全部本地标签（必须精确推送单个目标标签 `git push origin v<目标版本>`）。
4. **严禁**在未查询当前版本与已有标签的情况下猜测版本号，或未经用户明确声明擅自升级 Minor / Major 版本。
5. **严禁**只修改根目录 `package.json` 而漏改 `apps/main/package.json` 等子包版本。
6. **严禁**把 `.env`、API Key、本地缓存文件或构建产物目录提交到仓库。
7. 若推送前未推至远端就发现版本号写错，可用以下命令在本地安全撤销后重来（**仅限尚未 `git push` 时**）：
   ```powershell
   git tag -d "v<错误版本>"
   git reset --soft HEAD~1
   ```

---

## 8. 附：草稿 Release 预演方式

若希望先在 GitHub Actions 验证全平台编译打包而不立刻对所有客户端生效，可在 GitHub 仓库网页端进入 **Actions → Release → Run workflow**：

- 勾选 `draft: true`（先创建为草稿 Release，客户端的 `releases/latest/download/latest.json` 不会指向草稿）；
- 确认构建产物、安装包实机冒烟与 `latest.json` 均无误后，再在 GitHub Releases 页面点击发布。
