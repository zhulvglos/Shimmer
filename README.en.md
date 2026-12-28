# Shimmer 闪念

**A local-first sticky notes app for Windows. Capture a thought in seconds, keep your data in a folder you choose.**

[中文说明](README.md)

> Note: the app interface is currently in Chinese. An English interface is not available yet.

Shimmer lives at the edge of your desktop. Expand the edge bar, jot down a to-do, check it off, and tuck it away. Notes are stored in a folder you choose — no account needed to get started.

## Features

- **Sticky notes** — quick thoughts and to-dos with checklists, reminders, tags, search, and a recycle bin.
- **Notes** — longer-form content with rich text, pasted images, tags, and favorites.
- **Desktop interaction** — edge bar, floating notes, always-on-top window, and global Windows shortcuts (e.g. `Ctrl + Alt + F` for search, `Ctrl + Alt + R` to start recording).
- **Recording & AI** — record, play back, and transcribe with your own online speech service; live captions, summaries, and AI tag suggestions with your own model API.
- **Interest news** — pick from seven categories (AI, models, open source, finance, markets, politics, design) and only see what you care about.

## Download

Download the latest Windows x64 installer (`.msi`) from [Releases](https://github.com/zhulvglos/Shimmer/releases/latest). Windows 11 x64 is recommended; Windows 10 has not been separately verified. The installer is currently unsigned, so Windows SmartScreen may show a warning — please make sure the file comes from this repository. If the installer offers to download the ~3.1 GB Whisper model, you can skip it.

## Getting started

1. Open Shimmer from the Start menu, choose local storage, and create a data folder (any drive works).
2. Add a note from the notes page; content saves automatically.
3. Local notes work fully offline, no login required.

## Transcription & AI

- **Online transcription** — configure your own Tencent Cloud or Doubao speech service in Settings. Live captions run on Tencent Cloud.
- **Summaries & tags** — configure your own LLM API (e.g. Volcano Ark, Tencent Cloud) separately in Settings.
- **Local Whisper** — the model can be downloaded, but offline transcription is not integrated yet.

## Data & sync

- Notes live in `shimmer.json` in your chosen folder; recordings in `recordings/`. Markdown import/export and full backups are supported.
- Sync between two PCs via your own Nutstore (WebDAV) account, including recordings.
- Phone web sync (beta) — view and edit note text on your phone; images show as placeholders and recordings are not synced to phone yet.

## About the author

I'm not a programmer. I studied architecture and later moved into AI product management. Shimmer is a tool I built for myself with AI assistance, piece by piece. I wanted something that sits at the edge of my desktop, catches a passing thought, and gets out of the way. I still use it every day for exactly that.

The name 闪念 (Shǎnniàn) means a thought that flashes by — catch it before it's gone. Shimmer is that flash of light. The logo is my own drawing: an N-shaped Möbius ring hiding an S curve and the hook of the character 闪.

If it fits your workflow, give it a try. Issues and ideas are welcome, and a Star means a lot.

## Development

Requires Node.js 22, Rust stable, Python 3, and the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm ci
npm run icons
npm run tauri dev
```

## License

[MIT](LICENSE)
