import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; nativeVersion: number }

export default defineConfig({
  // Two pages: the app, and the landing page visitors see before signing in.
  build: { rollupOptions: { input: { main: 'index.html', landing: 'landing.html' } } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __NATIVE_VERSION__: pkg.nativeVersion },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        name: 'AI Food Log',
        short_name: 'Food Log',
        description: 'Fast food logging and daily macro tracking',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/privacy/, /^\/api\//, /^\/app\//], globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'] },
    }),
  ],
})
