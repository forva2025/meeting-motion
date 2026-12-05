const api = window.meetingMotion
const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]
let appState
let activeMeeting
let pendingDocuments = []
let responseMode = 'answer'
let currentAnswer = ''
let meetingStartedAt = 0
let timerId
let mediaRecorder
let mediaStreams = []
let audioContext
let recorderTimer
let recorderStopPromise = Promise.resolve()
let recordingActive = false
let pendingTranscriptions = 0
let transcriptionQueue = Promise.resolve()
const TRANSCRIPTION_CHUNK_MS = 30000

function toast(message, error = false) {
  const element = $('#toast'); element.textContent = message; element.className = `toast show${error ? ' error' : ''}`
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { element.className = 'toast' }, 3600)
}

function formatDuration(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60); const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function applyTheme(theme) {
  const light = theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
  document.body.classList.toggle('light', light)
}

function go(view) {
  $$('.view').forEach((item) => item.classList.toggle('active', item.id === `view-${view}`))
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.view === view))
  const titles = { home: 'Ready for your next meeting', live: activeMeeting ? activeMeeting.title : 'Start a live meeting', history: 'Meeting history', documents: 'Context library', settings: 'Settings' }
  $('#page-title').textContent = titles[view]
  if (view === 'history') renderHistory()
  if (view === 'documents') renderDocuments()
}

function providerStatus() {
  $('#provider-status').textContent = appState.hasApiKey ? `${appState.settings.chatModel} connected` : 'Gemini not configured'
  $('#provider-status').classList.toggle('success', appState.hasApiKey)
  $('#key-status').textContent = appState.hasApiKey ? 'A protected key is saved.' : 'No key saved.'
}

function meetingCard(meeting) {
  const element = document.createElement('article'); element.className = 'meeting-item'; element.dataset.id = meeting.id
  element.innerHTML = `<div><h3>${escapeHtml(meeting.title)}</h3><div class="meeting-meta"><span>${new Date(meeting.createdAt).toLocaleString()}</span><span>${meeting.transcript?.length || 0} transcript lines</span><span>${meeting.status || 'saved'}</span></div></div><span>›</span>`
  element.addEventListener('click', () => showMeetingDetail(meeting.id)); return element
}

function renderRecent() {
  const list = $('#recent-list'); list.innerHTML = ''
  const meetings = appState.meetings.slice(0, 4)
  if (!meetings.length) { list.className = 'meeting-list empty-state'; list.textContent = 'No meetings yet.'; return }
  list.className = 'meeting-list'; meetings.forEach((meeting) => list.append(meetingCard(meeting)))
}

function renderHistory() {
  const query = $('#history-search').value.trim().toLowerCase(); const list = $('#history-list'); list.innerHTML = ''
  const meetings = appState.meetings.filter((meeting) => `${meeting.title} ${meeting.brief} ${(meeting.transcript || []).map((line) => line.text).join(' ')}`.toLowerCase().includes(query))
  if (!meetings.length) { list.className = 'meeting-list empty-state'; list.textContent = 'No matching meetings.'; return }
  list.className = 'meeting-list'; meetings.forEach((meeting) => list.append(meetingCard(meeting)))
}

