/**
 * The admin page's data check: what each source of the site's data has now against what we took
 * (updates/check.js and updates/sources.json, copied in from Quran_Data by its tools/sync.py).
 *
 * Runs only when asked; the last report is kept so the page shows it on opening. A second ask while one runs
 * waits for that run rather than starting another.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { check, list } = require('./updates/check');

const SOURCES = path.join(__dirname, 'updates', 'sources.json');
const ORIGINS = path.join(__dirname, 'updates', 'origins.json');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function createDataUpdates() {
  let last = null;
  let running = null;

  return {
    /** The last report, or a fresh one when run is true, with where every file in Quran_Data comes from. */
    async report(run) {
      if (run) {
        running = running || check(read(SOURCES))
          .then((r) => { last = r; return r; })
          .finally(() => { running = null; });
        await running;
      }
      return { ...(last || { checked: null, sources: list(read(SOURCES)) }), origins: read(ORIGINS).origins };
    },
  };
}

module.exports = { createDataUpdates };
