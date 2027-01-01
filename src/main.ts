import { createApp } from 'vue'

import App from './App.vue'
import { router } from './routing'
import { limitStackTraces } from './errors'
import { bootPhase, bootProgress } from './boot'
import { initEditorPreferences } from './composables/useEditorPreferences'
import { setAppTitle } from './pageTitle'
import './style.css'

limitStackTraces()
initEditorPreferences()
setAppTitle()
bootProgress(18, 'Loading engine…')

const app = createApp(App)
app.use(router)
void router.isReady().then(() => {
  const endMount = bootPhase('Mounting application')
  app.mount('#app')
  endMount()
  bootProgress(34, 'Preparing the game…')
})
