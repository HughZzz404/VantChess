import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

const target = process.env.VANTCHESS_TEST_PROXY === '1'
  ? 'http://127.0.0.1:18080' : 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target },
      '/ws': { target, ws: true },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
})
