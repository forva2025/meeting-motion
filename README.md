# Meeting Motion — clean-room NoteMotion-style clone

This is an independently written Electron application that recreates the user-facing meeting-copilot workflow observed in NoteMotion AI 2.0.5. It does **not** include NoteMotion source code, assets, credentials, or service access.

## Included

- Windows desktop dashboard and protected always-on-top overlay
- Microphone and optional system-audio capture
- Chunked transcription through an OpenAI-compatible `/audio/transcriptions` endpoint
- Four response modes: Answer, Say next, Summarize, and Ask anything
- Meeting briefs, imported text context, screenshots, and transcript context
- Automatic responses, meeting notes, decisions, action items, and follow-up email
- Searchable local meeting history, Markdown/JSON export, and record deletion
- Humanized typing with countdown/pause/cancel when optional `nut-js` is available; clipboard fallback otherwise
- Local speech-synthesis playback and configurable voice
- Theme, overlay opacity/size, keyboard shortcuts, provider URL/model settings
- API keys protected with Electron `safeStorage` when the OS supports it

## Run

```powershell
npm install
npm start
```

Open Settings and provide an OpenAI-compatible base URL, chat model, transcription model, and API key. The default base URL is `https://api.openai.com/v1`; no key is bundled.

## Keyboard shortcuts

- `Ctrl+Shift+Space`: show/hide private overlay
- `Ctrl+Shift+Enter`: request an answer
- `Ctrl+Shift+F`: capture the active display

## Privacy and limits

The overlay calls Electron's `setContentProtection(true)`, which maps to supported Windows capture-exclusion controls. No operating-system mechanism can guarantee invisibility from every recorder, remote-management agent, camera, or administrator tool. Test the exact screen-sharing path before relying on it.

Audio, transcript/context, screenshots, and prompts are sent only when a configured provider operation needs them. Meeting records remain in Electron's local `userData` directory. This prototype has no billing, subscription, or vendor account dependency.

PDF/DOCX binary parsing, calendar sync, hosted billing, cloud account sync, proprietary voice cloning, and translation require separate service adapters and are intentionally not impersonated.
