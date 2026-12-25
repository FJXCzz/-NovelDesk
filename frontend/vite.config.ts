import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const { NOVELDESK_API_TARGET = 'http://127.0.0.1:8000' } = loadEnv(mode, '.', 'NOVELDESK_')
  const proxy = {
    '/api': {
      target: NOVELDESK_API_TARGET,
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
    },
  }
  return { plugins: [react()], server: { proxy }, preview: { proxy } }
})
