const { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeTheme, safeStorage, screen, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

let dashboardWindow
let overlayWindow
let currentOverlay = {}
let autotypeJob

const defaults = {
  settings: {
    theme: 'dark', providerBaseUrl: 'https://api.openai.com/v1', chatModel: 'gpt-4.1-mini',
    transcriptionModel: 'whisper-1', automaticResponses: false, includeMic: true,
    includeSystemAudio: true, overlayOpacity: 0.96, overlayWidth: 760, overlayHeight: 420,
    voiceName: '', responseStyle: 'concise', language: 'English',
  },
  meetings: [],
  apiKeyEncrypted: '',
}

const statePath = () => path.join(app.getPath('userData'), 'meeting-motion-state.json')
const clone = (value) => JSON.parse(JSON.stringify(value))

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath(), 'utf8'))
    return {
      ...clone(defaults), ...parsed,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      meetings: Array.isArray(parsed.meetings) ? parsed.meetings : [],
    }
  } catch { return clone(defaults) }
}

function writeState(next) {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true })
  const temp = `${statePath()}.tmp`
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), 'utf8')
  fs.renameSync(temp, statePath())
  return next
}

function publicState() {
  const state = loadState()
  return { ...state, apiKeyEncrypted: undefined, hasApiKey: Boolean(state.apiKeyEncrypted) }
}

function apiKey() {
  const value = loadState().apiKeyEncrypted
  if (!value) return ''
  try {
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(value, 'base64'))
      : Buffer.from(value, 'base64').toString('utf8')
  } catch { return '' }
}

function providerUrl(route) {
  const base = loadState().settings.providerBaseUrl.trim().replace(/\/+$/, '')
  if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)) {
    throw new Error('Provider URL must use HTTPS, except for localhost development.')
  }
  return `${base}/${route.replace(/^\/+/, '')}`
}

async function providerFetch(route, init = {}) {
  const key = apiKey()
  if (!key) throw new Error('Add a provider API key in Settings first.')
  const response = await fetch(providerUrl(route), {
    ...init,
    headers: { authorization: `Bearer ${key}`, ...(init.headers || {}) },
  })
  if (!response.ok) {
    const details = await response.text().catch(() => '')
    throw new Error(`Provider request failed (${response.status}): ${details.slice(0, 240)}`)
  }
  return response
}

