import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const publicPath = process.env.VITE_PUBLIC_PATH || '/'

export default defineConfig({
  base: publicPath,
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  server: {
    port: 5178,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
      '/vlog/api': {
        target: 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
    },
  },
})
