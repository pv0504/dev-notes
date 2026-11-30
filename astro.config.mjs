// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import expressiveCode from 'astro-expressive-code';
import remarkCallouts from './src/plugins/remark-callouts.mjs';
import rehypeEnhance from './src/plugins/rehype-enhance.mjs';

// SITE_URL and BASE_PATH are injected by the GitHub Pages workflow.
// Locally they default to a root deployment on localhost.
const site = process.env.SITE_URL || 'http://localhost:4321';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkCallouts],
      rehypePlugins: [rehypeEnhance],
    }),
  },
  integrations: [
    expressiveCode(),
    sitemap(),
  ],
});
