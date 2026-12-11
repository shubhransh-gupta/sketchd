<div align="center">

# Sketch'd

### Draw. Save. Share. No account.

[![Live Demo](https://img.shields.io/badge/demo-live-6366f1?style=for-the-badge&logo=githubpages&logoColor=white)](https://sketchd.vercel.app/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge&logo=opensourceinitiative&logoColor=white)](LICENSE)
[![Stars](https://img.shields.io/github/stars/shubhransh-gupta/sketchd?style=for-the-badge&logo=github&color=6366f1)](https://github.com/shubhransh-gupta/sketchd/stargazers)
[![Open Source](https://img.shields.io/badge/open--source-❤️-f59e0b?style=for-the-badge)](https://github.com/shubhransh-gupta/sketchd)

[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev)
[![Vercel](https://img.shields.io/badge/Vercel-deployed-222?style=flat-square&logo=vercel&logoColor=white)](https://sketchd.vercel.app/)

<br />

**The Excalidraw alternative that needs zero accounts.**  
Open-source infinite canvas · no-login cloud save (48h / 7d) · live editable share links · portable `.sketchd.json` export.

<br />

[**Try it live →**](https://sketchd.vercel.app/) · [**Star on GitHub ⭐**](https://github.com/shubhransh-gupta/sketchd)

<br />

<img src="./public/og-image.svg" alt="Sketch'd preview" width="640" />

<br />

`#drawing-app` · `#whiteboard` · `#infinite-canvas` · `#excalidraw-alternative` · `#no-login` · `#opensource` · `#react` · `#typescript` · `#github-pages` · `#developer-tools` · `#diagramming` · `#pwa`

</div>

---

## Perfect for

> Product Hunt · Hacker News · Reddit · GitHub Trending · Dev Twitter

- **Founders** — architecture diagrams in seconds
- **Developers** — system design, API flows, RFC sketches  
- **Students** — whiteboarding without signups
- **Teams** — share a link, zero workspace setup
- **Privacy folks** — local-first, no account required

**If Excalidraw + GitHub had a baby with zero friction — that's Sketch'd.**

---

## Why Sketch'd?

| | |
|---|---|
| **Zero friction** | Open → draw. No login, no workspace, no onboarding |
| **Canvas-first** | Full-screen drawing surface with floating, minimal UI |
| **Developer-native** | ⌘K command palette, keyboard shortcuts, Vercel Blob + GitHub fallback |
| **Shareable** | Human-readable URLs (`/d/quiet-moon-42` view-only or `?mode=edit` editable) |
| **Private & temporary** | 48h or 7-day no-login retention with automatic daily cleanup |

```
  Open          Draw          Name & Save          Share (48h / 7d)
    │             │                │                     │
    ▼             ▼                ▼                     ▼
 Browser  →  Infinite canvas  →  Vercel Blob  →  View Only / Can Edit link
```

---

## Features

- **Tools** — Select, hand, shapes, arrows, freehand, text, and **image upload** (opens native file picker on tap; supports `.png`, `.jpg`, `.jpeg`, `.gif` up to `200 KB`)
- **Cross-device Cloud Save** — Powered by **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`) with optional **GitHub** (`GITHUB_TOKEN` / `GITHUB_REPO`) fallback
- **48h / 7d No-Login Retention** — Choose **48 hours** (default) or **7 days** when sharing; expired drawings are automatically purged via **Vercel Cron** (`/api/cleanup` in `vercel.json`)
- **Required Drawing Name** — Prompts for a drawing name before generating a share link
- **Editable & View-Only Share Links** — Toggle between **View Only** (`/d/:id`) and **Can Edit** (`/d/:id?mode=edit`) in the share dialog
- **Live Sync-on-Save** — Open tabs automatically poll `?since=` and reflect saves made by other collaborators
- **Portable `.sketchd.json` Export & Import** — Download and re-open drawings anytime without an account
- **Themes** — **Light & Dark mode** (Light mode by default)
- **Touchpad zoom** — Pinch to zoom, two-finger pan
- **Command palette** — `⌘K` / `Ctrl+K`
- **Clear all** — One tap with confirmation dialog
- **PWA-ready** — Installable from the browser
- **Mobile** — Bottom toolbar + touch gestures

---

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `V` | Select |
| `H` | Hand (pan) |
| `R` `D` `O` | Rectangle / diamond / ellipse |
| `A` `L` `P` | Arrow / line / draw |
| `T` `I` | Text / image |
| `⌘K` | Command palette |
| `⌘S` | Save |
| `⌘Z` / `⌘⇧Z` | Undo / redo |

---

## Quick start

```bash
git clone https://github.com/shubhransh-gupta/sketchd.git
cd sketchd
npm install
npm run dev
```

Open **http://localhost:5173**

### Cloud Storage & Retention

Local dev uses Vite middleware (`vite-plugin-api.ts`) with an in-memory fallback when no cloud credentials are set. For cloud persistence, configure either:

1. **Vercel Blob (Primary)** — Set `BLOB_READ_WRITE_TOKEN` (private store) for cross-device 48-hour / 7-day storage and daily automatic cleanup via `/api/cleanup` (configured in `vercel.json`, optionally protected by `CRON_SECRET`).
2. **GitHub (Fallback)** — Set `GITHUB_TOKEN` and `GITHUB_REPO` (see `.env.example` and [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)).

---

## Deploy

**Live:** [sketchd.vercel.app](https://sketchd.vercel.app/)

Pushes to `main` auto-deploy via GitHub Actions. See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for details.

---

## Stack

```
React 19 · TypeScript · Vite · Canvas 2D · Vercel Blob · Vercel Serverless
```

```
api/
├── cleanup.ts    Vercel Cron expired-blob cleanup
├── health.ts     Storage & retention health check
├── save.ts       48h / 7d drawing persistence
├── drawings/     Conditional GET (?since=) & 410 expiry
└── lib/          Vercel Blob + GitHub + memory storage
src/
├── components/   TopBar, Toolbar, ShareDialog, Canvas, …
├── lib/          Canvas engine, storage, image upload & validation
├── context/      Drawing (live sync) + light/dark theme state
└── pages/        Editor, viewer, 404
```

---

## Contributing

PRs welcome → [CONTRIBUTING.md](./CONTRIBUTING.md)

---

## Roadmap

- [x] Touchpad zoom & pan
- [x] Text tool
- [x] Image upload (`.png`, `.jpg`, `.jpeg`, `.gif` ≤ 200 KB)
- [x] Clear all with confirm
- [x] 48h / 7d cloud save & editable share links
- [x] Live sync-on-save across tabs
- [x] Portable `.sketchd.json` export & import
- [ ] Export PNG / SVG

---

<div align="center">

**No login. No signup. Just draw.**

<br />

Created with ❤️ by **[Shubhransh Gupta](https://github.com/shubhransh-gupta)**

<br />

[![Star this repo](https://img.shields.io/github/stars/shubhransh-gupta/sketchd?style=social&label=Star%20Sketch'd)](https://github.com/shubhransh-gupta/sketchd/stargazers)

<br />

Released under the [MIT License](LICENSE) · Copyright © 2026 Shubhransh Gupta

</div>
