import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'

const api = 'https://test.codefun.fr'

/** Config `test:remote` : Vite local sur 5174, API test distante. */
export default defineConfig({
  plugins: [vue(), vueJsx()],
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
    port: 5174,
    strictPort: true,
    watch: {
      ignored: ['**/data/**'],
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
