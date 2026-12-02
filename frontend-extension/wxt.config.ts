import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'wxt'
import { chatHostPermissions, parseChatEndpoint } from './src/config/chatEndpoint'

export default defineConfig({
  srcDir: 'src',
  manifestVersion: 3,
  modules: ['@wxt-dev/module-react'],
  imports: false,
  manifest: () => ({
    name: 'IDMC Chatbot',
    description: 'Chatbot Data Publik untuk portal IDMC Daerah Istimewa Yogyakarta.',
    minimum_chrome_version: '120',
    // Hosts are derived ONLY from the configured endpoint: an unconfigured
    // (placeholder) build requests zero hosts (least privilege). Loopback
    // dev/test backends are covered because chatHostPermissions derives the
    // host from WXT_CHAT_API_URL (loopback HTTP is allowed in dev/test).
    host_permissions: chatHostPermissions(parseChatEndpoint(import.meta.env.WXT_CHAT_API_URL, true)),
    web_accessible_resources: [
      {
        resources: ['content-scripts/chatbot.css', 'icon/*', 'favicon.svg', 'logo.ico'],
        matches: ['https://idmc.jogjaprov.go.id/*'],
      },
    ],
  }),
  vite: () => ({ plugins: [tailwindcss()] }),
  webExt: { startUrls: ['https://idmc.jogjaprov.go.id/'] },
})