function showMeetingDetail(id) {
  const meeting = appState.meetings.find((item) => item.id === id); if (!meeting) return
  go('history'); const detail = $('#meeting-detail'); detail.classList.remove('hidden')
  detail.innerHTML = `<p class="eyebrow">MEETING DETAIL</p><h2>${escapeHtml(meeting.title)}</h2><p class="muted">${new Date(meeting.createdAt).toLocaleString()}</p><div class="detail-actions"><button class="secondary" data-action="markdown">Export Markdown</button><button class="secondary" data-action="json">Export JSON</button><button class="danger" data-action="delete">Delete</button></div><h3>Brief</h3><p>${escapeHtml(meeting.brief || 'No brief.')}</p><h3>Notes and follow-up</h3><pre>${escapeHtml(meeting.notes || 'No generated notes.')}</pre><h3>Transcript</h3><pre>${escapeHtml((meeting.transcript || []).map((line) => `${line.speaker || 'Speaker'}: ${line.text}`).join('\n') || 'No transcript.')}</pre>`
  detail.querySelector('[data-action="markdown"]').onclick = () => api.meetings.export(id, 'markdown')
  detail.querySelector('[data-action="json"]').onclick = () => api.meetings.export(id, 'json')
  detail.querySelector('[data-action="delete"]').onclick = async () => {
    if (!confirm(`Delete “${meeting.title}” from local history?`)) return
    appState = await api.meetings.remove(id); detail.classList.add('hidden'); renderHistory(); renderRecent(); toast('Meeting deleted.')
  }
}

function renderDocuments() {
  const library = $('#document-library'); library.innerHTML = ''
  const docs = new Map()
  appState.meetings.flatMap((meeting) => meeting.documents || []).forEach((doc) => docs.set(`${doc.name}:${doc.text?.length}`, doc))
  if (!docs.size) { library.className = 'document-grid empty-state'; library.textContent = 'No imported documents yet.'; return }
  library.className = 'document-grid'; docs.forEach((doc) => {
    const card = document.createElement('article'); card.className = 'document-card'; card.innerHTML = `<p class="eyebrow">TEXT CONTEXT</p><h3>${escapeHtml(doc.name)}</h3><p class="muted">${(doc.text || '').length.toLocaleString()} characters</p>`; library.append(card)
  })
}

function escapeHtml(value) { const node = document.createElement('div'); node.textContent = String(value || ''); return node.innerHTML }

function renderTranscript() {
  const container = $('#transcript'); container.innerHTML = ''
  if (!activeMeeting?.transcript?.length) { container.innerHTML = '<div class="empty-state">Transcript lines will appear here. You can also add a line manually.</div>'; return }
  activeMeeting.transcript.forEach((line) => {
    const row = document.createElement('div'); row.className = 'transcript-line'; row.innerHTML = `<span class="speaker">${escapeHtml(line.speaker || 'Speaker')}</span><p>${escapeHtml(line.text)}</p>`; container.append(row)
  }); container.scrollTop = container.scrollHeight
  api.overlay.update({ lines: activeMeeting.transcript.slice(-5) })
}

async function addTranscript(text, speaker = 'Speaker') {
  text = String(text || '').trim(); if (!text || !activeMeeting) return
  activeMeeting.transcript.push({ id: crypto.randomUUID(), speaker, text, at: new Date().toISOString() })
  activeMeeting = await api.meetings.update(activeMeeting); syncMeeting(); renderTranscript()
  if ($('#auto-responses').checked && /[?？]\s*$/.test(text)) await generateAnswer('answer')
}

function syncMeeting() {
  const index = appState.meetings.findIndex((item) => item.id === activeMeeting.id)
  if (index >= 0) appState.meetings[index] = activeMeeting; else appState.meetings.unshift(activeMeeting)
}

async function beginMeeting() {
  const title = $('#meeting-title').value.trim() || `Meeting ${new Date().toLocaleString()}`
  activeMeeting = await api.meetings.create({ title, brief: $('#meeting-brief').value.trim(), documents: pendingDocuments })
  syncMeeting(); meetingStartedAt = Date.now(); $('#meeting-setup').classList.add('hidden'); $('#meeting-room').classList.remove('hidden'); $('#live-title').textContent = title; $('#page-title').textContent = title
  timerId = setInterval(() => { $('#meeting-timer').textContent = formatDuration(Math.floor((Date.now() - meetingStartedAt) / 1000)) }, 1000)
  renderTranscript(); renderContext(); await api.overlay.update({ question: 'What should I say next?', answer: '', lines: [] })
  try { await startAudio() } catch (error) {
    await stopAudio()
    $('#audio-state').textContent = 'Manual transcript'
    toast(error.message, true)
  }
}

