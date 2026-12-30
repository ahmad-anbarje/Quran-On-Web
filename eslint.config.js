/**
 * The checks every push runs over the code: mistakes, not taste. The site's
 * own scripts are plain browser scripts, one IIFE each, sharing a few globals;
 * everything else is Node.
 */
'use strict';

const js = require('@eslint/js');
const globals = require('globals');

/* What the site's scripts hand one another on window */
const SITE = {
  $: 'readonly', jQuery: 'readonly', T: 'readonly',
  Store: 'readonly', I18n: 'readonly', Mushaf: 'readonly', Recite: 'readonly', Meaning: 'readonly',
  Ayahs: 'readonly', Listen: 'readonly', Pager: 'readonly', Offline: 'readonly',
  Leaves: 'readonly', Zoom: 'readonly', Report: 'readonly', Search: 'readonly', Reads: 'readonly', WordTip: 'readonly', PlayerMarkup: 'readonly', Timing: 'readonly', umami: 'readonly',
  Fmt: 'readonly', Floating: 'readonly', Flash: 'readonly', Turners: 'readonly', Settings: 'readonly', LangMenu: 'readonly', Sheet: 'readonly', Saved: 'readonly', SurahList: 'readonly', Panels: 'readonly',
  QuranShell: 'readonly',   // the Android app's bridge, where the site runs inside it
};

module.exports = [
  { ignores: ['**/node_modules/**', 'tests/vendor/**', '**/*.min.js', 'public/surah/**', 'public/juz/**', 'public/en/**', 'reference/**', 'qul/**'] },
  js.configs.recommended,
  {
    files: ['public/js/**/*.js', 'public/admin/**/*.js', 'feedback/admin/**/*.js', 'tests/audit.js'],
    languageOptions: { ecmaVersion: 2020, sourceType: 'script', globals: { ...globals.browser, ...SITE } },
  },
  {
    // The video maker: WebCodecs needs async code, so a newer syntax than the reader's
    files: ['public/video/**/*.js', 'public/picture/**/*.js'],
    ignores: ['public/video/mp4-muxer.min.js'],
    languageOptions: {
      ecmaVersion: 2022, sourceType: 'script',
      globals: { ...globals.browser, Timing: 'readonly', Mp4Muxer: 'readonly', VideoPages: 'readonly', VideoAudio: 'readonly', VideoMaker: 'readonly' },
    },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.serviceworker } },
  },
  {
    files: ['scripts/**/*.js', 'tests/**/*.js', 'server.js', 'feedback/src/**/*.js', 'feedback/test/**/*.js', 'mcp/**/*.js', 'eslint.config.js'],
    ignores: ['tests/audit.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    // The Cloudflare Workers (Quran ID, feedback email): ES modules with a service worker's globals
    files: ['quran-id/**/*.js', 'feedback-mail/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.serviceworker } },
  },
  {
    // The player's client entry: an ES module for esbuild, run in the host's sandbox
    files: ['mcp/app/client.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.browser } },
  },
  {
    // Browser tests: the functions handed to page.evaluate run in the page
    files: ['tests/check-browser.js', 'tests/check-dom.js', 'tests/check-faults.js'],
    languageOptions: { globals: { ...globals.browser, $: 'readonly' } },
  },
  {
    rules: {
      // An unused argument documents a callback's shape; an unused variable is a mistake
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      // Empty catch blocks here say why in a comment
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
];
