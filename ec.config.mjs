// @ts-check
// Code block styling (syntax themes, frames, copy button, line numbers, line notes).
// The options live in ec.options.mjs so the admin live preview can reuse them in the browser.
import { defineEcConfig } from 'astro-expressive-code';
import options from './ec.options.mjs';

export default defineEcConfig(options);
