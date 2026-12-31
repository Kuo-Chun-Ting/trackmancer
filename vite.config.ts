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

export default defineConfig({
  assetsInclude: ['**/*.glb','**/*.flac'],
  plugins: [{
    name: 'library-template',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace('<!-- TRACKMANCER_LIBRARY -->', () => readFileSync('src/library.html', 'utf8'))
    }
  }, vue(), viteSingleFile()],
  define: { __LICENSES__: JSON.stringify(notices.join('\n\n')) },
  build: { modulePreload: false }
})