async function startAudio() {
  const tracks = []
  if ($('#include-mic').checked) { const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); mediaStreams.push(mic); tracks.push(...mic.getAudioTracks()) }
  if ($('#include-system').checked) {
    try { const system = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); mediaStreams.push(system); tracks.push(...system.getAudioTracks()) } catch { toast('System audio was not selected; continuing with microphone only.') }
  }
  if (!tracks.length) throw new Error('No audio source was selected.')
  audioContext = new AudioContext(); const destination = audioContext.createMediaStreamDestination()
  tracks.forEach((track) => audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination))
  recordingActive = true
  startRecordingChunk(destination.stream)
}

function startRecordingChunk(stream) {
  if (!recordingActive || !activeMeeting) return
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
  const chunks = []
  mediaRecorder = new MediaRecorder(stream, { mimeType })
  recorderStopPromise = new Promise((resolve) => {
    mediaRecorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
    mediaRecorder.onerror = (event) => {
      recordingActive = false
      toast(event.error?.message || 'Audio recording stopped unexpectedly.', true)
      resolve()
    }
    mediaRecorder.onstop = () => {
      clearTimeout(recorderTimer)
      const blob = new Blob(chunks, { type: mimeType })
      if (blob.size > 1000 && activeMeeting) queueTranscription(blob)
      const restart = recordingActive && Boolean(activeMeeting)
      resolve()
      if (restart) startRecordingChunk(stream)
    }
  })
  mediaRecorder.start()
  recorderTimer = setTimeout(() => {
    if (mediaRecorder?.state === 'recording') mediaRecorder.stop()
  }, TRANSCRIPTION_CHUNK_MS)
  updateAudioState()
}

function queueTranscription(blob) {
  pendingTranscriptions += 1
  updateAudioState()
  transcriptionQueue = transcriptionQueue
    .then(() => transcribeChunk(blob))
    .catch((error) => toast(error.message, true))
    .finally(() => { pendingTranscriptions -= 1; updateAudioState() })
}

function updateAudioState() {
  const state = $('#audio-state')
  if (!state) return
  if (pendingTranscriptions) state.textContent = recordingActive ? 'Listening · Transcribing' : 'Finishing transcript…'
  else state.textContent = recordingActive ? 'Listening' : 'Stopped'
}

async function transcribeChunk(blob) {
  if (!appState.hasApiKey || !activeMeeting) return
  const buffer = new Uint8Array(await blob.arrayBuffer()); let binary = ''; const step = 0x8000
  if (buffer.length < 1000) return
  const isWebM = buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3
  if (!isWebM) throw new Error('The recorded audio segment was not a complete WebM file.')
  for (let i = 0; i < buffer.length; i += step) binary += String.fromCharCode(...buffer.subarray(i, i + step))
  const result = await api.ai.transcribe({ base64: btoa(binary), mimeType: blob.type }); if (result.text) await addTranscript(result.text, 'Speaker')
}

async function stopAudio() {
  recordingActive = false
  clearTimeout(recorderTimer)
  const stopped = recorderStopPromise
  if (mediaRecorder?.state === 'recording') mediaRecorder.stop()
  await stopped
  await transcriptionQueue
  mediaStreams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()))
  mediaStreams = []
  if (audioContext && audioContext.state !== 'closed') await audioContext.close()
  audioContext = undefined
  mediaRecorder = undefined
  updateAudioState()
}

