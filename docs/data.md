# The data

| File                            | What it is                                                         |
|---------------------------------|--------------------------------------------------------------------|
| `public/data/mushaf-v4.json`    | 604 pages × their lines, each word as its QCF v4 glyph (1441 print) |
| `public/data/mushaf-tj.json`    | The Tajweed edition, in the same lines                             |
| `public/data/surahs.json`       | The 114-surah index, 13 KB                                         |

All three are made in [Quran_Data](../../Quran_Data) and copied here by its `tools/sync.py web`: the layouts by
`tools/build_v4_web.py` and `tools/build_tajweed_web.py`, the index by `tools/build-surahs.js`.

The v4 lines come from the npm package `quran-qcf4`, and Quran_Data's `tools/check_v4.py` holds them, line for line,
to an independent layout of the same print: QUL's KFGQPC V4 15-line layout. Every line's kind, surah and word count
agree, bar two places where QUL breaks a line one word away from the print (pages 92 and 254), which the fonts' own
widths settle.

A page is a list of lines: `{ t: 'surah', s }`, `{ t: 'basmalah', v4 }` or `{ t: 'ayah', v4 }`, where `v4` holds
the line's glyphs joined by `|` (a few word glyphs carry a space of their own, so a space cannot separate them).
`marks` lists each page's ayah-number glyphs, which is how the reader knows where an ayah ends, and `ends` their
medallions in the Tajweed face.

Every surah but Al-Fatihah and At-Tawbah has a Basmalah line of its own, as the print sets it, drawn from
`fonts/v4/pb.woff2`.

`juzPages` holds the page each of the 30 juz opens on. They are not evenly spaced — juz 7 opens on page 121 and
juz 11 on page 201 — so they are taken from the source, not calculated.
