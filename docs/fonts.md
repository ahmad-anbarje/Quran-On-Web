# Mushaf fonts

| Path                       | What it is                                                        | Size    |
|----------------------------|-------------------------------------------------------------------|---------|
| `v4/p1…p604.woff2`         | QCF v4, a font a page, cut from KFGQPC's 47                       | ~43 MB  |
| `v4/pb.woff2`              | Every surah's Basmalah                                            |         |
| `tj/p1…p604.woff2`         | QCF v4 Tajweed, colour fonts with a light and a dark palette      | ~50 MB  |
| `tjb/`                     | The ayah medallions of the Tajweed face                           |         |
| `sura-names.woff2`         | Ornamental surah headers                                          | ~87 KB  |
| `UthmanicHafs1Ver18.woff2` | KFGQPC HAFS Uthmanic Script, for the `/surah/N/text/` pages       | ~86 KB  |

All but the last are copied from [Quran_Data](../../Quran_Data) by its `tools/sync.py web`; change them there.

## Why one font per page

These are the King Fahd Complex mushaf typefaces. They do not encode Arabic
letters: each glyph is a whole word, drawn exactly as it is printed on one
specific page of the Madinah Mushaf, with its tashkeel and pause marks. Page 5's
glyph codes render as the wrong words in page 6's font, so the codes in
`public/data/mushaf-v4.json` and the font files here are built together.

Because of that, the app registers a page's font from JavaScript as the page
comes into view rather than declaring 604 `@font-face` rules up front.

Licence: <http://dm.qurancomplex.gov.sa/copyright-2/>

## The text pages' face

`UthmanicHafs1Ver18.woff2` is the King Fahd Complex's Unicode Uthmani font,
committed rather than fetched, and loaded only by `css/text.css`. It is taken
from quran.com as served, since fonts.qurancomplex.gov.sa is often unreachable
from outside Saudi Arabia. Its licence, in the file's own name table, allows
use and redistribution free of cost but no modification — so it is shipped
exactly as downloaded, never subset or converted.