async function endMeeting() {
  clearInterval(timerId); $('#end-meeting').textContent = 'Finishing…'; $('#end-meeting').disabled = true
  await stopAudio()
  activeMeeting.status = 'complete'; activeMeeting.durationSeconds = Math.floor((Date.now() - meetingStartedAt) / 1000)
  if (appState.hasApiKey && activeMeeting.transcript.length) {
    try { activeMeeting.notes = await api.ai.notes({ meeting: activeMeeting }) } catch (error) { toast(`Notes were not generated: ${error.message}`, true) }
  }
  activeMeeting = await api.meetings.update(activeMeeting); syncMeeting(); $('#meeting-room').classList.add('hidden'); $('#meeting-setup').classList.remove('hidden'); $('#end-meeting').textContent = 'End meeting'; $('#end-meeting').disabled = false
  await api.overlay.hide(); renderRecent(); go('history'); showMeetingDetail(activeMeeting.id); toast('Meeting saved to history.')
}

async function generateAnswer(forcedMode) {
  if (!activeMeeting) return toast('Start a meeting first.', true)
  const button = $('#generate-answer'); button.classList.add('loading'); button.textContent = 'Thinking…'
  try {
    const result = await api.ai.ask({ meeting: activeMeeting, mode: forcedMode || responseMode, question: $('#ask-question').value.trim() })
    currentAnswer = result.text; activeMeeting.suggestions.push(result); activeMeeting = await api.meetings.update(activeMeeting); syncMeeting()
    const card = $('#answer-card'); card.classList.remove('empty'); card.textContent = currentAnswer
    await api.overlay.update({ question: responseMode === 'next' ? 'Say this next' : 'What should I say?', answer: currentAnswer, lines: activeMeeting.transcript.slice(-5) })
  } catch (error) { toast(error.message, true) } finally { button.classList.remove('loading'); button.textContent = 'Generate response' }
}

async function captureScreen() {
  if (!activeMeeting) return toast('Start a meeting first.', true)
  try { const capture = await api.context.captureScreen(); activeMeeting.screenshots.push(capture); activeMeeting = await api.meetings.update(activeMeeting); syncMeeting(); renderContext(); toast('Screen context captured.') } catch (error) { toast(error.message, true) }
}

function renderContext() {
  const strip = $('#context-strip'); strip.innerHTML = ''
  ;(activeMeeting?.documents || []).forEach((doc) => { const chip = document.createElement('span'); chip.className = 'context-chip'; chip.textContent = `▤ ${doc.name}`; strip.append(chip) })
  ;(activeMeeting?.screenshots || []).forEach((_shot, index) => { const chip = document.createElement('span'); chip.className = 'context-chip'; chip.textContent = `▣ Capture ${index + 1}`; strip.append(chip) })
}

function populateSettings() {
  const s = appState.settings
  $('#provider-url').value = s.providerBaseUrl; $('#chat-model').value = s.chatModel; $('#transcription-model').value = s.transcriptionModel; $('#response-style').value = s.responseStyle; $('#language').value = s.language; $('#theme-choice').value = s.theme; $('#overlay-opacity').value = Math.round(s.overlayOpacity * 100); $('#opacity-output').textContent = `${Math.round(s.overlayOpacity * 100)}%`; $('#overlay-width').value = s.overlayWidth; $('#overlay-height').value = s.overlayHeight; $('#include-mic').checked = s.includeMic; $('#include-system').checked = s.includeSystemAudio; $('#auto-responses').checked = s.automaticResponses
  applyTheme(s.theme); providerStatus()
}

async function saveSettings() {
  const settings = { providerBaseUrl: $('#provider-url').value.trim(), chatModel: $('#chat-model').value.trim(), transcriptionModel: $('#transcription-model').value.trim(), responseStyle: $('#response-style').value, language: $('#language').value.trim(), theme: $('#theme-choice').value, voiceName: $('#voice-choice').value, overlayOpacity: Number($('#overlay-opacity').value) / 100, overlayWidth: Number($('#overlay-width').value), overlayHeight: Number($('#overlay-height').value), includeMic: $('#include-mic').checked, includeSystemAudio: $('#include-system').checked, automaticResponses: $('#auto-responses').checked }
  appState = await api.state.saveSettings(settings); const key = $('#api-key').value.trim(); if (key) { const result = await api.state.saveApiKey(key); appState.hasApiKey = result.hasApiKey; $('#api-key').value = '' }
  populateSettings(); toast('Settings saved.')
}

