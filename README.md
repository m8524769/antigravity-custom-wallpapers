# Antigravity Custom Wallpapers

English | [简体中文](README.zh-CN.md)

A custom wallpaper plugin for Google Antigravity. It keeps Antigravity's default Light/Dark colors and syntax highlighting untouched while adding a built-in **`Wallpapers`** gallery with batch import, independent Light/Dark pairing, feathering & frosted-blur tuning, and optional new-chat rotation.

## Features

- **Keeps Default Theme Colors**: Preserves Antigravity's native Light/Dark interface and code highlighting without overriding your color scheme.
- **Readable Feathering & Frosted Blur**: Keeps outer edges sharp while smoothly fading and softly blurring the central chat area so text stays easy to read—even when resizing windows or toggling sidebars.
- **Independent Light & Dark Wallpapers**: Pick different wallpapers for Light and Dark modes freely, or assign the same image to both in one click.
- **Multi-Select Batch Import**: Click or drag-and-drop one or multiple local images (`PNG / JPG / WebP / AVIF`); images are automatically cropped to 16:9 and ready to use.
- **Live Feathering Tuner & Presets**: Tune feathering and frosted blur independently for Light and Dark modes with live chat preview and custom presets.
- **Optional New-Chat Rotation**: Off by default; turn it on to automatically switch wallpapers whenever you start a new conversation.
- **Safe Upgrades**: Wallpapers and presets are stored outside the plugin folder, so updating or reinstalling never loses your data.

## Requirements

- Google Antigravity Desktop
- Node.js `>= 20`

## Installation

### Option 1: Install via `agy` CLI (Recommended)

```bash
agy plugin install https://github.com/m8524769/antigravity-custom-wallpapers/tree/dist
```

### Option 2: Clone manually

- **Windows (PowerShell)**:
  ```powershell
  git clone --branch dist --depth 1 https://github.com/m8524769/antigravity-custom-wallpapers.git "$env:USERPROFILE\.gemini\config\plugins\custom-wallpapers"
  ```
- **macOS / Linux**:
  ```bash
  git clone --branch dist --depth 1 https://github.com/m8524769/antigravity-custom-wallpapers.git ~/.gemini/config/plugins/custom-wallpapers
  ```

### First-Time Setup

1. Open **Plugins** in Antigravity and make sure **Custom Wallpapers** is enabled (refresh or restart Antigravity once if it does not show up yet).
2. Open **`Wallpapers`** from the left sidebar or the chat **`+`** menu and import your first wallpaper.
3. Go to **Plugins > Custom Wallpapers** under **Themes** (or **Settings > Appearance > Preset**) and click **Apply** once for `Custom Wallpapers` (refresh or restart once if the theme card has not appeared yet). After that, wallpaper switches and feathering edits take effect immediately.

## Upgrading

Your wallpapers and presets are stored in `~/.gemini/antigravity/custom-wallpapers-data/`, so upgrading will not erase your library.

- **Installed via `agy` CLI**: Re-run the install command:
  ```bash
  agy plugin install https://github.com/m8524769/antigravity-custom-wallpapers/tree/dist
  ```
- **Installed via `git clone`**: Run inside `~/.gemini/config/plugins/custom-wallpapers`:
  ```bash
  git fetch --depth 1 origin dist
  git reset --hard origin/dist
  ```

## Development

Requires Node.js `>= 26.15.0` and `pnpm >= 12`.

```bash
pnpm install       # Install dependencies
pnpm check         # Format, lint, and type-check
pnpm build         # Build plugin bundle into ./dist
pnpm validate      # Validate ./dist with agy CLI
pnpm deploy:local  # Build and deploy to local plugins directory
```

## License

[MIT License](LICENSE)
