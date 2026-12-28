import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'

const notices = [
  'vue/LICENSE', 'bungee-web/LICENSE', 'bungee-web/THIRD_PARTY_NOTICES.md',
  '@tonejs/midi/LICENSE.md', 'midi-file/LICENSE.md', 'array-flatten/LICENSE', 'lucide/LICENSE'
].map(path => path + '\n\n' + readFileSync('node_modules/' + path, 'utf8'))

export default defineConfig({
  plugins: [vue(), viteSingleFile()],
  define: { __LICENSES__: JSON.stringify(notices.join('\n\n')) },
  build: { modulePreload: false }
})
