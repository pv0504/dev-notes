// @ts-check
// Code block styling (syntax themes, frames, copy button, line numbers).
import { defineEcConfig } from 'astro-expressive-code';
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';

export default defineEcConfig({
      themes: ['vitesse-dark', 'vitesse-light'],
      themeCssSelector: (theme) => `[data-theme='${theme.type}']`,
      useDarkModeMediaQuery: false,
      plugins: [pluginLineNumbers()],
      defaultProps: {
        showLineNumbers: false,
        wrap: false,
        overridesByLang: {
          'c,cpp,c++,cc,cxx,h,hpp': { showLineNumbers: true },
        },
      },
      styleOverrides: {
        borderRadius: '14px',
        borderColor: 'var(--border)',
        codeBackground: 'var(--code-bg)',
        codeFontFamily: "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace",
        codeFontSize: '0.86rem',
        codeLineHeight: '1.7',
        codePaddingBlock: '1.1rem',
        codePaddingInline: '1.25rem',
        uiFontFamily: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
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
    });