function createDashboard() {
  dashboardWindow = new BrowserWindow({
    width: 1380, height: 880, minWidth: 1050, minHeight: 680,
    backgroundColor: '#090b12', title: 'Meeting Motion',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  dashboardWindow.loadFile(path.join(__dirname, '..', 'app', 'index.html'))
  dashboardWindow.on('closed', () => { dashboardWindow = undefined })
}

function createOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow
  const settings = loadState().settings
  const display = screen.getPrimaryDisplay().workArea
  const width = Math.min(settings.overlayWidth, display.width - 40)
  const height = Math.min(settings.overlayHeight, display.height - 40)
  overlayWindow = new BrowserWindow({
    width, height, x: display.x + Math.round((display.width - width) / 2), y: display.y + 22,
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true,
    show: false, hasShadow: true, focusable: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  overlayWindow.setContentProtection(true)
  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.setOpacity(settings.overlayOpacity)
  overlayWindow.loadFile(path.join(__dirname, '..', 'app', 'overlay.html'))
  overlayWindow.on('closed', () => { overlayWindow = undefined })
  overlayWindow.webContents.on('did-finish-load', () => overlayWindow.webContents.send('overlay:state', currentOverlay))
  return overlayWindow
}

function emit(channel, payload) {
  for (const window of [dashboardWindow, overlayWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

function meetingPrompt({ meeting, mode, question }) {
  const transcript = (meeting.transcript || []).slice(-80).map((line) => `${line.speaker || 'Speaker'}: ${line.text}`).join('\n')
  const documents = (meeting.documents || []).map((doc) => `${doc.name}:\n${doc.text || ''}`).join('\n\n').slice(0, 30000)
  const screenshots = (meeting.screenshots || []).length
  const instruction = {
    answer: 'Answer the latest question directly.',
    next: 'Draft the exact next thing the user should say aloud.',
    summary: 'Summarize the conversation so far with decisions and open issues.',
    ask: `Answer the user request: ${question || ''}`,
  }[mode] || 'Help the user respond.'
  return `You are a real-time meeting copilot. Be ${loadState().settings.responseStyle}, factual, and useful. ${instruction}\n\nMeeting brief:\n${meeting.brief || '(none)'}\n\nAttached context:\n${documents || '(none)'}\n\nThere are ${screenshots} captured screen images available to the user.\n\nRecent transcript:\n${transcript || '(empty)'}`
}

async function chatCompletion(messages, temperature = 0.35) {
  const settings = loadState().settings
  const response = await providerFetch('chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: settings.chatModel, messages, temperature }),
  })
  const payload = await response.json()
  const text = payload?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('Provider returned no response text.')
  return text.trim()
}

function meetingMarkdown(meeting) {
  const transcript = (meeting.transcript || []).map((line) => `- **${line.speaker || 'Speaker'}:** ${line.text}`).join('\n')
  return `# ${meeting.title}\n\n${meeting.brief || ''}\n\n## Notes\n\n${meeting.notes || ''}\n\n## Transcript\n\n${transcript}\n`
}

function registerIpc() {
  ipcMain.handle('state:load', () => publicState())
  ipcMain.handle('state:save-settings', (_event, settings) => {
    const state = loadState()
    state.settings = { ...state.settings, ...settings }
    nativeTheme.themeSource = state.settings.theme === 'system' ? 'system' : state.settings.theme
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setOpacity(Math.max(0.75, Math.min(1, Number(state.settings.overlayOpacity) || 0.96)))
      overlayWindow.setSize(Math.max(520, Number(state.settings.overlayWidth) || 760), Math.max(220, Number(state.settings.overlayHeight) || 420), true)
    }
    writeState(state)
    return publicState()
  })
  ipcMain.handle('state:save-api-key', (_event, key) => {
    const state = loadState()
    const value = String(key || '').trim()
    state.apiKeyEncrypted = value
      ? (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value) : Buffer.from(value, 'utf8')).toString('base64')
      : ''
    writeState(state)
    return { hasApiKey: Boolean(value), protectedByOs: safeStorage.isEncryptionAvailable() }
  })
  ipcMain.handle('meeting:create', (_event, input) => {
    const state = loadState()
    const meeting = {
      id: crypto.randomUUID(), title: input.title || `Meeting ${new Date().toLocaleString()}`,
      brief: input.brief || '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      status: 'active', transcript: [], documents: input.documents || [], screenshots: [], suggestions: [], notes: '',
    }
    state.meetings.unshift(meeting); writeState(state); return meeting
  })
  ipcMain.handle('meeting:update', (_event, meeting) => {
    const state = loadState(); const index = state.meetings.findIndex((item) => item.id === meeting.id)
    if (index < 0) throw new Error('Meeting not found.')
    state.meetings[index] = { ...state.meetings[index], ...meeting, updatedAt: new Date().toISOString() }
    writeState(state); return state.meetings[index]
  })
  ipcMain.handle('meeting:remove', (_event, id) => {
    const state = loadState(); state.meetings = state.meetings.filter((item) => item.id !== id); writeState(state); return publicState()
  })
  ipcMain.handle('meeting:export', async (_event, { id, format }) => {
    const meeting = loadState().meetings.find((item) => item.id === id)
    if (!meeting) throw new Error('Meeting not found.')
    const extension = format === 'json' ? 'json' : 'md'
    const result = await dialog.showSaveDialog({ defaultPath: `${meeting.title.replace(/[^\w.-]+/g, '-')}.${extension}` })
    if (result.canceled || !result.filePath) return { canceled: true }
    fs.writeFileSync(result.filePath, extension === 'json' ? JSON.stringify(meeting, null, 2) : meetingMarkdown(meeting), 'utf8')
    return { canceled: false, path: result.filePath }
  })
  ipcMain.handle('context:import-files', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Text context', extensions: ['txt', 'md', 'csv', 'json', 'html'] }] })
    if (result.canceled) return []
    return result.filePaths.slice(0, 5).map((filePath) => ({ name: path.basename(filePath), text: fs.readFileSync(filePath, 'utf8').slice(0, 120000) }))
  })
  ipcMain.handle('context:capture-screen', async () => {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.min(1600, display.size.width), height: Math.round(Math.min(1600, display.size.width) * display.size.height / display.size.width) } })
    const source = sources.find((item) => item.display_id === String(display.id)) || sources[0]
    if (!source) throw new Error('No display source is available.')
    return { id: crypto.randomUUID(), capturedAt: new Date().toISOString(), dataUrl: source.thumbnail.toDataURL(), width: source.thumbnail.getSize().width, height: source.thumbnail.getSize().height }
  })
  ipcMain.handle('ai:ask', async (_event, payload) => {
    const text = await chatCompletion([{ role: 'user', content: meetingPrompt(payload) }])
    return { id: crypto.randomUUID(), mode: payload.mode, text, createdAt: new Date().toISOString() }
  })
  ipcMain.handle('ai:notes', async (_event, { meeting }) => {
    const prompt = `${meetingPrompt({ meeting, mode: 'summary' })}\n\nReturn Markdown with sections: Summary, Decisions, Action items, Open questions, Follow-up email.`
    return chatCompletion([{ role: 'user', content: prompt }], 0.2)
  })
  ipcMain.handle('ai:transcribe', async (_event, { base64, mimeType }) => {
    const settings = loadState().settings
    const bytes = Buffer.from(base64, 'base64')
    const form = new FormData()
    form.set('model', settings.transcriptionModel)
    form.set('file', new Blob([bytes], { type: mimeType || 'audio/webm' }), 'meeting.webm')
    const response = await providerFetch('audio/transcriptions', { method: 'POST', body: form })
    const payload = await response.json()
    return { text: String(payload.text || '').trim() }
  })
  ipcMain.handle('overlay:show', (_event, payload) => {
    currentOverlay = { ...currentOverlay, ...payload }; const window = createOverlay(); window.showInactive(); window.webContents.send('overlay:state', currentOverlay)
    return { visible: true, protected: true }
  })
  ipcMain.handle('overlay:hide', () => { overlayWindow?.hide(); return { visible: false } })
  ipcMain.handle('overlay:update', (_event, payload) => { currentOverlay = { ...currentOverlay, ...payload }; overlayWindow?.webContents.send('overlay:state', currentOverlay); return currentOverlay })
  ipcMain.handle('overlay:action', (_event, action) => { dashboardWindow?.webContents.send('overlay:action', { action }); return { sent: true } })
  ipcMain.handle('autotype:start', async (_event, payload) => startAutotype(payload))
  ipcMain.handle('autotype:pause', () => { if (autotypeJob) autotypeJob.paused = true; return autotypeJob })
  ipcMain.handle('autotype:resume', () => { if (autotypeJob) autotypeJob.paused = false; return autotypeJob })
  ipcMain.handle('autotype:cancel', () => { if (autotypeJob) autotypeJob.cancelled = true; return autotypeJob })
}

