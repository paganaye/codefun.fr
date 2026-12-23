import { createApp } from 'vue'

import App from './App.vue'
import { limitStackTraces } from './errors'
import { bootPhase, bootProgress } from './boot'
import { initEditorPreferences } from './composables/useEditorPreferences'
import './style.css'

limitStackTraces()
initEditorPreferences()
bootProgress(18, 'Chargement du moteur…')

const endMount = bootPhase('Mounting application')
createApp(App).mount('#app')
endMount()
bootProgress(34, 'Préparation de la partie…')
