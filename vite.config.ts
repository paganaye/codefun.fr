import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'

const api = 'http://127.0.0.1:3001'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueJsx(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@signal-app/player': fileURLToPath(
        new URL('./vendor/signal/packages/player/src/index.ts', import.meta.url),
      ),
      '@signal-app/observable': fileURLToPath(
        new URL('./vendor/signal/packages/observable/src/index.ts', import.meta.url),
      ),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Les données du jeu sont écrites en permanence par l'IDE. On ne les
    // surveille pas : l'application recharge elle-même ce qu'elle vient de
    // sauvegarder, sans full-reload intempestif.
    watch: {
      ignored: [
        '**/node_modules/**',
        '**/.git/**',
        '**/deltastore/**',
        '**/build/**',
        '**/dist/**',
      ],
    },
    proxy: {
      '/api': { target: api, changeOrigin: true, ws: true },
    },
  },
  preview: {
    proxy: {
      '/api': { target: api, changeOrigin: true, ws: true },
    },
  },
})
