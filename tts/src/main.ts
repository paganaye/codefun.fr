import './style.css'
import heroImg from './assets/hero.png'
import typescriptLogo from './assets/typescript.svg'
import viteLogo from './assets/vite.svg'
import { setupCounter } from './counter.ts'

// tts.js
let session = 0;
let courant = null; // garde une référence, sinon Chrome peut perdre onend

const voixPretes = new Promise(resolve => {
  const voix = speechSynthesis.getVoices();
  if (voix.length) return resolve(voix);
  speechSynthesis.addEventListener(
    'voiceschanged',
    () => resolve(speechSynthesis.getVoices()),
    { once: true }
  );
});

export function stop() {
  session++;
  speechSynthesis.cancel();
}

export async function parler(texte, { voix, pitch = 1, rate = 1, volume = 1 } = {}) {
  stop(); // un seul personnage parle à la fois
  const maSession = session;

  const francaises = (await voixPretes).filter(v => v.lang.startsWith('fr'));
  const choisie =
    francaises.find(v => voix && v.name.includes(voix)) ??
    francaises.find(v => v.localService) ??
    francaises[0];

  // phrase par phrase : Chrome coupe parfois les textes longs
  for (const phrase of texte.match(/[^.!?…]+[.!?…]*/g) ?? [texte]) {
    if (maSession !== session) return; // interrompu
    await new Promise(resolve => {
      courant = new SpeechSynthesisUtterance(phrase);
      courant.lang = 'fr-FR';
      if (choisie) courant.voice = choisie;
      Object.assign(courant, { pitch, rate, volume });
      courant.onend = courant.onerror = resolve;
      speechSynthesis.speak(courant);
    });
  }
}
document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="center">
  <div class="hero">
    <img src="${heroImg}" class="base" width="170" height="179">
    <img src="${typescriptLogo}" class="framework" alt="TypeScript logo"/>
    <img src="${viteLogo}" class="vite" alt="Vite logo" />
  </div>
  <div>
    <h1>Get started</h1>
    <p>Edit <code>src/main.ts</code> and save to test <code>HMR</code></p>
  </div>
  <button id="counter" type="button" class="counter"></button>
</section>

<div class="ticks"></div>

<section id="next-steps">
  <div id="docs">
    <svg class="icon" role="presentation" aria-hidden="true"><use href="/icons.svg#documentation-icon"></use></svg>
    <h2>Documentation</h2>
    <p>Your questions, answered</p>
    <ul>
      <li>
        <a href="https://vite.dev/" target="_blank">
          <img class="logo" src="${viteLogo}" alt="" />
          Explore Vite
        </a>
      </li>
      <li>
        <a href="https://www.typescriptlang.org" target="_blank">
          <img class="button-icon" src="${typescriptLogo}" alt="">
          Learn more
        </a>
      </li>
    </ul>
  </div>
  <div id="social">
    <svg class="icon" role="presentation" aria-hidden="true"><use href="/icons.svg#social-icon"></use></svg>
    <h2>Connect with us</h2>
    <p>Join the Vite community</p>
    <ul>
      <li><a href="https://github.com/vitejs/vite" target="_blank"><svg class="button-icon" role="presentation" aria-hidden="true"><use href="/icons.svg#github-icon"></use></svg>GitHub</a></li>
      <li><a href="https://chat.vite.dev/" target="_blank"><svg class="button-icon" role="presentation" aria-hidden="true"><use href="/icons.svg#discord-icon"></use></svg>Discord</a></li>
      <li><a href="https://x.com/vite_js" target="_blank"><svg class="button-icon" role="presentation" aria-hidden="true"><use href="/icons.svg#x-icon"></use></svg>X.com</a></li>
      <li><a href="https://bsky.app/profile/vite.dev" target="_blank"><svg class="button-icon" role="presentation" aria-hidden="true"><use href="/icons.svg#bluesky-icon"></use></svg>Bluesky</a></li>
    </ul>
  </div>
</section>

<div class="ticks"></div>
<section id="spacer"></section>
`



const persos = {
  sorciere: { pitch: 1.6, rate: 1.1 },
  ogre:     { pitch: 0.4, rate: 0.8 },
  heros:    { pitch: 1,   rate: 1 },
};

const bouton = document.querySelector<HTMLButtonElement>('#counter')!;

bouton.onclick = async () => {
  await parler("Hé toi ! Que fais-tu dans ma forêt ?", persos.ogre);
  await parler("Je cherche mon chemin.", persos.heros);
};