
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const localBackendOrigin = process.env.LIBRENTIS_LOCAL_API_ORIGIN || 'http://127.0.0.1:51843'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    watch: {
      ignored: ['**/backups/**', '**/reports/**', '**/artifacts/**', '**/Microsoft/**'],
    },
    proxy: {
      '/api': {
        target: localBackendOrigin,
        changeOrigin: true,
      },
      '/socket.io': {
        target: localBackendOrigin,
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
