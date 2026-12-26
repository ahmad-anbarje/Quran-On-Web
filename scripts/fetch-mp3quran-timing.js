/**
 * Word timings for a recitation QUL has not timed, on mp3quran.net's recording of it.
 *
 *   node scripts/fetch-mp3quran-timing.js            every recitation in READERS
 *   node scripts/fetch-mp3quran-timing.js <id> ...   these only
 *
 * They are quran-word-align's by Voltaro Studio (CC-BY 4.0), put in qul/<id>/ as an export of QUL's
 * would be, for scripts/import-qul-timing.js to make the timing files from.
 * https://huggingface.co/datasets/voltarostudio/quran-word-timings-mp3quran
 */
'use strict';

const fs = require('fs');
const path = require('path');
const rec = require('./recitations');

const DATASET = 'https://huggingface.co/datasets/voltarostudio/quran-word-timings-mp3quran/resolve/main/timings';
const AT_ONCE = 6;

// Our recitation id -> its folder in the dataset, and where the recording it was timed on is
const READERS = {
  'ali-al-hudhaify': { folder: 'ali-hudhaifi', audio: 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r1' },
};

async function ask(url) {
  for (let tries = 1; ; tries++) {
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!answer.ok) throw new Error('HTTP ' + answer.status);
      return await answer.json();
    } catch (error) {
      if (tries === 4) throw new Error(url + ': ' + error.message);
      await new Promise(done => setTimeout(done, 2000 * tries));
    }
  }
}

async function take(slug) {
  const { folder, audio } = READERS[slug], surahs = {}, segments = {};
  const left = Array.from({ length: 114 }, (_, i) => i + 1);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let surah; (surah = left.shift());) {
      const ayahs = await ask(`${DATASET}/${folder}/${rec.stem(surah)}.json`);
      let end = 0;
      for (const [ayah, words] of Object.entries(ayahs)) {
        end = Math.max(...words.map(word => word[2]));
        segments[surah + ':' + ayah] = {
          segments: words.map(([word, from, to]) => [word, from, to]), timestamp_from: words[0][1], timestamp_to: end,
        };
      }
      surahs[surah] = { surah_number: surah, audio_url: `${audio}/${rec.stem(surah)}.mp3`, duration: Math.ceil(end / 1000) };
    }
  }));

  const dir = path.join(rec.ROOT, 'qul', slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'surah.json'), JSON.stringify(surahs));
  fs.writeFileSync(path.join(dir, 'segments.json'), JSON.stringify(segments));
  console.log('  ' + slug.padEnd(26) + Object.keys(segments).length + ' ayahs');
}

(async () => {
  const asked = process.argv.slice(2);
  const unknown = asked.filter(slug => !READERS[slug]);
  if (unknown.length) throw new Error('not in READERS: ' + unknown.join(', '));
  for (const slug of asked.length ? asked : Object.keys(READERS)) await take(slug);
})().catch(error => { console.error(error.message); process.exit(1); });
