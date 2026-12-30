import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function storySave(): Plugin {
  return {
    name: 'story-save',
    configureServer(server) {
      server.middlewares.use('/api/story', (request, response) => {
        if (request.method !== 'POST') {
          response.statusCode = 405
          response.end()
          return
        }
        let body = ''
        request.on('data', (chunk: Buffer) => {
          body += chunk.toString()
        })
        request.on('end', () => {
          try {
            const story = JSON.parse(body)
            if (
              !Array.isArray(story.identifiers) ||
              !Array.isArray(story.acts) ||
              !Array.isArray(story.interlocutors) ||
              !Array.isArray(story.sections)
            ) {
              throw new Error('invalid story')
            }
            writeFileSync(resolve(server.config.root, 'story.json'), `${JSON.stringify(story, null, 2)}\n`)
            response.statusCode = 204
            response.end()
          } catch {
            response.statusCode = 400
            response.setHeader('Content-Type', 'text/plain')
            response.end('Invalid story')
          }
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), storySave()],
})
