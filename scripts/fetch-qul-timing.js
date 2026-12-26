/**
 * What QUL times now for the recitations taken from it, set beside what we ship.
 *
 *   node scripts/fetch-qul-timing.js            every recitation in QUL_IDS
 *   node scripts/fetch-qul-timing.js <id> ...   these only
 *
 * QUL corrects its segmentations after they are exported, and its public API serves
 * the corrected ones with no sign-in. Nothing shipped is touched: the export and the
 * timing files made from it go to Quran_Data's .new/<id>/, to be heard against the
 * present ones and approved at Quran_Data's tools/timing_review/server.py. A recitation
 * we do not ship yet has its export put in qul/<id>/ instead.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const rec = require('./recitations');
const { build } = require('./import-qul-timing');

const API = 'https://qul.tarteel.ai/api/v1/audio/surah_segments';
const NEW = path.join(rec.TIMINGS, '..', '..', '..', '.new');
const AT_ONCE = 6;

// Our recitation id -> QUL's
const QUL_IDS = {
  'maher-al-muaiqly-qul': 65,
  'mishari-rashid-al-afasy': 7,
  'saad-al-ghamdi': 13,
  'saud-al-shuraim': 10,
  'yasser-ad-dussary': 174,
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

/** One surah as QUL's export has it: its recording, and its ayahs' segments by "<surah>:<ayah>". */
async function surahOf(id, surah) {
  const segments = {};
  let audio;
  for (let page = 1; page;) {
    const got = await ask(`${API}/${id}?chapter=${surah}&per_page=300&page=${page}`);
    audio = got.audio;
    for (const [key, one] of Object.entries(got.segments)) {
      segments[key] = { segments: one.segments, timestamp_from: one.time_from, timestamp_to: one.time_to };
    }
    page = got.pagination.next_page;
  }
  return { segments, about: { surah_number: surah, audio_url: audio.url, duration: audio.duration } };
}

async function take(slug) {
  const data = { surahs: {}, segments: {} };
  const left = Array.from({ length: 114 }, (_, i) => i + 1);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let surah; (surah = left.shift());) {
      const got = await surahOf(QUL_IDS[slug], surah);
      data.surahs[surah] = got.about;
      Object.assign(data.segments, got.segments);
    }
  }));

  // One not shipped yet has nothing to be heard against: its export is all there is to take
  const isNew = !fs.existsSync(rec.timingSource(1, slug));
  const dir = isNew ? path.join(rec.ROOT, 'qul', slug) : path.join(NEW, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'surah.json'), JSON.stringify(data.surahs));
  fs.writeFileSync(path.join(dir, 'segments.json'), JSON.stringify(data.segments));
  if (isNew) return console.log('  ' + slug.padEnd(26) + 'new: its export is in qul/, for scripts/import-qul-timing.js');

  const wrong = [];
  for (let surah = 1; surah <= 114; surah++) {
    const now = JSON.parse(fs.readFileSync(rec.timingSource(surah, slug), 'utf8'));
    const made = build(surah, data, { slug, name: now.reciter, nameAr: now.reciterAr });
    wrong.push(...made.wrong.map(one => surah + ':' + one));
    const { opening, ayah, word } = made.out;
    // The length measured from the recording is kept over the whole seconds QUL states
    const end = Math.round(now.duration * 1000), last = ayah[ayah.length - 1];
    if (last[0] >= end) throw new Error('surah ' + surah + ': an ayah starts after our recording ends');
    last[1] = Math.min(last[1], end);
    fs.writeFileSync(path.join(dir, rec.stem(surah) + '.json'), JSON.stringify({ ...now, opening, ayah, word }));
  }
  console.log('  ' + slug.padEnd(26) + '114 surahs' + (wrong.length ? '   words differ from the mushaf: ' + wrong.join('  ') : ''));
}

(async () => {
  const asked = process.argv.slice(2);
  const unknown = asked.filter(slug => !QUL_IDS[slug]);
  if (unknown.length) throw new Error('not from QUL: ' + unknown.join(', '));
  for (const slug of asked.length ? asked : Object.keys(QUL_IDS)) await take(slug);
  console.log('  to hear and approve: python ../Quran_Data/tools/timing_review/server.py');
})().catch(error => { console.error(error.message); process.exit(1); });
