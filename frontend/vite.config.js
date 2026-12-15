import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/auth': 'http://localhost:3000',
      '/admin-api': 'http://localhost:3000',
      '/providers': 'http://localhost:3000',
      '/quotes': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
      '/analyze-site': 'http://localhost:3000',
      '/public-settings': 'http://localhost:3000',
      '/spatial-layers': 'http://localhost:3000',
      '/geolocate-ip': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
    },
    allowedHosts: true,
  },
})
