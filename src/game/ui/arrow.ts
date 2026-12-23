const STYLE_ID = 'codefun-advance-arrow-style'

/** Installs the keyframes in the document that hosts the arrow. */
export function ensureAdvanceArrowStyle(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = '@keyframes codefun-advance-arrow { 50% { opacity: 0.15; } }'
  doc.head.appendChild(style)
}

/** Blinking arrow shown when the player can advance or close a message. */
export function createAdvanceArrow(): HTMLSpanElement {
  ensureAdvanceArrowStyle()
  const arrow = document.createElement('span')
  arrow.textContent = '▼'
  arrow.style.cssText = [
    'color:#f5d76e',
    'animation:codefun-advance-arrow 0.7s steps(2, jump-none) infinite',
    'user-select:none',
    'pointer-events:none',
  ].join(';')
  return arrow
}
