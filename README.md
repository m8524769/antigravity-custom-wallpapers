# Antigravity Custom Wallpapers

English | [简体中文](README.zh-CN.md)

A lightweight, visual custom wallpaper plugin for Google Antigravity. Built purely on official plugin APIs for Windows, macOS, and Linux with one-command `agy` CLI install—no app patching, no local build, and no AI credits spent—based on Antigravity's Default Light/Dark themes and syntax highlighting.

## Features

- **Visual Local Library & Batch Import**: Open the built-in **`Wallpapers`** gallery to click or drag-and-drop one or multiple local images (`PNG / JPG / WebP / AVIF`). Images are automatically cropped to 16:9 with drag-to-reposition framing, switchable in one click, and easy to remove anytime.
- **Live Feathering & Frosted-Blur Tuner**: Keeps outer artwork sharp while smoothly fading and softly blurring the central reading column so text stays legible. Tune Light and Dark parameters independently with live multi-layout chat preview (standard / narrow / wide), live WCAG contrast check, and custom presets.
- **Independent Light & Dark Pairing**: Pick different wallpapers for Light and Dark modes freely, or assign the same image to both in one click.
- **Optional New-Chat Rotation**: Off by default; turn it on to automatically switch wallpapers whenever you start a new conversation.
- **Zero App Patching & Safe Upgrades**: Based on Antigravity's Default Light/Dark themes and code highlighting, needs no extra software, stays intact across Antigravity updates, and stores your wallpapers and presets outside the plugin folder so updating or reinstalling never loses your library.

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

Requires Node.js and pnpm (see `.node-version` and `package.json` for exact versions).

```bash
pnpm install       # Install dependencies
pnpm check         # Format, lint, and type-check
pnpm build         # Build plugin bundle into ./dist
pnpm validate      # Validate ./dist with agy CLI
pnpm deploy:local  # Build and deploy to local plugins directory
```

## License

[MIT License](LICENSE)
