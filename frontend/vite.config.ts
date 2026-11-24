import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The backend serves `/api/*` (including `/api/chat` and `/api/sessions`).
// 127.0.0.1 (not `localhost`) avoids Node resolving to ::1 while uvicorn
// listens on IPv4 only.
const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8001',
    changeOrigin: true,
  },
} as const

// https://vite.dev/config/
export default defineConfig({
  // Production bundle is served by the backend under /chat/ (edge vhost
  // ai-idmc.datains.id mounts uvicorn StaticFiles at /chat). The base must
  // stay /chat/ or the widget's JS/CSS 404 as text/html from the portal.
  // `vite dev` / `vite preview` are unaffected for local work.
  base: '/chat/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
})
