import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), basicSsl()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/health': 'http://127.0.0.1:5005',
      '/api': 'http://127.0.0.1:5005',
      '/socket.io': {
        target: 'http://127.0.0.1:5005',
        ws: true
      }
    }
  }
})