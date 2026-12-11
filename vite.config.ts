import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Vite 8.3 dropped the built-in __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS support,
// so honour it here to allow a per-process preview hostname without committing it.
const additionalHosts =
  (
    globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> }
    }
  ).process?.env?.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS?.split(',')
    .map((host) => host.trim())
    .filter(Boolean) ?? []

export default defineConfig({
  plugins: [react(), cloudflare()],
  server: {
    port: 5184,
    strictPort: true,
    ...(additionalHosts.length ? { allowedHosts: additionalHosts } : {}),
  },
})
