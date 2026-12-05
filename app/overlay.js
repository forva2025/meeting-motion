const answer = document.querySelector('#answer')
const transcript = document.querySelector('#transcript')
document.querySelector('#close').addEventListener('click', () => window.meetingMotion.overlay.hide())
document.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', async () => {
  const action = button.dataset.action
  if (action === 'copy') return navigator.clipboard.writeText(answer.textContent)
  if (action === 'autotype') return window.meetingMotion.autotype.start({ text: answer.textContent })
  window.meetingMotion.overlay.action(action)
}))
window.meetingMotion.overlay.onState((state) => {
  answer.textContent = state.answer || 'Ask for a response from the dashboard.'
  document.querySelector('#question').textContent = state.question || 'What should I say next?'
  transcript.textContent = (state.lines || []).slice(-3).map((line) => `${line.speaker || 'Speaker'}: ${line.text}`).join('\n')
})
