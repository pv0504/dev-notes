// @ts-check
// Expressive Code options, shared by the site build (ec.config.mjs) and the admin live preview.
// Keep this file free of Astro imports so it can also run in the browser.
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import { pluginLineNotes } from './src/plugins/ec-line-notes.mjs';

/** @type {import('astro-expressive-code').AstroExpressiveCodeOptions} */
const options = {
  themes: ['github-dark-dimmed', 'github-light'],
  themeCssSelector: (/** @type {{ type: string }} */ theme) => `[data-theme='${theme.type}']`,
  useDarkModeMediaQuery: false,
  plugins: [pluginLineNumbers(), pluginLineNotes()],
  defaultProps: {
    showLineNumbers: false,
    wrap: false,
    overridesByLang: {
      'c,cpp,c++,cc,cxx,h,hpp': { showLineNumbers: true },
    },
  },
  styleOverrides: {
    borderRadius: '6px',
    borderColor: 'var(--border)',
    codeBackground: 'var(--code-bg)',
    codeFontFamily: "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace",
    codeFontSize: '0.84rem',
    codeLineHeight: '1.65',
    codePaddingBlock: '1.1rem',
    codePaddingInline: '1.25rem',
    uiFontFamily: "'Source Sans 3 Variable', ui-sans-serif, system-ui, sans-serif",
    uiFontSize: '0.78rem',
    frames: {
      editorTabBarBackground: 'var(--code-chrome)',
      editorActiveTabBackground: 'var(--code-bg)',
      editorActiveTabIndicatorTopColor: 'var(--accent)',
      editorActiveTabIndicatorBottomColor: 'transparent',
      editorTabBarBorderBottomColor: 'var(--border)',
      terminalTitlebarBackground: 'var(--code-chrome)',
      terminalTitlebarBorderBottomColor: 'var(--border)',
      terminalBackground: 'var(--code-bg)',
      frameBoxShadowCssValue: 'none',
      inlineButtonBorder: 'var(--border-strong)',
      tooltipSuccessBackground: 'var(--accent)',
    },
    lineNumbers: {
      foreground: 'var(--line-number)',
    },
  },
};

export default options;
