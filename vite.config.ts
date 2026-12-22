import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import palette from './src/theme/palette.json'

// F18: installable PWA. The service worker precaches the app shell (JS, CSS,
// HTML, icons) so repeat visits start instantly and the shell opens offline.
// API calls, Supabase and Mapbox requests are never cached by it: Mapbox GL
// keeps its own tile cache, and stale API data would be worse than none.
const pwa = VitePWA({
  registerType: 'autoUpdate',
  injectRegister: 'script-defer',
  includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'og-image.png'],
  manifest: {
    id: '/',
    name: 'nook',
    short_name: 'nook',
    description: 'Hidden corners, shared by travelers who actually went.',
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    theme_color: palette.lace.DEFAULT,
    background_color: palette.lace.DEFAULT,
    categories: ['travel', 'navigation', 'social'],
    // Batch 9: nook shows up in the Android share sheet once installed.
    // public/share-target-sw.js answers the POST (api/share/page without a SW).
    share_target: {
      action: '/share-target',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
        files: [{ name: 'image', accept: ['image/png', 'image/jpeg', 'image/webp', 'image/*'] }],
      },
    },
    icons: [
      { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    // autoUpdate alone doesn't set these when the worker is registered by its
    // own script: a new version then waited until every tab was closed, and
    // phones ran old code for days. src/lib/appUpdate.ts loads the new page.
    skipWaiting: true,
    clientsClaim: true,
    importScripts: ['share-target-sw.js', 'push-sw.js'],
    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    // The map chunk (mapbox-gl) is ~1.7 MB; precaching it means the second
    // visit opens the map without downloading it again.
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//, /^\/dev\//, /^\/p\//, /^\/t\//],
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
        handler: 'StaleWhileRevalidate',
        options: { cacheName: 'google-fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
      },
    ],
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pwa],
  build: {
    rollupOptions: {
      output: {
        // F19: keep the entry chunk small. Vendor code that changes rarely gets
        // its own long-cached chunks, so an app deploy doesn't re-download it.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
          if (id.includes('node_modules/@supabase/')) return 'supabase'
          if (id.includes('node_modules/@sentry')) return 'sentry'
          // Without this, Rollup folds mapbox-gl (~470 KB gzip) into a chunk
          // shared with small app modules, so any app deploy changed its hash
          // and every visitor downloaded the map library again.
          if (id.includes('node_modules/mapbox-gl/')) return 'mapbox'
          return undefined
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    allowedHosts: [
      'sparkishly-tauromachian-fe.ngrok-free.dev',
      '.ngrok-free.dev',  // Allow all ngrok-free URLs
      '.ngrok.app',       // Allow all ngrok.app URLs
      'localhost',
    ],
    cors: {
      origin: [
        'http://localhost:5173',
        /^https:\/\/.*\.ngrok.*/,      // Allow all ngrok URLs
        /^http:\/\/192\.168\..*/,      // Allow local network IPs
        /^http:\/\/10\..*/,            // Allow 10.x.x.x IPs
      ],
      credentials: true,
    },
  },
})
