// Adds the browser editor (/admin) to the site.
//
//  - `astro dev`: always on. Saving goes through the local dev API (dev-api.mjs).
//  - `astro build`: only when PUBLIC_ADMIN_API_URL is set. Saving then goes through the GitHub Worker (workers/admin-api).
//  - Otherwise nothing is added, so a normal production build contains no admin code at all.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDevApi } from './dev-api.mjs';

const VIRTUAL = 'virtual:admin-config';

export default function adminIntegration() {
  const token = process.env.ADMIN_DEV_TOKEN || randomBytes(24).toString('hex');
  let root = process.cwd();
  return {
    name: 'dev-notes-admin',
    hooks: {
      'astro:config:setup': ({ command, config, injectRoute, updateConfig }) => {
        root = fileURLToPath(config.root);
        const dev = command === 'dev';
        const apiUrl = (process.env.PUBLIC_ADMIN_API_URL ?? '').replace(/\/+$/, '');
        if (!dev && !apiUrl) return;

        const pages = { '/admin': 'index', '/admin/posts': 'posts', '/admin/posts/new': 'editor', '/admin/posts/edit': 'editor' };
        for (const [pattern, file] of Object.entries(pages)) {
          injectRoute({ pattern, entrypoint: `./src/admin/pages/${file}.astro`, prerender: true });
        }
        const config_ = { mode: dev ? 'dev' : 'github', apiUrl: dev ? '' : apiUrl, devToken: dev ? token : '' };
        updateConfig({
          vite: {
            plugins: [{
              name: 'admin-config',
              resolveId: (id) => (id === VIRTUAL ? '\0' + VIRTUAL : null),
              load: (id) => (id === '\0' + VIRTUAL ? `export default ${JSON.stringify(config_)};` : null),
            }],
          },
        });
      },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use(createDevApi({ root, token }));
      },
    },
  };
}