async function startAutotype({ text, countdown = 3, minDelay = 25, maxDelay = 85 }) {
  if (autotypeJob && autotypeJob.state === 'typing') throw new Error('Autotype is already running.')
  autotypeJob = { id: crypto.randomUUID(), state: 'countdown', countdown, paused: false, cancelled: false, typed: 0, total: text.length }
  emit('autotype:state', autotypeJob)
  for (let remaining = countdown; remaining > 0; remaining--) {
    if (autotypeJob.cancelled) return { ...autotypeJob, state: 'cancelled' }
    autotypeJob.countdown = remaining; emit('autotype:state', autotypeJob); await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  dashboardWindow?.hide(); overlayWindow?.hide(); await new Promise((resolve) => setTimeout(resolve, 350))
  let keyboard
  try { ({ keyboard } = await import('@nut-tree-fork/nut-js')) } catch {
    clipboard.writeText(text); autotypeJob.state = 'clipboard'; emit('autotype:state', autotypeJob); return { ...autotypeJob, message: 'Native typing adapter unavailable; text copied to clipboard.' }
  }
  autotypeJob.state = 'typing'; emit('autotype:state', autotypeJob)
  for (const character of text) {
    while (autotypeJob.paused && !autotypeJob.cancelled) await new Promise((resolve) => setTimeout(resolve, 80))
    if (autotypeJob.cancelled) break
    await keyboard.type(character); autotypeJob.typed += 1; emit('autotype:state', autotypeJob)
    const punctuation = /[,.!?;:]/.test(character) ? 140 : 0
    await new Promise((resolve) => setTimeout(resolve, minDelay + Math.random() * (maxDelay - minDelay) + punctuation))
  }
  autotypeJob.state = autotypeJob.cancelled ? 'cancelled' : 'complete'; emit('autotype:state', autotypeJob); return autotypeJob
}

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    const window = createOverlay(); if (window.isVisible()) window.hide(); else window.showInactive()
  })
  globalShortcut.register('CommandOrControl+Shift+Enter', () => emit('shortcut:action', { action: 'assist' }))
  globalShortcut.register('CommandOrControl+Shift+F', () => emit('shortcut:action', { action: 'capture' }))
}

function configureMediaPermissions() {
  const trusted = (contents) => {
    try { return new URL(contents.getURL()).protocol === 'file:' } catch { return false }
  }
  session.defaultSession.setPermissionCheckHandler((contents, permission) => trusted(contents) && ['media', 'display-capture'].includes(permission))
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(trusted(contents) && ['media', 'display-capture'].includes(permission)))
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!String(request.frame?.url || '').startsWith('file:')) return callback({})
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    const source = sources.find((item) => item.display_id === String(display.id)) || sources[0]
    callback(source ? { video: source, ...(request.audioRequested ? { audio: 'loopback' } : {}) } : {})
  })
}

app.whenReady().then(() => { configureMediaPermissions(); registerIpc(); createDashboard(); createOverlay(); registerShortcuts() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (!dashboardWindow) createDashboard() })
app.on('will-quit', () => globalShortcut.unregisterAll())
