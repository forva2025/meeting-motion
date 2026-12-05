# NoteMotion AI 2.0.5 — static reconstruction report

Date: 2026-12-05  
Target: official Windows x64 release linked from `https://notemotion.ai/download`

## Target identity

| Item | Observation |
|---|---|
| Release asset | `NoteMotion-AI-2.0.5-x64.exe` |
| Size | 158,552,039 bytes |
| SHA-256 | `50cc44d455cae8d6e83561bae061588fb2da60c6589c356950e64dcee6fdf079` |
| GitHub-published SHA-256 | Same digest |
| File version | 2.0.5 |
| Installer signature | No Windows Authenticode signature observed |
| Package | Electron application in a 7z/NSIS-style installer |
| Application archive | `resources/app.asar`, 186,466,012 bytes |

The installer was downloaded but not installed. The package was unpacked statically. The application was not authenticated to NoteMotion services and no private account data was accessed.

## Evidence boundary

The requested REA skill was followed. The REA MCP server was absent, and the documented CLI fallback could not complete because the host sandbox denied Node path resolution beneath the user-profile parent and the registry transfer repeatedly reset. Therefore, this report contains **ordinary static observations**, not REA Evidence IDs. Claims below are deliberately labeled as observed or inferred.

## Observed desktop architecture

- Electron main process: `electron/main.cjs`
- Sandboxed renderer bridges: `electron/preload.cjs`, `rec-preload.cjs`, `snip-preload.cjs`
- Renderer surfaces: dashboard, landing, overlay, and screen-snip pages
- Native helpers/resources:
  - `resources/voice-helper/notemotion-audio-helper.exe`
  - bundled VB-CABLE driver archive
  - Electron elevation helper
  - `@nut-tree-fork/nut-js` native Windows automation modules
  - Tesseract.js worker, English model, and WebAssembly cores
- Auto-update provider: GitHub repository `NoteflowAInotion/notemotionreleases`
- Production API host declared by the main process: `api.notemotion.ai`
- Legacy names and compatibility headers: `NoteFlow AI`, `MeetCue`, `x-noteflow-device`, and `x-meetcue-device`
- Custom protocol: `notemotion://auth/callback`

## Observed feature map

| Subsystem | Static observation | Reconstruction |
|---|---|---|
| Private overlay | Transparent always-on-top Electron window; capture protection; compatibility check; resizable opacity/position | Implemented with `setContentProtection`, always-on-top window, opacity and size settings |
| Global controls | `Ctrl+Shift+Space`, `Ctrl+Shift+Enter`, `Ctrl+Shift+F` | Implemented |
| Audio capture | Media permission handlers; microphone plus Windows loopback system audio | Implemented with combined media tracks and chunked recording |
| Live transcription | Transcript broadcast IPC and WebSocket-capable API policy | Implemented through an OpenAI-compatible transcription adapter |
| AI copilot | Assistant routes and modes exposed in the shipped UI | Implemented: Answer, Say next, Summarize, Ask anything |
| Automatic responses | Product UI and settings expose automatic suggestions | Implemented for question-ending transcript lines |
| Brief/documents | Meeting documents API and local context UI | Implemented for up to five text/Markdown/CSV/JSON/HTML files |
| Screen context | Full-display snapshot, region selection, recording toolbar, OCR assets | Full-display snapshot implemented; region recording and OCR are extension points |
| Humanized autotype | Native `nut-js` typing, countdown, pause, resume, cancel | Implemented with optional `nut-js`; clipboard fallback |
| Notes/follow-up | Meeting notes and action-item routes | Implemented as Markdown Summary, Decisions, Action items, Open questions, Follow-up email |
| History | Meeting CRUD, snapshots, 7/90-day marketing tiers | Searchable local history implemented without vendor retention limits |
| Voice output | Voice-delivery bridge, protected audio helper, VB-CABLE, Cartesia voice/custom-voice endpoints | Local speech synthesis implemented; proprietary cloning and virtual-mic delivery not impersonated |
| Authentication | Google desktop PKCE-like start/status/exchange/cancel flow and secure cookies | Replaced by a local provider-key configuration; no vendor impersonation |
| Billing | Checkout, quotes, payments, balance/summary endpoints | Not cloned; clean-room app is local and has no billing dependency |
| Calendar | Google Calendar connect/status/events endpoints | Adapter boundary only; no third-party account connection performed |
| Support/admin | Feedback, support conversations, admin identity routes | Not cloned; these are vendor operations, not core meeting behavior |
| Updates | `electron-updater` and GitHub release metadata | Source project can add its own updater after choosing a distribution channel |

## Observed API surface

Static bundle strings identify route families for:

- desktop Google authentication;
- meetings, latest snapshot, meeting documents, meeting notes, and action items;
- assistant generation and capabilities;
- billing overview, summary, quotes, checkout, and payments;
- calendar connection, status, and events;
- Cartesia voices, previews, and custom voices;
- analytics, profile, feedback, support conversations, and admin identity.

The main process permits only exact supported API/WebSocket origins and attaches a stable device hash under current and legacy header names. It also rewrites cookie attributes for the packaged `file://` renderer boundary. These are static code observations; no production request was made to establish server response schemas or runtime behavior.

## Provenance finding

The current v2.0.5 asset is published from `NoteflowAInotion/notemotionreleases` and attributed on GitHub to `Briankimp`. The website's older changelog links releases to `Briankimp/Cluely`. The package itself contains migration compatibility for earlier `MeetCue` and `NoteFlow AI` names. This establishes a visible lineage/provenance relationship, but static names alone do not establish legal ownership or exact source history.

## Unknowns and limitations

- Production API request/response schemas were not dynamically recorded.
- Authentication, billing, calendar, and account retention behavior were not exercised.
- The native audio helper was inventoried but not decompiled or executed.
- Screen-capture exclusion was not tested against Zoom, Teams, Meet, OBS, or every Windows capture mode.
- Voice cloning and the 1,000+ voice catalog depend on a vendor service and were not replicated.
- The website advertises translation as coming soon; it was not treated as a shipped feature.
- Runtime verification of this reconstruction was limited by the host sandbox blocking Electron's postinstall path. All JavaScript entry points parse successfully.

## Clean-room design choices

The reconstruction intentionally uses newly written names, layout, and code. It does not ship NoteMotion branding, icons, proprietary assets, service credentials, or copied bundle code. The provider layer is OpenAI-compatible and user-configured. Local data is stored in Electron's `userData` directory, and API keys use OS-backed `safeStorage` when available.
