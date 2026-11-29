// Astro configuration of the FadeBench Explorer.
// src/ holds the code, img/ the derived assets (served as static files), dist/ the built site.
// BASE_PATH sets the base path for GitHub Pages (for example "/fadebench/"); it defaults to "/".
import { defineConfig } from 'astro/config';

export default defineConfig({
  srcDir: './src',
  publicDir: './img',
  outDir: './dist',
  base: process.env.BASE_PATH || '/',
  site: process.env.SITE_URL || undefined,
  trailingSlash: 'ignore',
  build: { assets: '_astro', inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  vite: {
    build: { chunkSizeWarningLimit: 1600 },
  },
});