function loadVoices() {
  const select = $('#voice-choice'); const current = appState?.settings?.voiceName || ''; select.innerHTML = '<option value="">System default</option>'
  speechSynthesis.getVoices().forEach((voice) => { const option = document.createElement('option'); option.value = voice.name; option.textContent = `${voice.name} (${voice.lang})`; option.selected = voice.name === current; select.append(option) })
}

function bindEvents() {
  $$('.nav-item').forEach((button) => button.addEventListener('click', () => go(button.dataset.view)))
  $$('[data-go]').forEach((button) => button.addEventListener('click', () => go(button.dataset.go)))
  $('#new-meeting').onclick = () => go('live'); $('#theme-toggle').onclick = () => { const next = document.body.classList.contains('light') ? 'dark' : 'light'; $('#theme-choice').value = next; applyTheme(next) }
  $('#add-documents').onclick = async () => { pendingDocuments = [...pendingDocuments, ...(await api.context.importFiles())].slice(0, 5); $('#document-count').textContent = `${pendingDocuments.length} context file${pendingDocuments.length === 1 ? '' : 's'}` }
  $('#begin-meeting').onclick = beginMeeting; $('#end-meeting').onclick = endMeeting; $('#add-line').onclick = () => { addTranscript($('#manual-transcript').value, 'Speaker'); $('#manual-transcript').value = '' }
  $('#manual-transcript').onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); $('#add-line').click() } }
  $$('.mode').forEach((button) => button.onclick = () => { responseMode = button.dataset.mode; $$('.mode').forEach((item) => item.classList.toggle('active', item === button)); $('#ask-question').classList.toggle('hidden', responseMode !== 'ask') })
  $('#generate-answer').onclick = () => generateAnswer(); $('#capture-screen').onclick = captureScreen; $('#copy-answer').onclick = async () => { await navigator.clipboard.writeText(currentAnswer); toast('Response copied.') }
  $('#speak-answer').onclick = () => { if (!currentAnswer) return; speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(currentAnswer); const voice = speechSynthesis.getVoices().find((item) => item.name === appState.settings.voiceName); if (voice) utterance.voice = voice; speechSynthesis.speak(utterance) }
  $('#autotype-answer').onclick = async () => { if (!currentAnswer) return; try { const result = await api.autotype.start({ text: currentAnswer }); if (result.message) toast(result.message) } catch (error) { toast(error.message, true) } }
  $('#show-overlay').onclick = () => api.overlay.show({ answer: currentAnswer, lines: activeMeeting.transcript.slice(-5) }); $('#preview-overlay').onclick = () => api.overlay.show({ question: 'What should I say next?', answer: 'Connect the latest point to the meeting goal, then propose a concrete next step.', lines: [] })
  $('#save-provider').onclick = saveSettings; $('#overlay-opacity').oninput = () => { $('#opacity-output').textContent = `${$('#overlay-opacity').value}%` }
  $('#history-search').oninput = renderHistory; speechSynthesis.onvoiceschanged = loadVoices
  api.shortcuts.onAction(({ action }) => { if (action === 'assist') generateAnswer(); if (action === 'capture') captureScreen() })
  api.overlay.onAction(({ action }) => { if (['answer', 'next', 'summary'].includes(action)) generateAnswer(action) })
  api.autotype.onState((job) => { if (job.state === 'countdown') toast(`Autotype starts in ${job.countdown}…`); if (job.state === 'complete') toast('Autotype complete.') })
}

async function init() {
  appState = await api.state.load(); populateSettings(); bindEvents(); loadVoices(); renderRecent(); renderDocuments()
}
init().catch((error) => toast(error.message, true))
