import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'

const notices = [
  'three/LICENSE', 'vue/LICENSE', 'bungee-web/LICENSE', 'bungee-web/THIRD_PARTY_NOTICES.md',
  '@tonejs/midi/LICENSE.md', 'midi-file/LICENSE.md', 'array-flatten/LICENSE', 'lucide/LICENSE'
].map(path => path + '\n\n' + readFileSync('node_modules/' + path, 'utf8'))

for (const name of ['Manrope','NotoSansTC']) {
  notices.push(readFileSync('src/type/OFL-' + name + '.txt', 'utf8'))
}

notices.push(`Vocal separation model weights (unmodified)
VESPA — Junyoung Koh, Jungwoo Kim, Thomas Sesmat, Zeynel Tok and Carl S. Kim
https://huggingface.co/solbon1212/vespa
M0TET — Junyoung Koh and Hao-Wen Dong
https://huggingface.co/solbon1212/m0tet
CC BY-NC 4.0 — https://creativecommons.org/licenses/by-nc/4.0/`)

export default defineConfig({
  assetsInclude: ['**/*.glb','**/*.flac'],
  plugins: [{
    name: 'validate-api-origin',
    configResolved({ env }) {
      const origin = env.VITE_API_ORIGIN
      if (!origin) return
      const url = new URL(origin)
      const local = ['localhost', '127.0.0.1'].includes(url.hostname)
      if (url.origin !== origin || url.hostname.includes('*') ||
          !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
        throw new Error('VITE_API_ORIGIN must be an exact HTTPS origin or local test origin')
      }
    }
  }, {
    name: 'library-template',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace('<!-- TRACKMANCER_LIBRARY -->', () => readFileSync('src/library.html', 'utf8'))
    }
  }, vue(), viteSingleFile()],
  define: { __LICENSES__: JSON.stringify(notices.join('\n\n')) },
  build: { modulePreload: false }
})
