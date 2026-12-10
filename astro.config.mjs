// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import expressiveCode from 'astro-expressive-code';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkCallouts from './src/plugins/remark-callouts.mjs';
import rehypeEnhance from './src/plugins/rehype-enhance.mjs';
import rehypeBaseUrl from './src/plugins/rehype-base-url.mjs';
import adminIntegration from './src/admin/integration.mjs';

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
      // Inline math is written $$x^2$$ (double dollars only), so prices and shell prompts in prose are never read as math.
      remarkPlugins: [[remarkMath, { singleDollarTextMath: false }], remarkCallouts],
      rehypePlugins: [rehypeKatex, [rehypeBaseUrl, { base }], rehypeEnhance],
    }),
  },
  integrations: [
    expressiveCode(),
    adminIntegration(),
    sitemap({ filter: (page) => !page.includes('/admin') }),
  ],
});
