// No accounts, requests or stored quiz answers. All examples are local.
for (const lab of document.querySelectorAll('[data-lab]')) {
  const steps = [...lab.querySelectorAll('[data-step]')]
  const panel = lab.querySelector('[data-panel]')
  function show(step) {
    for (const button of steps) button.setAttribute('aria-pressed', String(button === step))
    panel.replaceChildren(document.getElementById(step.dataset.step).content.cloneNode(true))
  }
  for (const step of steps) step.addEventListener('click', () => show(step))
  show(steps[0])
}

for (const quiz of document.querySelectorAll('[data-quiz]')) {
  const questions = [...quiz.querySelectorAll('template')]
  const stage = quiz.querySelector('[data-stage]')
  const progress = quiz.querySelector('[data-progress]')
  const feedback = quiz.querySelector('.feedback')
  function render(index, focus = false) {
    feedback.replaceChildren()
    stage.replaceChildren(questions[index].content.cloneNode(true))
    progress.textContent = '自测 ' + (index + 1) + ' / ' + questions.length
    const title = stage.querySelector('h3')
    title.tabIndex = -1
    if (focus) title.focus()
    const buttons = stage.querySelectorAll('button')
    for (const button of buttons) {
      button.addEventListener('click', () => {
        for (const other of buttons) other.className = ''
        const correct = button.hasAttribute('data-ok')
        button.className = correct ? 'right' : 'wrong'
        feedback.textContent = (correct ? '答对了。' : '再想一想。') + button.dataset.why
        if (!correct) return
        for (const other of buttons) other.disabled = true
        const next = document.createElement('button')
        const last = index + 1 === questions.length
        next.className = 'primary'
        next.textContent = last ? '再练一次' : '下一题 →'
        next.onclick = () => render(last ? 0 : index + 1, true)
        feedback.append(next)
        next.focus({preventScroll: true})
      })
    }
  }
  render(0)
}
