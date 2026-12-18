# Newsreader, on a phone

The unmodified Newsreader variable TrueType font from the Google Fonts repository,
with its original SIL Open Font License beside it (`newsreader-OFL.txt`). The same
file as `product/web/public/fonts/newsreader.ttf`; `provenance.json` records its
source URL, byte length and SHA-256.

Ozzie's phone pages use it for Today's one answer and empty states only
(`src/phone-shell.css`, family "Ozzie Newsreader"); everything else is the
phone's own system font. It is loaded from the app itself: no font request leaves
the phone. The Mac's pages never load it.
