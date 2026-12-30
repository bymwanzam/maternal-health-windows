const input = document.querySelector('input')
window.ask.question().then(q => {
  document.querySelector('label').textContent = q.message
  input.value = q.value
  input.select()
  input.focus()
})
document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); window.ask.answer(input.value) })
document.querySelector('button[type=button]').addEventListener('click', () => window.ask.answer(null))
document.addEventListener('keydown', e => { if (e.key === 'Escape') window.ask.answer(null) })
