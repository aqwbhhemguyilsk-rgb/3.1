
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const emptyShim = path.resolve(import.meta.dirname, 'src/shims/empty.ts');
  const wsShim = path.resolve(import.meta.dirname, 'src/shims/websocket.ts');

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    define: {
      global: 'globalThis',
      'process.env': JSON.stringify({}),
      'process.browser': 'true',
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'buffer',
        'process',
        'events',
        'util',
        'stream-browserify',
        'path-browserify',
        'os-browserify/browser',
        'crypto-browserify',
        'big-integer',
        'teleproto',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
        react: path.resolve(import.meta.dirname, 'node_modules/react'),
        'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
        buffer: path.resolve(import.meta.dirname, 'node_modules/buffer/index.js'),
        'node:buffer': path.resolve(import.meta.dirname, 'node_modules/buffer/index.js'),
        process: path.resolve(import.meta.dirname, 'node_modules/process/browser.js'),
        'node:process': path.resolve(import.meta.dirname, 'node_modules/process/browser.js'),
        events: path.resolve(import.meta.dirname, 'node_modules/events/events.js'),
        'node:events': path.resolve(import.meta.dirname, 'node_modules/events/events.js'),
        util: path.resolve(import.meta.dirname, 'node_modules/util/util.js'),
        'node:util': path.resolve(import.meta.dirname, 'node_modules/util/util.js'),
        stream: path.resolve(import.meta.dirname, 'node_modules/stream-browserify/index.js'),
        'node:stream': path.resolve(import.meta.dirname, 'node_modules/stream-browserify/index.js'),
        path: path.resolve(import.meta.dirname, 'node_modules/path-browserify/index.js'),
        'node:path': path.resolve(import.meta.dirname, 'node_modules/path-browserify/index.js'),
        os: path.resolve(import.meta.dirname, 'node_modules/os-browserify/browser.js'),
        'node:os': path.resolve(import.meta.dirname, 'node_modules/os-browserify/browser.js'),
        crypto: path.resolve(import.meta.dirname, 'node_modules/crypto-browserify/index.js'),
        'node:crypto': path.resolve(import.meta.dirname, 'node_modules/crypto-browserify/index.js'),
        websocket: wsShim,
        fs: emptyShim,
        'node:fs': emptyShim,
        net: emptyShim,
        'node:net': emptyShim,
        tls: emptyShim,
        'node:tls': emptyShim,
        socks: emptyShim,
        'node-localstorage': emptyShim,
        constants: emptyShim,
        child_process: emptyShim,
        dns: emptyShim,
        dgram: emptyShim,
      },
    },
    build: {
      target: 'es2020',
      commonjsOptions: {
        transformMixedEsModules: true,
      },
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/teleproto/') || id.includes('/big-integer/')) {
              return 'vendor-telegram';
            }
            if (id.includes('/lottie-web/') || id.includes('/pako/')) {
              return 'vendor-lottie';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
