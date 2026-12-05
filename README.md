# Meeting Motion

[![Code checks](https://github.com/forva2025/meeting-motion/actions/workflows/check.yml/badge.svg)](https://github.com/forva2025/meeting-motion/actions/workflows/check.yml)
![Project status](https://img.shields.io/badge/status-prototype-f59e0b)
![Platform](https://img.shields.io/badge/platform-Windows-0078D4?logo=windows11&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-39-47848F?logo=electron&logoColor=white)
![AI provider](https://img.shields.io/badge/AI-Google%20Gemini-8E75B2?logo=googlegemini&logoColor=white)

Meeting Motion is a local-first Windows meeting copilot built with Electron and Google Gemini. It captures microphone and optional system audio, creates a running transcript, generates in-meeting response suggestions, and turns completed conversations into notes and follow-up material.

This is an independent clean-room reconstruction of the user-facing workflow observed in NoteMotion AI 2.0.5. It contains no NoteMotion source code, proprietary assets, credentials, or access to NoteMotion services.

> [!IMPORTANT]
> Meeting Motion is a prototype, not a production recording or compliance system. Get every participant's consent before recording, and verify the recording and screen-sharing rules that apply in your location and organization.

## What it does

| Area | Capabilities |
| --- | --- |
| Live capture | Microphone capture, optional Windows loopback/system audio, and 8-second audio chunks |
| Gemini transcription | Sends inline WebM/Opus audio to a configurable Gemini transcription model |
| Meeting copilot | Answer a question, draft what to say next, summarize, or answer a custom prompt |
| Meeting context | Add a brief and up to five TXT, Markdown, CSV, JSON, or HTML files |
| Screen context | Capture the active display and keep the image with the local meeting record |
| Private overlay | Resizable, always-on-top window with Electron content protection enabled |
| Follow-up | Generate Markdown sections for summary, decisions, action items, open questions, and email |
| History | Search local meetings, inspect transcripts, delete records, and export Markdown or JSON |
| Delivery tools | Copy, local text-to-speech, and optional humanized autotype through `nut-js` |
| Personalization | Dark/light/system theme, response style, language, voice, overlay size, and opacity |

## Requirements

- Windows 10 or Windows 11
- Node.js 22 and npm (the version used by CI)
- A microphone and/or a Windows audio source
- A [Gemini API key from Google AI Studio](https://aistudio.google.com/app/apikey)
- Internet access for Gemini transcription and response generation

The app can still create meetings and accept manual transcript lines without an API key. AI transcription, suggestions, and generated notes require Gemini.

## Quick start

```powershell
git clone https://github.com/forva2025/meeting-motion.git
cd meeting-motion
npm install
npm start
```

When the app opens:

1. Select **Settings**.
2. Paste your Gemini API key.
3. Keep the default endpoint and models, or enter models available to your Google project.
4. Select **Save Gemini settings**.
5. Open **Live meeting**, add an optional brief or context files, choose audio sources, and select **Start meeting**.

No API key is bundled or read from an environment variable. It must be entered in the app.

## Gemini configuration

The default connection is:

| Setting | Default | Purpose |
| --- | --- | --- |
| Gemini API base URL | `https://generativelanguage.googleapis.com/v1beta` | Google Gemini Developer API REST base |
| Chat model | `gemini-3.8-flash` | Responses, summaries, notes, and follow-up generation |
| Transcription model | `gemini-3.5-transcribe` | Inline-audio transcription |

Model access can vary by Google project, region, and API lifecycle. If Google returns a model-not-found or permission error, choose a compatible model available to your project. Both operations use the Gemini Interactions REST API, authenticate with `x-goog-api-key`, and do not require a provider SDK. Transcription sends inline Base64 audio in verbatim mode.

Existing app data created before the Gemini migration is moved to the Gemini endpoint and model defaults once. The former provider key is discarded during that migration, so an existing installation must save a Gemini API key in **Settings**. Later custom Gemini endpoint and model changes are preserved.

## Typical workflow

### 1. Prepare

Enter a title and a short brief containing the goal, participants, useful background, constraints, and terminology. Imported text files are included in Gemini prompts, up to five files and 120,000 characters per file when read.

### 2. Capture and transcribe

Meeting Motion mixes the selected microphone and system-audio tracks in the renderer. It records WebM/Opus chunks approximately every eight seconds and queues them for Gemini so requests remain ordered. Failed or unavailable capture falls back to manual transcript entry.

System audio uses Electron's display-media loopback capture. Windows or a conferencing app may ask the user to select or approve a screen/audio source.

### 3. Ask for help

The assistant prompt contains the meeting brief, imported text context, the last 80 transcript lines, response style, and the requested mode:

- **Answer** — answer the latest question directly.
- **Say next** — draft the exact next statement to say aloud.
- **Summarize** — summarize decisions and unresolved issues.
- **Ask anything** — answer a custom meeting-related request.

Automatic responses can generate an answer whenever a transcript line ends in a question mark.

### 4. Finish and export

Ending a meeting stops media tracks and asks Gemini to produce a structured Markdown follow-up when a transcript exists. Records can be searched, deleted, or exported as Markdown or JSON from **History**.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+Space` | Show or hide the private overlay |
| `Ctrl+Shift+Enter` | Generate an answer for the active meeting |
| `Ctrl+Shift+F` | Capture the display nearest the pointer |

Shortcuts are registered globally while Meeting Motion is running. Another application may already own one of these combinations.

## Architecture

```text
app/index.html + renderer.js
        │  sandboxed IPC through preload.cjs
        ▼
electron/main.cjs
   ├── local JSON state and exports
   ├── Gemini REST requests
   ├── display capture and media permissions
   ├── protected overlay window
   └── optional native autotype
```

| Path | Responsibility |
| --- | --- |
| `electron/main.cjs` | App lifecycle, windows, persistent state, Gemini adapter, capture, exports, shortcuts, and autotype |
| `electron/preload.cjs` | Narrow `contextBridge` API between sandboxed pages and the main process |
| `app/index.html` | Dashboard, live meeting, history, documents, and settings markup |
| `app/renderer.js` | UI state, audio recording, transcription queue, meeting flow, and browser speech synthesis |
| `app/overlay.html` / `app/overlay.js` | Always-on-top response overlay and overlay controls |
| `app/styles.css` / `app/overlay.css` | Dashboard and overlay presentation |
| `REVERSE_ENGINEERING_REPORT.md` | Clean-room evidence boundary, observed feature map, and reconstruction notes |

All renderer windows use context isolation, disabled Node integration, and Electron sandboxing. Privileged operations are exposed only through the preload bridge.

## Data, privacy, and security

- Meeting records are stored as `meeting-motion-state.json` under Electron's per-user `userData` directory.
- The Gemini API key is encrypted with Electron `safeStorage` when OS encryption is available. On systems where it is unavailable, the current fallback is only Base64 encoding; treat that as unprotected storage.
- Audio chunks are sent to Gemini for transcription.
- Briefs, imported text, and recent transcript lines are sent to Gemini when generating answers or notes.
- Screen captures are currently stored in the local meeting record. The current assistant prompt sends only the number of captures, not the captured pixels.
- Speech playback uses the operating system/browser speech-synthesis voices and does not call Gemini.
- Meeting data is not synced to a Meeting Motion server; Google processes content sent to the Gemini API under the terms of the configured Google project.

The overlay calls Electron's `setContentProtection(true)`. On supported Windows capture paths this can exclude the window, but no mechanism can guarantee invisibility from every recorder, remote-administration tool, camera, or administrator. Test the exact Zoom, Teams, Meet, OBS, or screen-sharing path before relying on it.

## Development

Install dependencies and start Electron:

```powershell
npm install
npm start
```

Run the same JavaScript syntax checks used by the status badge:

```powershell
npm run check
```

The `@nut-tree-fork/nut-js` dependency is optional. If it cannot be installed or loaded, **Autotype** copies the generated response to the clipboard instead of simulating keystrokes.

## Troubleshooting

### Gemini reports `401`, `403`, or an invalid API key

Create or copy a valid key in Google AI Studio, confirm the Gemini API is available to its project, then save the key again in **Settings**.

### Gemini reports that a model was not found

Model names and availability change over time. Replace the chat or transcription model in **Settings** with a compatible model enabled for your project.

### No system audio is transcribed

Confirm **System audio** is enabled, approve the display/audio chooser, and make sure the selected source is actually producing sound. Meeting Motion continues with microphone-only audio if system capture is dismissed.

### The overlay appears in a recording

Capture exclusion depends on Windows and the recorder's capture method. This is an operating-system limitation, not proof that content protection is disabled.

### Autotype only copies text

The optional native `nut-js` adapter was unavailable. Install dependencies on a supported Windows environment and restart the app, or paste the copied response manually.

## Current limitations

- The project is source-run and does not yet include a packaged installer or auto-updater.
- Transcription is chunked request/response, not Gemini Live API streaming, and does not assign reliable speakers.
- Captured screenshots are not yet provided as multimodal input to Gemini.
- Imported PDF and DOCX files are not parsed; only the listed text formats are supported.
- There is no cloud sync, calendar integration, hosted billing, translation pipeline, proprietary voice cloning, or virtual-microphone delivery.
- Local meeting records are not encrypted as a whole.
- There are syntax checks but no automated unit, integration, or end-to-end test suite yet.

## Clean-room scope

Meeting Motion recreates a general meeting-copilot workflow with newly written code, naming, and visual design. The reconstruction intentionally does not impersonate NoteMotion authentication, billing, accounts, or vendor services. See [REVERSE_ENGINEERING_REPORT.md](REVERSE_ENGINEERING_REPORT.md) for the observed feature map, provenance notes, evidence boundary, and known unknowns.
