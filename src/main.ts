import { createApp } from 'vue'

import App from './App.vue'
import { limitStackTraces } from './errors'
import { bootPhase, bootProgress } from './boot'
import { initEditorPreferences } from './composables/useEditorPreferences'
import { setAppTitle } from './pageTitle'
import './style.css'

limitStackTraces()
initEditorPreferences()
setAppTitle()
bootProgress(18, 'Loading engine…')

const endMount = bootPhase('Mounting application')
createApp(App).mount('#app')
endMount()
bootProgress(34, 'Preparing the game…')
