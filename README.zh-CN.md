# Antigravity 自定义壁纸插件

[English](README.md) | 简体中文

专为 Google Antigravity 打造的轻量可视化自定义壁纸插件：基于官方插件机制、纯本地运行，支持 Windows / macOS / Linux，通过官方 CLI 一行直装，无需修改应用本体、无需本地编译、也不消耗 AI 额度，基于 Antigravity 默认浅色 / 深色主题与代码高亮。

## 核心特性

- **可视化本地壁纸库与批量导入**：内置 **`Wallpapers`** 画廊，支持点击或拖入单张 / 多张本地图片（`PNG / JPG / WebP / AVIF`），自动按 16:9 裁切并支持拖动调整构图，一键切换或随时删除。
- **实时羽化与毛玻璃调校**：边缘保留清晰原画，中间对话阅读区平滑淡出并叠加柔和毛玻璃；支持浅色 / 深色独立调参、标准 / 窄窗 / 宽屏多比例对话实时预览、实时 WCAG 对比度提示与自定义预设管理。
- **浅色 / 深色自由搭配**：可分别为浅色和深色主题挑选不同壁纸，也支持一键同时应用到浅色和深色模式。
- **新对话随机轮换（可选）**：默认关闭以固定当前壁纸，开启后每次新建对话自动随机切换壁纸。
- **无侵入、抗更新且升级不丢图**：基于 Antigravity 默认浅色 / 深色主题与代码高亮，不修改应用文件也无需额外依赖，Antigravity 自动更新照常可用；壁纸与预设保存在插件目录之外，升级或重装插件均不会丢失数据。

## 运行要求

- Google Antigravity 桌面版
- Node.js `>= 20`

## 安装方式

### 方式一：通过 `agy` CLI 安装（推荐）

```bash
agy plugin install https://github.com/m8524769/antigravity-custom-wallpapers/tree/dist
```

### 方式二：手动克隆

- **Windows (PowerShell)**：
  ```powershell
  git clone --branch dist --depth 1 https://github.com/m8524769/antigravity-custom-wallpapers.git "$env:USERPROFILE\.gemini\config\plugins\custom-wallpapers"
  ```
- **macOS / Linux**：
  ```bash
  git clone --branch dist --depth 1 https://github.com/m8524769/antigravity-custom-wallpapers.git ~/.gemini/config/plugins/custom-wallpapers
  ```

### 首次使用

1. 打开 Antigravity **Plugins** 页面确认 **Custom Wallpapers** 已启用（若暂未显示，刷新或重启一次即可）。
2. 从左侧导航栏或对话右侧 **`+`** 菜单打开 **`Wallpapers`** 画廊，导入第一张壁纸。
3. 前往 **Plugins > Custom Wallpapers** 的 **Themes** 卡片（或 **Settings > Appearance > Preset**）点击一次 **Apply** 应用 `Custom Wallpapers` 主题（若主题暂未刷出，刷新或重启一次即可）；之后切图与羽化调整都会立即生效。

## 升级方式

壁纸与自定义预设均保存在 `~/.gemini/antigravity/custom-wallpapers-data/`，升级或重装不会影响已有数据。

- **`agy` CLI 安装**：重新执行安装命令即可覆盖升级：
  ```bash
  agy plugin install https://github.com/m8524769/antigravity-custom-wallpapers/tree/dist
  ```
- **手动克隆安装**：在 `~/.gemini/config/plugins/custom-wallpapers` 目录内执行：
  ```bash
  git fetch --depth 1 origin dist
  git reset --hard origin/dist
  ```

## 本地开发

需要 Node.js 和 pnpm（具体版本见 `.node-version` 与 `package.json`）。

```bash
pnpm install       # 安装依赖
pnpm check         # 格式化、Lint 与类型检查
pnpm build         # 构建插件产物到 ./dist
pnpm validate      # 使用 agy CLI 校验产物
pnpm deploy:local  # 构建并部署到本地插件目录
```

## 开源协议

[MIT License](LICENSE)
