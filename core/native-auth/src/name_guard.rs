//! Native defence in depth for the never-list: real people's names never go to a model.
//!
//! The webview's placeholder boundary is the primary guard, and the closed grammars (Ask's fact
//! lines, the agent path's pinned texts and envelopes) come before this one. It runs in native code
//! before any model request, against the names of every capture this session has shown, so a
//! compromised or buggy webview has to get past it too. It finds names the way Ask's rules define
//! them: whole words after folding case, accents and compatibility forms, joined parts, names
//! spelled out a letter at a time, invisible characters (Default_Ignorable_Code_Point and the blank
//! braille pattern) removed, and Latin letters imitated by a small table of Cyrillic, Greek and
//! small-capital lookalikes. It is a guard against those disguises, not a proof that no name can
//! pass: a name split across fields or messages, or written in a way these rules don't model,
//! is not found here. It mirrors `fold`/`nameTerms`/`containsName` in core/src/draft-request.ts
//! and `askNameTerms`/`hits` in core/src/ask.ts; core/test/ask-parity.json holds vectors both
//! sides run (the lookalike and invisible-character rules are native-only so far; see the
//! `pendingNative` vectors there). The agent path's question and model output use the owner's
//! "capitalized only" rule (`present_in_prose`, core/src/harness/names.ts; vectors
//! `capitalizedCommonWords`); everything else stays strict. Names live only in memory: never
//! persisted, logged or returned.
//!
//! With more than one service watched, the watched services' own names too (`set_services`,
//! `service_named`; owner request 2026-11-21): the webview turns each into a [Service N] label
//! before anything is sent (core/src/service-names.ts, the same rules; shared vectors in
//! core/test/service-names-parity.json), and a request that still holds one is refused here.
use icu_normalizer::{ComposingNormalizerBorrowed, DecomposingNormalizerBorrowed};
use icu_properties::{
    CodePointMapData, CodePointSetData,
    props::{DefaultIgnorableCodePoint, GeneralCategory, GeneralCategoryGroup, Script},
};
use std::collections::{BTreeSet, HashMap, HashSet};

pub(crate) fn category(c: char) -> GeneralCategory {
    CodePointMapData::<GeneralCategory>::new().get(c)
}
fn letter(c: char) -> bool {
    GeneralCategoryGroup::Letter.contains(category(c))
}
pub(crate) fn letter_or_number(c: char) -> bool {
    letter(c) || GeneralCategoryGroup::Number.contains(category(c))
}
/// Any decimal digit, in any script ("٥", "५", fullwidth "５").
pub(crate) fn decimal_digit(c: char) -> bool {
    category(c) == GeneralCategory::DecimalNumber
}
/// Default_Ignorable_Code_Point (zero-width characters, joiners, Hangul fillers, variation
/// selectors, tags, soft hyphen) and the blank braille pattern U+2800: characters that show
/// nothing, so a name split by one still reads whole.
pub(crate) fn invisible(c: char) -> bool {
    c == '\u{2800}' || CodePointSetData::new::<DefaultIgnorableCodePoint>().contains(c)
}
/// Every line break Unicode or JavaScript recognizes.
pub(crate) fn line_break(c: char) -> bool {
    matches!(
        c,
        '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}'
    )
}
/// A letter of a script written without spaces between words: Han, Hangul, Hiragana, Katakana,
/// Thai, Lao, Khmer, Myanmar (the webview's UNSPACED). Their own digits are decimal digits, not
/// unspaced letters (Codex review 10, #L1).
fn unspaced_char(c: char) -> bool {
    letter(c)
        && matches!(
            CodePointMapData::<Script>::new().get(c),
            Script::Han
                | Script::Hangul
                | Script::Hiragana
                | Script::Katakana
                | Script::Thai
                | Script::Lao
                | Script::Khmer
                | Script::Myanmar
        )
}
/// Scripts written without spaces between words, where any single character can be a name.
fn unspaced(text: &str) -> bool {
    text.chars().any(unspaced_char)
}
/// Only a letter of a spaced script continues a word (coordinator decision 2026-11-13): digits,
/// symbols, punctuation, spaces and letters of unspaced scripts are all word boundaries, so
/// "Riley2", "Rileyさん" and "คุณRiley" are found. Mirrors `wordChar` in core/src/ask.ts.
fn word_char(c: char) -> bool {
    letter(c) && !unspaced_char(c)
}

/// Letters that keep their stroke or ligature through NFD, spelled the way people type them
/// without it, and Greek final sigma unified with sigma. Mirrors PLAIN_LETTERS in draft-request.ts.
fn plain_letters(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\u{f8}' => out.push('o'),
            '\u{142}' => out.push('l'),
            '\u{111}' | '\u{f0}' => out.push('d'),
            '\u{127}' => out.push('h'),
            '\u{131}' => out.push('i'),
            '\u{df}' => out.push_str("ss"),
            '\u{e6}' => out.push_str("ae"),
            '\u{153}' => out.push_str("oe"),
            '\u{fe}' => out.push_str("th"),
            '\u{3c2}' => out.push('\u{3c3}'),
            c => out.push(c),
        }
    }
    out
}

/// Comparison form: compatibility-normalized; format, private-use and invisible characters
/// (`invisible`: variation selectors, tags, Hangul fillers and the like) removed; accents removed;
/// apostrophes and dashes unified; lowercased; then stroked letters and ligatures spelled plainly
/// (ø → o, ß → ss) and final sigma unified.
pub fn fold(text: &str) -> String {
    let compat = ComposingNormalizerBorrowed::new_nfkc().normalize(text);
    fold_compat(&compat)
}
fn fold_compat(compat: &str) -> String {
    let visible: String = compat
        .chars()
        .filter(|&c| {
            !invisible(c)
                && !matches!(
                    category(c),
                    GeneralCategory::Format | GeneralCategory::PrivateUse
                )
        })
        .collect();
    let decomposed = DecomposingNormalizerBorrowed::new_nfd().normalize(&visible);
    let lower = decomposed
        .chars()
        .filter(|&c| !GeneralCategoryGroup::Mark.contains(category(c)))
        .map(|c| match c {
            '\u{2018}' | '\u{2019}' | '\u{2BC}' | '\u{2B9}' | '`' | '\u{B4}' => '\'',
            '\u{2010}'..='\u{2015}' | '\u{2212}' => '-',
            c => c,
        })
        .collect::<String>()
        .to_lowercase();
    plain_letters(&lower)
}

/// Name parts worth matching: the full name, each piece split on non-letters/numbers, and the
/// joined form of each whitespace segment. Lengths count characters (JS counts UTF-16 units;
/// they differ only outside the Basic Multilingual Plane).
fn terms(full: &str) -> Vec<String> {
    let folded = fold(full);
    let folded = folded.trim();
    if folded.is_empty() {
        return Vec::new();
    }
    let pieces = folded
        .split(|c: char| !letter_or_number(c))
        .map(str::to_owned);
    let joined = folded
        .split(char::is_whitespace)
        .map(|segment| segment.chars().filter(|&c| letter_or_number(c)).collect());
    std::iter::once(folded.to_owned())
        .chain(pieces)
        .chain(joined)
        .filter(|term: &String| {
            let len = term.chars().count();
            len >= 2 || (len >= 1 && unspaced(term))
        })
        .collect()
}
/// Ask's terms: `terms`, plus every run of two or more consecutive whole parts joined
/// ("marykate", "delacruz" for "de la Cruz"). Mirrors `askNameTerms` in core/src/ask.ts.
fn word_terms(full: &str) -> Vec<String> {
    let mut all = terms(full);
    let folded = fold(full);
    let parts: Vec<String> = folded
        .trim()
        .split(char::is_whitespace)
        .map(|part| part.chars().filter(|&c| letter_or_number(c)).collect())
        .filter(|part: &String| !part.is_empty())
        .collect();
    for start in 0..parts.len() {
        for end in start + 2..=parts.len() {
            all.push(parts[start..end].concat());
        }
    }
    all
}
/// Byte offsets of every occurrence of `term` in `text`, overlapping ones included (as the
/// webview's indexOf loop finds them).
fn occurrences<'a>(text: &'a str, term: &'a str) -> impl Iterator<Item = usize> + 'a {
    let mut from = 0;
    std::iter::from_fn(move || {
        let at = from + text.get(from..)?.find(term)?;
        from = at + text[at..].chars().next().map_or(1, char::len_utf8);
        Some(at)
    })
}
/// Substring match for an unspaced-script term that still keeps leading and trailing digit
/// boundaries so "主日 2" never matches inside "主日 21" (Codex review 9, L1).
fn unspaced_bounded(text: &str, term: &str) -> bool {
    let d_start = term.chars().next().is_some_and(decimal_digit);
    let d_end = term.chars().next_back().is_some_and(decimal_digit);
    if !d_start && !d_end {
        return text.contains(term);
    }
    occurrences(text, term).any(|at| {
        !(d_start && text[..at].chars().next_back().is_some_and(decimal_digit))
            && !(d_end && text[at + term.len()..].chars().next().is_some_and(decimal_digit))
    })
}
/// Ask's whole-word rule for `term` found at byte `at` of `text`: no word character before it, no
/// digit beside a leading or trailing digit (Codex review 8, #1), and none after it except an
/// optional plural or possessive "s".
fn bounded(text: &str, at: usize, term: &str) -> bool {
    let word = |c: Option<char>| c.is_some_and(word_char);
    let digit = |c: Option<char>| c.is_some_and(decimal_digit);
    let before = text[..at].chars().next_back();
    let mut after = text[at + term.len()..].chars();
    let next = after.next();
    !word(before)
        && !(digit(term.chars().next()) && digit(before))
        && ((!word(next) && !(digit(term.chars().next_back()) && digit(next)))
            || (next == Some('s') && !word(after.next())))
}

/// The Latin letter a Cyrillic, Greek, small-capital or IPA letter imitates. A small hand-written
/// table in the spirit of UTS #39's confusables, not the whole of it. Capitals map to capitals, so
/// Greek capital eta (H) and small eta (n) stay apart until `fold` lowercases.
fn lookalike(c: char) -> Option<char> {
    Some(match c {
        // Cyrillic capitals: А В Е Ѕ І Ӏ Ј К М Н Һ О Р С Т У Ү Х Ԛ Ԝ Ѵ
        '\u{410}' => 'A',
        '\u{412}' => 'B',
        '\u{415}' => 'E',
        '\u{405}' => 'S',
        '\u{406}' | '\u{4c0}' => 'I',
        '\u{408}' => 'J',
        '\u{41a}' => 'K',
        '\u{41c}' => 'M',
        '\u{41d}' | '\u{4ba}' => 'H',
        '\u{41e}' => 'O',
        '\u{420}' => 'P',
        '\u{421}' => 'C',
        '\u{422}' => 'T',
        '\u{423}' | '\u{4ae}' => 'Y',
        '\u{425}' => 'X',
        '\u{51a}' => 'Q',
        '\u{51c}' => 'W',
        '\u{474}' => 'V',
        // Cyrillic small letters: а в ь г е к м н һ о п р с т у ү х ѕ і ӏ ј ԁ ԛ ԝ ѵ
        '\u{430}' => 'a',
        '\u{432}' | '\u{44c}' => 'b',
        '\u{433}' => 'r',
        '\u{435}' => 'e',
        '\u{43a}' => 'k',
        '\u{43c}' => 'm',
        '\u{43d}' | '\u{4bb}' => 'h',
        '\u{43e}' => 'o',
        '\u{43f}' => 'n',
        '\u{440}' => 'p',
        '\u{441}' => 'c',
        '\u{442}' => 't',
        '\u{443}' | '\u{4af}' => 'y',
        '\u{445}' => 'x',
        '\u{455}' => 's',
        '\u{456}' => 'i',
        '\u{4cf}' => 'l',
        '\u{458}' => 'j',
        '\u{501}' => 'd',
        '\u{51b}' => 'q',
        '\u{51d}' => 'w',
        '\u{475}' => 'v',
        // Greek capitals: Α Β Ε Ζ Η Ι Ϳ Κ Μ Ν Ο Ρ Τ Υ Χ
        '\u{391}' => 'A',
        '\u{392}' => 'B',
        '\u{395}' => 'E',
        '\u{396}' => 'Z',
        '\u{397}' => 'H',
        '\u{399}' => 'I',
        '\u{37f}' => 'J',
        '\u{39a}' => 'K',
        '\u{39c}' => 'M',
        '\u{39d}' => 'N',
        '\u{39f}' => 'O',
        '\u{3a1}' => 'P',
        '\u{3a4}' => 'T',
        '\u{3a5}' => 'Y',
        '\u{3a7}' => 'X',
        // Greek small letters: α γ ε η ι ϳ κ μ υ ν ο ρ τ χ ω
        '\u{3b1}' => 'a',
        '\u{3b3}' => 'y',
        '\u{3b5}' => 'e',
        '\u{3b7}' => 'n',
        '\u{3b9}' => 'i',
        '\u{3f3}' => 'j',
        '\u{3ba}' => 'k',
        '\u{3bc}' | '\u{3c5}' => 'u',
        '\u{3bd}' => 'v',
        '\u{3bf}' => 'o',
        '\u{3c1}' => 'p',
        '\u{3c4}' => 't',
        '\u{3c7}' => 'x',
        '\u{3c9}' => 'w',
        // Latin small capitals and IPA letters: ᴀ ɑ ʙ ᴄ ᴅ ᴇ ꜰ ɢ ɡ ʜ ɪ ɩ ᴊ ᴋ ʟ ᴍ ɴ ᴏ ᴘ ʀ ꜱ ᴛ ᴜ ᴠ ʋ ᴡ ʏ ᴢ
        '\u{1d00}' | '\u{251}' => 'a',
        '\u{299}' => 'b',
        '\u{1d04}' => 'c',
        '\u{1d05}' => 'd',
        '\u{1d07}' => 'e',
        '\u{a730}' => 'f',
        '\u{262}' | '\u{261}' => 'g',
        '\u{29c}' => 'h',
        '\u{26a}' | '\u{269}' => 'i',
        '\u{1d0a}' => 'j',
        '\u{1d0b}' => 'k',
        '\u{29f}' => 'l',
        '\u{1d0d}' => 'm',
        '\u{274}' => 'n',
        '\u{1d0f}' => 'o',
        '\u{1d18}' => 'p',
        '\u{280}' => 'r',
        '\u{a731}' => 's',
        '\u{1d1b}' => 't',
        '\u{1d1c}' => 'u',
        '\u{1d20}' | '\u{28b}' => 'v',
        '\u{1d21}' => 'w',
        '\u{28f}' => 'y',
        '\u{1d22}' => 'z',
        _ => return None,
    })
}
/// The comparison form with lookalike letters read as the Latin letters they imitate, or None
/// when the text has none (the common case, so the extra variant costs one scan).
fn lookalike_fold(text: &str) -> Option<String> {
    let compat = ComposingNormalizerBorrowed::new_nfkc().normalize(text);
    if !compat.chars().any(|c| lookalike(c).is_some()) {
        return None;
    }
    let latin: String = compat.chars().map(|c| lookalike(c).unwrap_or(c)).collect();
    Some(fold_compat(&latin))
}

/// A letter as it is read when no ordinary word has it: an accent, a stroke, a look-alike or a combining mark.
fn odd_letter(raw: char) -> bool {
    let c = read_as(raw, false);
    let skipped = invisible(c)
        || matches!(
            category(c),
            GeneralCategory::Format | GeneralCategory::PrivateUse
        );
    !skipped
        && (GeneralCategoryGroup::Mark.contains(category(c))
            || word_char(c)
                && (c != raw
                    || !fold_compat(c.encode_utf8(&mut [0; 4]))
                        .chars()
                        .eq(c.to_lowercase())))
}
/// Whether a name, or what is typed, has a letter no ordinary word has ("Sundáy"; core/src/service-names.ts `accented`): such a
/// name is judged as it is written, before any folding (Codex review 15, #2).
fn accented(text: &str) -> bool {
    !text.is_ascii() && compat_form(text).chars().any(odd_letter)
}

/// Weekday and month names (core/src/ask.ts CALENDAR_WORDS): under the prose rule a name only
/// beside another part of the same member's name.
const CALENDAR_WORDS: [&str; 19] = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];
/// Words before which a following "'s" is a contraction ("it's", "let's"), never a possessive.
const S_CONTRACTED: [&str; 13] = [
    "it", "that", "what", "who", "there", "here", "he", "she", "let", "where", "how", "when", "why",
];
/// A part the prose rule reads only beside the rest of a member's name: a calendar word, or
/// "church" (Ozzie's own term "Church rules").
fn beside_only(part: &str) -> bool {
    CALENDAR_WORDS.contains(&part) || part == "church"
}
/// What never stands between two parts of one name: a line's or a question's end (core/src/draft-request.ts APART).
fn apart(c: char) -> bool {
    line_break(c) || matches!(c, '?' | '!')
}
/// What may stand between two parts of one person's name, folded (core/src/draft-request.ts BESIDE).
fn neighbour_gap(gap: &str) -> bool {
    (1..=3).contains(&gap.chars().count())
        && !gap.contains(|c: char| letter_or_number(c) || apart(c) || matches!(c, '[' | ']'))
}
/// One word of a text as the prose rule reads it: folded, and whether its first letter is a
/// capital (Lu or Lt, after NFKC).
struct Word {
    folded: String,
    capital: bool,
    /// Typed with a letter no ordinary word has (`accented`).
    odd: bool,
}
/// The words of a text (runs of `word_char`, with the marks that follow a letter) and the folded
/// gaps around them: `gaps[i]` stands before `words[i]`, and `gaps[words.len()]` after the last.
/// Invisible and format characters are dropped first, as `fold` drops them, so they neither split
/// nor join a word here.
fn prose_words(text: &str) -> (Vec<Word>, Vec<String>) {
    let compat = ComposingNormalizerBorrowed::new_nfkc().normalize(text);
    let (mut words, mut gaps) = (Vec::new(), Vec::new());
    let (mut word, mut gap) = (String::new(), String::new());
    let flush = |word: &mut String, words: &mut Vec<Word>| {
        let capital = word.chars().next().is_some_and(|c| {
            matches!(
                category(c),
                GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter
            )
        });
        words.push(Word {
            folded: fold_compat(word),
            capital,
            odd: word.chars().any(odd_letter),
        });
        word.clear();
    };
    for c in compat.chars() {
        if invisible(c)
            || matches!(
                category(c),
                GeneralCategory::Format | GeneralCategory::PrivateUse
            )
        {
            continue;
        }
        let mark = GeneralCategoryGroup::Mark.contains(category(c));
        if word_char(c) || (mark && !word.is_empty()) {
            if word.is_empty() {
                gaps.push(fold_compat(&std::mem::take(&mut gap)));
            }
            word.push(c);
        } else {
            if !word.is_empty() {
                flush(&mut word, &mut words);
            }
            gap.push(c);
        }
    }
    if !word.is_empty() {
        flush(&mut word, &mut words);
    }
    gaps.push(fold_compat(&gap));
    (words, gaps)
}
/// A contraction directly after `term` (the word at `at`, read without a plural "s"): an
/// apostrophe, then n't's t, ll, d, ve, re or m, or s after it, that, what … (core/src/ask.ts
/// `contracted`).
fn contracted(words: &[Word], gaps: &[String], at: usize, term: &str) -> bool {
    let Some(suffix) = words.get(at + 1).map(|w| w.folded.as_str()) else {
        return false;
    };
    gaps[at + 1] == "'"
        && (["ll", "d", "ve", "re", "m"].contains(&suffix)
            || (suffix == "t" && term.ends_with('n'))
            || (suffix == "s" && S_CONTRACTED.contains(&term)))
}

/// How far apart the letters of a spelled-out name may be.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Gaps {
    /// Ask's rule, shared with the webview: one or two of " .-_'·" for three-letter terms, one to
    /// three of anything but letters, numbers and line breaks for longer ones.
    Ask,
    /// The agent path, where text is free to span lines: up to four of " \t\r\n.-_'·/|*~+" for
    /// three-letter terms ("S -- a -- m"), and up to eight of anything but letters and numbers,
    /// line breaks included, for longer ones ("R\ni\nl\ne\ny").
    Wide,
}
impl Gaps {
    fn allows(self, gap: &str, term_len: usize) -> bool {
        let len = gap.chars().count();
        match (self, term_len) {
            (Self::Ask, 3) => {
                (1..=2).contains(&len) && gap.chars().all(|c| " .-_'\u{b7}".contains(c))
            }
            (Self::Ask, _) => {
                (1..=3).contains(&len)
                    && gap.chars().all(|c| !letter_or_number(c) && !line_break(c))
            }
            (Self::Wide, 3) => {
                (1..=4).contains(&len) && gap.chars().all(|c| " \t\r\n.-_'\u{b7}/|*~+".contains(c))
            }
            (Self::Wide, _) => (1..=8).contains(&len) && gap.chars().all(|c| !letter_or_number(c)),
        }
    }
}

/// Ask's terms, arranged so a text is read once rather than once per term.
#[derive(Clone, Default)]
struct Terms {
    all: BTreeSet<String>,
    /// Terms that start with a word character, by that leading run of word characters: a whole-word
    /// match can only start where the text's own run of word characters is the same (or the same
    /// with a plural "s").
    by_lead: HashMap<String, Vec<String>>,
    /// Terms of unspaced scripts, found anywhere.
    unspaced: Vec<String>,
    /// Terms that start with anything else, checked occurrence by occurrence.
    rest: Vec<String>,
    /// Letters-and-numbers forms of spaced terms of three or more characters, for names spelled
    /// out one letter at a time.
    spelled: BTreeSet<String>,
}
impl Terms {
    fn insert(&mut self, term: String) {
        if !self.all.insert(term.clone()) {
            return;
        }
        let compact: String = term.chars().filter(|&c| letter_or_number(c)).collect();
        if !unspaced(&compact) && compact.chars().count() >= 3 {
            self.spelled.insert(compact);
        }
        if unspaced(&term) {
            self.unspaced.push(term);
            return;
        }
        let lead: String = term.chars().take_while(|&c| word_char(c)).collect();
        if lead.is_empty() {
            self.rest.push(term);
        } else {
            self.by_lead.entry(lead).or_default().push(term);
        }
    }
    /// Any term as a whole word (or anywhere, for unspaced scripts). `text` is in comparison form.
    fn whole_word(&self, text: &str) -> bool {
        self.whole_word_where(text, &|_| true)
    }
    /// `whole_word` over the terms `keep` accepts.
    fn whole_word_where(&self, text: &str, keep: &dyn Fn(&str) -> bool) -> bool {
        if self
            .unspaced
            .iter()
            .any(|term| keep(term) && unspaced_bounded(text, term))
            || self
                .rest
                .iter()
                .any(|term| keep(term) && occurrences(text, term).any(|at| bounded(text, at, term)))
        {
            return true;
        }
        let mut previous: Option<char> = None;
        for (at, c) in text.char_indices() {
            let starts = word_char(c) && !previous.is_some_and(word_char);
            previous = Some(c);
            if !starts {
                continue;
            }
            let end = text[at..]
                .char_indices()
                .find(|&(_, c)| !word_char(c))
                .map_or(text.len(), |(i, _)| at + i);
            let lead = &text[at..end];
            let hit = std::iter::once(lead)
                .chain(lead.strip_suffix('s'))
                .filter_map(|key| self.by_lead.get(key))
                .flatten()
                .any(|term| {
                    keep(term) && text[at..].starts_with(term.as_str()) && bounded(text, at, term)
                });
            if hit {
                return true;
            }
        }
        false
    }
    /// Three or more one-character words in a row, separated by gaps `gaps` allows, whose letters
    /// hold a term; a digit or an unspaced script ends a word (`run_spans`: "R i l e y2"). `folded`
    /// is already in comparison form.
    fn spelled_out(&self, folded: &str, gaps: Gaps) -> bool {
        let tokens = run_spans(folded);
        let single = |(a, b): (usize, usize)| folded[a..b].chars().count() == 1;
        if !tokens.windows(3).any(|w| w.iter().all(|&t| single(t))) {
            return false;
        }
        let runs = |term_len: usize| {
            let mut found: Vec<String> = Vec::new();
            let mut i = 0;
            while i < tokens.len() {
                let mut j = i;
                while j + 1 < tokens.len()
                    && single(tokens[j])
                    && single(tokens[j + 1])
                    && gaps.allows(&folded[tokens[j].1..tokens[j + 1].0], term_len)
                {
                    j += 1;
                }
                if j - i >= 2 {
                    found.push(tokens[i..=j].iter().map(|&(a, b)| &folded[a..b]).collect());
                }
                i = j + 1;
            }
            found
        };
        let (three, longer) = (runs(3), runs(4));
        self.spelled.iter().any(|compact| {
            let runs = if compact.chars().count() == 3 {
                &three
            } else {
                &longer
            };
            runs.iter()
                .any(|letters| letters.contains(compact.as_str()))
        })
    }
    fn found(&self, folded: &str, gaps: Gaps) -> bool {
        self.whole_word(folded) || self.spelled_out(folded, gaps)
    }
}

/// Rewording's rule (`present`) over one term set. `text` is in comparison form.
fn reword_hit(text: &str, terms: &BTreeSet<String>) -> bool {
    let spaced = spaced(text);
    let compact: String = text.chars().filter(|&c| letter_or_number(c)).collect();
    terms.iter().any(|term| {
        let long = unspaced(term) || term.chars().count() >= 4;
        if long && compact.contains(term.as_str()) {
            return true;
        }
        if unspaced(term) || term.chars().count() >= 3 {
            return text.contains(term.as_str()) || spaced.contains(term.as_str());
        }
        text.match_indices(term.as_str()).any(|(at, _)| {
            let before = text[..at].chars().next_back();
            let after = text[at + term.len()..].chars().next();
            !before.is_some_and(letter) && !after.is_some_and(letter)
        })
    })
}

/// A joining token treated as one on both sides of the comparison: "&" or "+" (`Sym`) or
/// standalone whole-word "and" (`Word`; Codex review 8, #2).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Conj {
    Sym,
    Word,
}
/// Exact joiner token recorded inside a compiled pattern's middle joiner slot.
#[derive(Clone, Copy, PartialEq, Eq)]
enum ConjTok {
    Amp,
    Plus,
    And,
}
/// One watched service's name as core/src/service-names.ts reads it: its words (runs of spaced
/// letters, decimal digits, or middle joiner slots, look-alike letters read as Latin, folded) and
/// whether each is written with a capital; or, in a script written without spaces, the whole folded name.
#[derive(Clone)]
struct ServiceName {
    words: Vec<String>,
    /// 0 for a content word (including literal edge/lone "and"); >= 1 for a middle joiner slot's count.
    conj: Vec<usize>,
    digit: Vec<bool>,
    stuck: Vec<bool>,
    caps: Vec<bool>,
    key: String,
    anywhere: Option<String>,
    /// Has a sign and its words are only one day, date or time: counts only with its sign.
    sign_only: bool,
    /// Written with a letter no ordinary word has (`accented`).
    odd: bool,
    /// No number stands in it, or it is one date (`prose`): only then may its everyday words ask for their capitals (Codex review 16, #3).
    prose: bool,
    /// Leading and trailing marks around the name's words, so a calendar word with a mark ("Sunday +") still counts when typed with it.
    lead: String,
    trail: String,
    /// Its letters and middle joiner slots, for its other spellings (`respelled`).
    pattern: Vec<ServiceLetter>,
    /// A name with a sign in it ("🎸", "🎸 Sunday") as its signs, letters and joiner slots in a row; empty for any other.
    signed: Vec<ServiceLetter>,
}
impl ServiceName {
    /// What two names are the same service by (visibly distinct names keep distinct keys; Codex review 9, M1).
    fn key(&self) -> String {
        self.key.clone()
    }
}
/// The one normal form shared with core/src/draft-request.ts `compatForm` (Codex review 10, #H1,
/// #H2): NFKC, with any non-letter/non-mark character whose NFKC holds two or more letters
/// ("™" → "TM", "Ⅳ" → "IV", "㎏" → "kg") kept apart from letters it touches so it stays its own
/// word while one-letter forms ("Ⓡ" → "R") stay joined. Pure ASCII borrows untouched.
fn compat_form(text: &str) -> std::borrow::Cow<'_, str> {
    if text.is_ascii() {
        return std::borrow::Cow::Borrowed(text);
    }
    let nfkc = ComposingNormalizerBorrowed::new_nfkc();
    let mark = |c: char| GeneralCategoryGroup::Mark.contains(category(c));
    let invis = |c: char| {
        invisible(c)
            || matches!(
                category(c),
                GeneralCategory::Format | GeneralCategory::PrivateUse
            )
    };
    let mut chunks: Vec<(String, bool, bool)> = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(first) = chars.next() {
        let mut expanded = nfkc.normalize(first.encode_utf8(&mut [0; 4])).into_owned();
        // Decided by the leading character alone, before any combining or voicing mark joins it (Codex review 11, #H1).
        let sym_word = !letter(first)
            && !mark(first)
            && expanded.chars().filter(|&c| letter(c)).count() >= 2;
        // Join any character whose NFKC interacts with the piece before it, or any mark / mark-only NFKC (half-width voicing marks, Hangul jamo, combining marks).
        while let Some(&next) = chars.peek() {
            if next.is_ascii() {
                break;
            }
            let mut buf = [0u8; 4];
            let next_norm = nfkc.normalize(next.encode_utf8(&mut buf));
            let mut both = String::with_capacity(expanded.len() + next_norm.len());
            both.push_str(&expanded);
            both.push_str(&next_norm);
            let joined = nfkc.normalize(&both);
            if joined == both
                && !mark(next)
                && !(!next_norm.is_empty() && next_norm.chars().all(mark))
            {
                break;
            }
            expanded = joined.into_owned();
            chars.next();
        }
        let is_invis = expanded.is_empty() || expanded.chars().all(invis);
        chunks.push((expanded, sym_word, is_invis));
    }
    let mut out = String::with_capacity(text.len());
    let mut last_visible: Option<char> = None;
    for k in 0..chunks.len() {
        let (ref expanded, sym_word, is_invis) = chunks[k];
        if sym_word {
            let first_out = expanded.chars().next();
            let last_out = expanded.chars().next_back();
            let next_out = chunks[k + 1..]
                .iter()
                .find(|(_, _, inv)| !*inv)
                .and_then(|(s, _, _)| s.chars().next());
            let lead_space = first_out.is_some_and(letter)
                && last_visible.is_some_and(|c| letter(c) || mark(c));
            let trail_space = last_out.is_some_and(letter) && next_out.is_some_and(letter);
            if lead_space {
                out.push(' ');
            }
            out.push_str(expanded);
            if trail_space {
                out.push(' ');
                last_visible = Some(' ');
            } else if !is_invis {
                last_visible = last_out.or(last_visible);
            }
        } else {
            out.push_str(expanded);
            if !is_invis {
                last_visible = expanded.chars().next_back().or(last_visible);
            }
        }
    }
    std::borrow::Cow::Owned(out)
}
/// Visibly-exact service identity key: shared normal form, invisible/format stripped, brackets unified,
/// apostrophes/dashes unified, whitespace collapsed, lowercased (mirrors TS `normExact`; Codex review 9, M1; review 10, #H1).
fn norm_exact(text: &str) -> String {
    let compat = compat_form(text.trim());
    let cleaned: String = compat
        .chars()
        .filter(|&c| {
            !invisible(c)
                && !matches!(
                    category(c),
                    GeneralCategory::Format | GeneralCategory::PrivateUse
                )
        })
        .map(|c| match c {
            '[' => '(',
            ']' => ')',
            '\u{2018}' | '\u{2019}' | '\u{2BC}' | '\u{2B9}' | '`' | '\u{B4}' => '\'',
            '\u{2010}'..='\u{2015}' | '\u{2212}' => '-',
            c => c,
        })
        .collect();
    cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
/// Trims leading/trailing symbol joiners, keeps edge/lone "and" literal, collapses middle joiner runs
/// with their count, and sets `stuck` only between non-joiner tokens (mirrors TS `serviceTokens`; Codex review 9, H1).
fn service_tokens(
    raw: Vec<ServiceWord>,
    gaps: &[String],
) -> (Vec<ServiceWord>, Vec<usize>, Vec<bool>) {
    let mut lo = 0;
    let mut hi = raw.len();
    while lo < hi && raw[lo].conj == Some(Conj::Sym) {
        lo += 1;
    }
    while hi > lo && raw[hi - 1].conj == Some(Conj::Sym) {
        hi -= 1;
    }
    if lo == hi {
        return (Vec::new(), Vec::new(), Vec::new());
    }
    let slice = &raw[lo..hi];
    let (mut tokens, mut conj, mut stuck) = (Vec::new(), Vec::new(), Vec::new());
    for (i, t) in slice.iter().enumerate() {
        let is_edge_and = t.conj == Some(Conj::Word) && (i == 0 || i + 1 == slice.len());
        if t.conj.is_some() && !is_edge_and {
            if let Some(last) = conj.last_mut().filter(|c| **c > 0) {
                *last += 1;
                continue;
            }
            tokens.push(t.clone());
            conj.push(1);
            stuck.push(false);
            continue;
        }
        let mut word = t.clone();
        if is_edge_and {
            word.conj = None;
        }
        stuck.push(
            !tokens.is_empty()
                && conj.last().copied().unwrap_or(0) == 0
                && (gaps[lo + i].is_empty()
                    || (tokens.last().is_some_and(|prev| prev.digit)
                        && word.digit
                        && (gaps[lo + i] == ":" || gaps[lo + i] == "\u{2044}"))),
        );
        tokens.push(word);
        conj.push(0);
    }
    (tokens, conj, stuck)
}
/// A watched service's name as it is looked for (core/src/service-names.ts `service`); None when it
/// has no word and no sign. `own`: letters of another script as themselves.
fn service_name(name: &str, own: bool) -> Option<ServiceName> {
    let text = compat_form(name.trim()).replace('[', "(").replace(']', ")");
    let key = norm_exact(name);
    let signed = if text.chars().any(sign) {
        pattern_of(service_letters_compat(&text, own, true))
    } else {
        Vec::new()
    };
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if unspaced(&text) {
        let anywhere = spaced(&fold_compat(&text));
        return (!anywhere.is_empty()).then(|| ServiceName {
            words: Vec::new(),
            conj: Vec::new(),
            digit: Vec::new(),
            stuck: Vec::new(),
            caps: Vec::new(),
            key,
            anywhere: Some(anywhere),
            sign_only: false,
            odd: false,
            prose: false,
            lead: String::new(),
            trail: String::new(),
            pattern: pattern_of(service_letters_compat(&collapsed, own, false)),
            signed,
        });
    }
    let (raw_words, gaps) = service_words_compat(&collapsed, own);
    let (tokens, conj, stuck) = service_tokens(raw_words, &gaps);
    if tokens.is_empty() && signed.is_empty() {
        return None;
    }
    let (lead, trail) = if tokens.is_empty() {
        (String::new(), String::new())
    } else {
        (
            collapsed[..tokens[0].start].trim().to_owned(),
            collapsed[tokens.last().unwrap().end..].trim().to_owned(),
        )
    };
    let caps: Vec<bool> = tokens.iter().map(|w| w.capital).collect();
    let digit: Vec<bool> = tokens.iter().map(|w| w.digit).collect();
    let words: Vec<String> = tokens.into_iter().map(|w| w.folded).collect();
    let odd = accented(&text);
    let sign_only = !signed.is_empty() && !odd && one_date(&words);
    let prose = prose(&words, &collapsed);
    Some(ServiceName {
        words,
        conj,
        digit,
        stuck,
        caps,
        key,
        anywhere: None,
        sign_only,
        odd,
        prose,
        lead,
        trail,
        pattern: pattern_of(service_letters_compat(&collapsed, own, false)),
        signed,
    })
}
/// One letter, digit, sign or symbol joiner of a text, folded, as core/src/service-names.ts
/// `lettersOf` reads it: typed as a capital, a digit, after something that is no part of a word
/// (`apart`), after a line break, and where a name may start or end (`edge`).
#[derive(Clone)]
struct ServiceLetter {
    folded: char,
    capital: bool,
    digit: bool,
    unspaced: bool,
    apart: bool,
    /// Whitespace stands before it, beside whatever else does.
    spaced: bool,
    line: bool,
    edge: bool,
    sym: bool,
    /// No ordinary word has it (`odd_letter`).
    odd: bool,
    conj_count: usize,
    conj_seq: Vec<ConjTok>,
}
/// A character as service names are read: the Latin letter it imitates, or, `own`, itself.
fn read_as(raw: char, own: bool) -> char {
    if own {
        raw
    } else {
        lookalike(raw).unwrap_or(raw)
    }
}
/// A sign that can be a name or part of one: an emoji, a currency sign, another symbol, or a
/// non-ASCII non-decimal number left by NFKC ("❶", "⓫"), never a plain keyboard one but "$", nor
/// a skin tone, which only changes how the sign before it looks (core/src/service-names.ts `isSign`).
fn sign(c: char) -> bool {
    category(c) == GeneralCategory::CurrencySymbol
        || !c.is_ascii()
            && c != '\u{2212}'
            && !invisible(c)
            && !('\u{1f3fb}'..='\u{1f3ff}').contains(&c)
            && matches!(
                category(c),
                GeneralCategory::OtherSymbol
                    | GeneralCategory::MathSymbol
                    | GeneralCategory::ModifierSymbol
                    | GeneralCategory::OtherNumber
                    | GeneralCategory::LetterNumber
            )
}
/// Compiles a name's `service_letters` into a pattern: trims edge &/+, keeps edge/lone "and"
/// literal, and collapses middle joiner runs into counted slots (mirrors TS `patternOf`; Codex review 9, H1).
fn pattern_of(raw: Vec<ServiceLetter>) -> Vec<ServiceLetter> {
    enum Item {
        Lit(ServiceLetter),
        Sym(ServiceLetter),
        And([ServiceLetter; 3]),
    }
    let mut items = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        if raw[i].sym {
            items.push(Item::Sym(raw[i].clone()));
            i += 1;
            continue;
        }
        if i + 2 < raw.len()
            && raw[i].folded == 'a'
            && raw[i].edge
            && raw[i + 1].folded == 'n'
            && !raw[i + 1].apart
            && !raw[i + 1].line
            && !raw[i + 1].sym
            && raw[i + 2].folded == 'd'
            && !raw[i + 2].apart
            && !raw[i + 2].line
            && !raw[i + 2].sym
            && raw.get(i + 3).is_none_or(|after| after.edge)
        {
            items.push(Item::And([
                raw[i].clone(),
                raw[i + 1].clone(),
                raw[i + 2].clone(),
            ]));
            i += 3;
            continue;
        }
        items.push(Item::Lit(raw[i].clone()));
        i += 1;
    }
    let mut lo = 0;
    let mut hi = items.len();
    while lo < hi && matches!(items[lo], Item::Sym(_)) {
        lo += 1;
    }
    while hi > lo && matches!(items[hi - 1], Item::Sym(_)) {
        hi -= 1;
    }
    if lo == hi {
        return Vec::new();
    }
    let len = hi - lo;
    let mut out: Vec<ServiceLetter> = Vec::with_capacity(len);
    for (idx, item) in items.into_iter().skip(lo).take(len).enumerate() {
        match item {
            Item::Lit(l) => out.push(l),
            Item::And(ls) if idx == 0 || idx + 1 == len => out.extend(ls),
            Item::Sym(l) => {
                let tok = if l.folded == '+' {
                    ConjTok::Plus
                } else {
                    ConjTok::Amp
                };
                if let Some(prev) = out.last_mut().filter(|p| p.conj_count > 0) {
                    prev.conj_count += 1;
                    prev.conj_seq.push(tok);
                } else {
                    out.push(ServiceLetter {
                        folded: l.folded,
                        capital: false,
                        digit: false,
                        unspaced: false,
                        apart: l.apart,
                        spaced: false,
                        line: l.line,
                        edge: true,
                        sym: false,
                        odd: false,
                        conj_count: 1,
                        conj_seq: vec![tok],
                    });
                }
            }
            Item::And([a, _, _]) => {
                if let Some(prev) = out.last_mut().filter(|p| p.conj_count > 0) {
                    prev.conj_count += 1;
                    prev.conj_seq.push(ConjTok::And);
                } else {
                    out.push(ServiceLetter {
                        folded: 'a',
                        capital: false,
                        digit: false,
                        unspaced: false,
                        apart: a.apart,
                        spaced: false,
                        line: a.line,
                        edge: true,
                        sym: false,
                        odd: false,
                        conj_count: 1,
                        conj_seq: vec![ConjTok::And],
                    });
                }
            }
        }
    }
    out
}
/// Precomputes, for every index in `typed`, the first index >= i that is not a same-line &/+ symbol.
fn sym_runs(typed: &[ServiceLetter]) -> Vec<usize> {
    let mut end = vec![typed.len(); typed.len() + 1];
    for i in (0..typed.len()).rev() {
        end[i] = if typed[i].sym && !typed[i].line {
            end[i + 1]
        } else {
            i
        };
    }
    end
}
/// Aligns `pattern` against `typed` starting at `at`; each middle joiner slot matches any &/+ run
/// and 0..=conj_count "and"s (mirrors TS `align`; Codex review 9, H1).
fn align(
    pattern: &[ServiceLetter],
    typed: &[ServiceLetter],
    sym_end: &[usize],
    at: usize,
    mut shared_failed: Option<&mut [u8]>,
) -> Option<(usize, bool, Vec<usize>)> {
    let pn = pattern.len();
    if pn == 0
        || at >= typed.len()
        || typed[at].sym
        || (!typed[at].edge && !pattern[0].unspaced)
    {
        return None;
    }
    let mut mapped = vec![0usize; pn];
    let stride = typed.len() + 1;
    #[allow(clippy::too_many_arguments)]
    fn step(
        pattern: &[ServiceLetter],
        typed: &[ServiceLetter],
        sym_end: &[usize],
        pi: usize,
        ti: usize,
        conj_changed: bool,
        mapped: &mut [usize],
        shared_failed: &mut Option<&mut [u8]>,
        stride: usize,
    ) -> Option<(usize, bool)> {
        let pn = pattern.len();
        if pi == pn {
            let ends = |j: usize| typed.get(j).is_none_or(|l| l.edge);
            let next = |j: usize| typed.get(j).filter(|l| !l.sym).map(|l| l.folded);
            if pattern[pn - 1].unspaced || ends(ti) {
                return Some((ti, conj_changed));
            }
            if next(ti) == Some('s') && ends(ti + 1) {
                return Some((ti + 1, conj_changed));
            }
            if next(ti) == Some('e') && next(ti + 1) == Some('s') && ends(ti + 2) {
                return Some((ti + 2, conj_changed));
            }
            return None;
        }
        let key = pi * stride + ti;
        if pi > 0 && shared_failed.as_deref().is_some_and(|f| f[key] != 0) {
            return None;
        }
        let p = &pattern[pi];
        if p.conj_count > 0 {
            let mut stops: Vec<(usize, bool)> = Vec::with_capacity(p.conj_count + 1);
            let mut seq: Vec<ConjTok> = Vec::with_capacity(p.conj_seq.len());
            let mut cur = ti;
            let mut overflow = false;
            let eat_syms = |cur: &mut usize, seq: &mut Vec<ConjTok>, overflow: &mut bool| {
                let next = sym_end[*cur];
                if !*overflow && next - *cur <= p.conj_seq.len().saturating_sub(seq.len()) {
                    for l in &typed[*cur..next] {
                        seq.push(if l.folded == '+' {
                            ConjTok::Plus
                        } else {
                            ConjTok::Amp
                        });
                    }
                } else if next > *cur {
                    *overflow = true;
                }
                *cur = next;
            };
            eat_syms(&mut cur, &mut seq, &mut overflow);
            stops.push((cur, !overflow && seq == p.conj_seq));
            for _ in 0..p.conj_count {
                if cur + 2 < typed.len()
                    && !typed[cur].line
                    && !typed[cur].sym
                    && typed[cur].folded == 'a'
                    && !typed[cur + 1].line
                    && !typed[cur + 1].sym
                    && typed[cur + 1].folded == 'n'
                    && !typed[cur + 2].line
                    && !typed[cur + 2].sym
                    && typed[cur + 2].folded == 'd'
                {
                    if !overflow && seq.len() < p.conj_seq.len() {
                        seq.push(ConjTok::And);
                    } else {
                        overflow = true;
                    }
                    cur += 3;
                    eat_syms(&mut cur, &mut seq, &mut overflow);
                    stops.push((cur, !overflow && seq == p.conj_seq));
                } else {
                    break;
                }
            }
            let want_cap = pi + 1 < pn && pattern[pi + 1].capital;
            stops.sort_by(|&(to_a, ex_a), &(to_b, ex_b)| {
                ex_b.cmp(&ex_a)
                    .then_with(|| {
                        let ca = want_cap && typed.get(to_a).is_some_and(|t| t.capital);
                        let cb = want_cap && typed.get(to_b).is_some_and(|t| t.capital);
                        cb.cmp(&ca)
                    })
                    .then_with(|| to_b.cmp(&to_a))
            });
            for (to, exact) in stops {
                if let Some(hit) = step(
                    pattern,
                    typed,
                    sym_end,
                    pi + 1,
                    to,
                    conj_changed || !exact,
                    mapped,
                    shared_failed,
                    stride,
                ) {
                    return Some(hit);
                }
            }
            if pi > 0
                && let Some(f) = shared_failed.as_deref_mut()
            {
                f[key] = 1;
            }
            return None;
        }
        let pos = if pi > 0 && pattern[pi - 1].conj_count == 0 {
            sym_end[ti]
        } else {
            ti
        };
        if let Some(t) = typed.get(pos)
            && !t.sym
            && t.folded == p.folded
            && (pi == 0 || !t.line)
        {
            mapped[pi] = pos;
            if let Some(hit) = step(
                pattern,
                typed,
                sym_end,
                pi + 1,
                pos + 1,
                conj_changed,
                mapped,
                shared_failed,
                stride,
            ) {
                return Some(hit);
            }
        }
        if pi > 0
            && let Some(f) = shared_failed.as_deref_mut()
        {
            f[key] = 1;
        }
        None
    }
    let (end_ti, conj_changed) = step(
        pattern,
        typed,
        sym_end,
        0,
        at,
        false,
        &mut mapped,
        &mut shared_failed,
        stride,
    )?;
    Some((end_ti, conj_changed, mapped))
}
/// Whether a name with a sign in it (`pattern`: its signs, letters and joiners) is in a text
/// (`typed`, read with its signs): all of it in a row, in any case, never over a line break, "&",
/// "+" and "and" alike, the last word with a plural.
fn signed(typed: &[ServiceLetter], sym_end: &[usize], pattern: &[ServiceLetter]) -> bool {
    if pattern.is_empty() {
        return false;
    }
    let mut failed = pattern
        .iter()
        .any(|l| l.conj_count > 0)
        .then(|| vec![0u8; pattern.len() * (typed.len() + 1)]);
    let first = pattern[0].folded;
    (0..typed.len()).any(|at| {
        !typed[at].sym
            && typed[at].folded == first
            && align(pattern, typed, sym_end, at, failed.as_deref_mut()).is_some()
    })
}
/// The letters, digits and symbol joiners (&, +) of an already-normalized (`compat_form`) text,
/// one by one, whatever stands between them; `signs`: its signs too, each a word of its own.
fn service_letters_compat(compat: &str, own: bool, signs: bool) -> Vec<ServiceLetter> {
    let mut out: Vec<ServiceLetter> = Vec::new();
    let (mut apart, mut line, mut quote) = (true, false, false);
    let mut spaced = false;
    for raw in compat.chars() {
        if signs {
            if !apart
                && out.last().is_some_and(|b| sign(b.folded))
                && (('\u{1f3fb}'..='\u{1f3ff}').contains(&raw)
                    || invisible(raw)
                    || GeneralCategoryGroup::Mark.contains(category(raw)))
            {
                continue;
            }
            if sign(raw) {
                out.push(ServiceLetter {
                    folded: raw,
                    capital: false,
                    digit: false,
                    unspaced: true,
                    apart,
                    spaced,
                    line,
                    edge: true,
                    sym: false,
                    odd: false,
                    conj_count: 0,
                    conj_seq: Vec::new(),
                });
                (apart, spaced, line, quote) = (false, false, false, false);
                continue;
            }
        }
        let c = read_as(raw, own);
        if c == '&' || c == '+' {
            out.push(ServiceLetter {
                folded: c,
                capital: false,
                digit: false,
                unspaced: false,
                apart,
                spaced,
                line,
                edge: true,
                sym: true,
                odd: false,
                conj_count: 0,
                conj_seq: Vec::new(),
            });
            (apart, spaced, line, quote) = (true, false, false, false);
            continue;
        }
        if invisible(c)
            || matches!(
                category(c),
                GeneralCategory::Format | GeneralCategory::PrivateUse
            )
            || (GeneralCategoryGroup::Mark.contains(category(c))
                && !apart
                && out.last().is_some_and(|b| !b.sym))
        {
            if let Some(before) = out.last_mut() {
                before.odd |= odd_letter(raw);
            }
            continue;
        }
        if apostrophe(c) && !apart {
            quote = true;
            continue;
        }
        let capital = matches!(
            category(c),
            GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter
        );
        for folded in fold_compat(c.encode_utf8(&mut [0; 4])).chars() {
            if folded == '&' || folded == '+' {
                out.push(ServiceLetter {
                    folded,
                    capital: false,
                    digit: false,
                    unspaced: false,
                    apart,
                    spaced,
                    line,
                    edge: true,
                    sym: true,
                    odd: false,
                    conj_count: 0,
                    conj_seq: Vec::new(),
                });
                (apart, spaced, line, quote) = (true, false, false, false);
                continue;
            }
            let digit = decimal_digit(folded);
            if !letter(folded) && !digit {
                apart = true;
                spaced |= folded.is_whitespace();
                line |= line_break(folded);
                continue;
            }
            let unspaced = !digit && unspaced_char(folded);
            let edge = apart
                || quote
                || unspaced
                || out.last().is_none_or(|before| {
                    before.digit != digit || before.unspaced || before.sym
                });
            out.push(ServiceLetter {
                folded,
                capital,
                digit,
                unspaced,
                apart,
                spaced,
                line,
                edge,
                sym: false,
                odd: odd_letter(raw),
                conj_count: 0,
                conj_seq: Vec::new(),
            });
            (apart, spaced, line, quote) = (false, false, false, false);
        }
    }
    out
}
/// A day, a month, a time or a small number (core/src/service-names.ts `dated`).
fn dated(word: &str) -> bool {
    let calendar = |w: &str| CALENDAR_WORDS.contains(&w);
    let number = !word.is_empty() && word.chars().all(decimal_digit);
    let digits = word.chars().count();
    calendar(word)
        || word.strip_suffix('s').is_some_and(calendar)
        || half_day(word)
        || number
            && (digits <= 2
                || digits == 4
                    && word.is_ascii()
                    && (word.starts_with("19") || word.starts_with("20")))
}
/// Whether a name's words are only one day, date or time (core/src/service-names.ts `namedByTimeOnly`, looser: "5-6" is as one here). Two weekdays, two
/// months, two halves of the day or more numbers than a date has are joined ones ("Sunday & Wednesday", "6pm-8pm"), a name (Codex review 15, #1).
fn one_date(words: &[String]) -> bool {
    let count = |of: &dyn Fn(&str) -> bool| words.iter().filter(|w| of(w)).count();
    let day = |w: &str| w.trim_end_matches('s').ends_with("day");
    let month = |w: &str| dated(w) && !day(w) && w.chars().all(char::is_alphabetic) && !half_day(w);
    words.iter().all(|w| dated(w))
        && count(&day) <= 1
        && count(&month) <= 1
        && count(&half_day) <= 1
        && count(&|w| w.chars().all(decimal_digit)) <= 3
}
/// Whether a name's everyday words may ask for their capitals (core/src/service-names.ts `Service.prose`): no number stands in
/// it, or it is a date, its month with one day and at most its weekday and its year, with no mark but a comma or a period. (Of a time no word has a capital to ask for:
/// "AM" is no everyday word.) So "room 7", "week 2" and "sunday 22" are those services in any case (Codex review 16, #3).
fn prose(words: &[String], name: &str) -> bool {
    let numbers: Vec<u32> = words.iter().filter(|w| w.chars().all(decimal_digit)).map(|w| w.parse().unwrap_or(0)).collect();
    let month = |w: &str| CALENDAR_WORDS[7..].contains(&w);
    numbers.is_empty()
        || one_date(words)
            && name.chars().all(|c| c.is_alphanumeric() || c.is_whitespace() || matches!(c, ',' | '.'))
            && words.iter().any(|w| month(w))
            && (1..=31).contains(numbers.iter().min().unwrap_or(&0))
            && numbers.iter().filter(|n| **n < 1900).count() == 1
}
fn half_day(word: &str) -> bool {
    word == "am" || word == "pm"
}
/// Whether a service's whole name is in a text in another spelling (core/src/service-names.ts
/// `heldMatches`, as `serviceMatches` takes it): letter by letter ("C 3", "S u n r i s e"), broken
/// inside a word when it has six letters or more (four with a hyphen and no space, "set-up"; any at a capital inside it, "Pre K"), or with "&"/"+"/"and" swapped; the last two of a
/// name made only of everyday words (`daily`) with its capitals, and so is a spelled one under four
/// letters. Never over a line break.
fn respelled(
    typed: &[ServiceLetter],
    sym_end: &[usize],
    service: &ServiceName,
    daily: bool,
) -> bool {
    let unspaced = service.anywhere.is_some();
    // (Only digits, three or more and not written as a date or a time, "2026" or "35-49": a name, never a date; Codex review 17, #1.)
    let number = service.words.iter().map(|w| w.chars().count()).sum::<usize>() >= 3 && service.words.iter().all(|w| w.chars().all(decimal_digit)) && !service.key.contains(['/', ':', '.']);
    let ordinary = !unspaced && !number && one_date(&service.words);
    if service.sign_only
        || service.pattern.is_empty()
        || (!unspaced && service.words.is_empty())
        || (ordinary && !service.odd)
    {
        return false;
    }
    let pattern = &service.pattern;
    let orig_idx: Vec<usize> = (0..pattern.len())
        .filter(|&i| pattern[i].conj_count == 0)
        .collect();
    let n = orig_idx.len();
    if n == 0 {
        return false;
    }
    let starts: Vec<usize> = (0..n)
        .filter(|&i| {
            i == 0
                || pattern[orig_idx[i]].apart
                || orig_idx[i] > orig_idx[i - 1] + 1
                || pattern[orig_idx[i]].digit != pattern[orig_idx[i - 1]].digit
        })
        .collect();
    let mut failed = pattern
        .iter()
        .any(|l| l.conj_count > 0)
        .then(|| vec![0u8; pattern.len() * (typed.len() + 1)]);
    let first_ch = pattern[0].folded;
    (0..typed.len()).any(|at| {
        if typed[at].sym || typed[at].folded != first_ch {
            return false;
        }
        let Some((_, conj_changed, mapped)) =
            align(pattern, typed, sym_end, at, failed.as_deref_mut())
        else {
            return false;
        };
        let capitals = orig_idx
            .iter()
            .all(|&oi| !pattern[oi].capital || typed[mapped[oi]].capital);
        // Typed as it is written, with its accents, it counts; without them only as its plain words would (Codex review 15, #2).
        let as_named = service.odd && orig_idx.iter().any(|&oi| typed[mapped[oi]].odd);
        if ordinary && !as_named {
            return false;
        }
        let (mut spelled, mut other) = (false, conj_changed);
        for (w, &a) in starts.iter().enumerate() {
            let b = starts.get(w + 1).copied().unwrap_or(n);
            let first = orig_idx[a];
            let apart: Vec<(usize, &ServiceLetter)> = if pattern[first].unspaced { Vec::new() } else { (a + 1..b).map(|i| (i, &typed[mapped[orig_idx[i]]])).filter(|(_, l)| l.apart).collect() };
            // Where a word may be parted at any length (core/src/service-names.ts `partedAt`; Codex review 18, #2): at a capital inside it, and before a last letter left by itself.
            let small = orig_idx[a..b].iter().any(|&oi| !pattern[oi].capital);
            let parted_at = |i: usize, l: &ServiceLetter| {
                pattern[orig_idx[i]].capital && (l.capital || small)
                    || i + 1 == b && b - a >= 4 && !"aidmst".contains(pattern[orig_idx[i]].folded)
            };
            let count = apart.len();
            if count == 0 {
                continue;
            }
            // (Only digits: three or more, each by itself, "1-0-1"; a short word: with a hyphen in it and no space, "set-up"; Codex review 17, #1, #2.)
            if count == b - a - 1
                && (!pattern[first].digit || orig_idx.iter().any(|&oi| !pattern[oi].digit) || n >= 3 && orig_idx[1..].iter().all(|&oi| typed[mapped[oi]].apart))
            {
                spelled = true;
            } else if !pattern[first].digit && (n >= 6 || apart.iter().all(|&(i, l)| parted_at(i, l) || n >= 4 && !l.spaced)) {
                other = true;
            } else {
                return false;
            }
        }
        // Two words typed as one, or letters and digits separated/joined, are another spelling — never spelled out (Codex review 9, M2).
        for &w in starts.iter().skip(1) {
            let curr = orig_idx[w];
            let prev = orig_idx[w - 1];
            let pat_apart = pattern[curr].apart || curr > prev + 1;
            let tc = mapped[curr];
            let tp = mapped[prev];
            let typ_apart = if tc == tp + 1 {
                typed[tc].apart
            } else {
                typed[tc].apart && (typed[tp + 1].apart || typed[tp + 1].sym)
            };
            if pat_apart != typ_apart {
                other = true;
            }
        }
        unspaced || as_named || spelled && (n >= 4 || !daily || capitals) || other && (!daily || capitals)
    })
}
/// One word, digit run or joining token of a text as service names are read (core/src/service-names.ts `tokenize`).
#[derive(Clone)]
struct ServiceWord {
    start: usize,
    end: usize,
    folded: String,
    capital: bool,
    /// Its letters before folding (look-alikes read as Latin), to read where each word of a part
    /// run together into it starts.
    raw: Vec<char>,
    digit: bool,
    conj: Option<Conj>,
}
/// A word typed that is two or more same-kind words of a name in a row ("Renew" for "Re-New Night",
/// "930" for "9:30 AM", "SaturdayAndC3" across literal "and") read as those words, nothing between them (core/src/service-names.ts `split`).
fn split(
    (tokens, gaps): &(Vec<ServiceWord>, Vec<String>),
    service: &ServiceName,
) -> Option<(Vec<ServiceWord>, Vec<String>)> {
    let names = &service.words;
    let mut runs: HashMap<String, (usize, usize)> = HashMap::new();
    for a in 0..names.len() {
        if service.conj[a] > 0 {
            continue;
        }
        for b in a + 2..=names.len() {
            let c = service.conj[b - 1];
            if (c > 0 && (names[b - 1] != "and" || service.digit[a]))
                || (c == 0 && service.digit[b - 1] != service.digit[a])
            {
                break;
            }
            if c > 0 {
                continue;
            }
            runs.entry(names[a..b].concat()).or_insert((a, b));
        }
    }
    let (mut words, mut between) = (Vec::new(), vec![gaps.first().cloned().unwrap_or_default()]);
    for (i, token) in tokens.iter().enumerate() {
        let after = gaps.get(i + 1).cloned().unwrap_or_default();
        if token.conj.is_some() {
            words.push(token.clone());
            between.push(after);
            continue;
        }
        let endings: &[&str] = if token.digit { &[""] } else { &["", "s", "es"] };
        let found = endings.iter().copied().find_map(|ending| {
            let run = runs.get(token.folded.strip_suffix(ending)?)?;
            Some((ending, *run))
        });
        let Some((ending, (a, b))) = found else {
            words.push(token.clone());
            between.push(after);
            continue;
        };
        let plain = token.raw.len() == token.folded.chars().count();
        let mut at = 0;
        let mut pieces: Vec<ServiceWord> = (a..b)
            .map(|m| {
                let folded = format!("{}{}", names[m], if m + 1 == b { ending } else { "" });
                let from = at;
                at += folded.chars().count();
                let raw: Vec<char> = if plain {
                    token.raw[from..at].to_vec()
                } else {
                    folded.chars().collect()
                };
                let capital = plain
                    && raw.first().is_some_and(|&c| {
                        matches!(
                            category(c),
                            GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter
                        )
                    });
                ServiceWord {
                    start: token.start,
                    end: token.end,
                    folded,
                    capital,
                    raw,
                    digit: token.digit,
                    conj: (service.conj[m] > 0).then_some(Conj::Word),
                }
            })
            .collect();
        let all = (a..b).all(|m| !service.caps[m] || pieces[m - a].capital);
        for piece in &mut pieces {
            piece.capital &= all;
        }
        let count = pieces.len();
        words.append(&mut pieces);
        between.extend((1..count).map(|_| String::new()));
        between.push(after);
    }
    (words.len() > tokens.len()).then_some((words, between))
}
/// An apostrophe as `fold` unifies them: one between two letters of a service name's word is dropped.
fn apostrophe(c: char) -> bool {
    matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{2bc}' | '\u{2b9}' | '`' | '\u{b4}')
}
/// Words that never mark out a part of a name: a possessive "s" left alone, and times of day.
const NEVER_MARKS: [&str; 3] = ["s", "am", "pm"];
/// The words of an already-normalized (`compat_form`) text for service names and the folded gaps
/// around them (`gaps[i]` before `words[i]`): spaced letters and decimal digits form separate runs
/// (Codex review 8, #1), "&", "+" and standalone "and" are joining tokens (#2), a mark continues a
/// letter word, an apostrophe between two of its letters is dropped, and look-alike letters are read as Latin.
/// Widens a match over a name's own leading/trailing marks (ignoring horizontal space; mirrors TS `matchEdge`).
fn match_edge(text: &str, at: usize, piece: &str, forward: bool) -> usize {
    if piece.is_empty() {
        return at;
    }
    let horiz = |c: char| c.is_whitespace() && !line_break(c);
    let fold_ch = |c: char| fold_compat(c.encode_utf8(&mut [0; 4]));
    if forward {
        let mut t = text[at..].char_indices().peekable();
        while t.peek().is_some_and(|&(_, c)| horiz(c)) {
            t.next();
        }
        let mut p = piece.chars().peekable();
        while let Some(pc) = p.next() {
            if horiz(pc) {
                while p.peek().is_some_and(|&c| horiz(c)) {
                    p.next();
                }
                while t.peek().is_some_and(|&(_, c)| horiz(c)) {
                    t.next();
                }
                continue;
            }
            let Some((_, tc)) = t.next() else { return at };
            if fold_ch(tc) != fold_ch(pc) {
                return at;
            }
        }
        return t.peek().map_or(text.len(), |&(i, _)| at + i);
    }
    let mut t = text[..at].char_indices().rev().peekable();
    while t.peek().is_some_and(|&(_, c)| horiz(c)) {
        t.next();
    }
    let mut p = piece.chars().rev().peekable();
    while let Some(pc) = p.next() {
        if horiz(pc) {
            while p.peek().is_some_and(|&c| horiz(c)) {
                p.next();
            }
            while t.peek().is_some_and(|&(_, c)| horiz(c)) {
                t.next();
            }
            continue;
        }
        let Some((_, tc)) = t.next() else { return at };
        if fold_ch(tc) != fold_ch(pc) {
            return at;
        }
    }
    t.peek().map_or(0, |&(i, c)| i + c.len_utf8())
}
fn service_words_compat(compat: &str, own: bool) -> (Vec<ServiceWord>, Vec<String>) {
    let (mut words, mut gaps) = (Vec::new(), Vec::new());
    let (mut word, mut gap, mut is_digit) = (String::new(), String::new(), false);
    let (mut start, mut end) = (0usize, 0usize);
    let flush = |word: &mut String,
                 is_digit: &mut bool,
                 start: usize,
                 end: usize,
                 words: &mut Vec<ServiceWord>| {
        let capital = word.chars().next().is_some_and(|c| {
            matches!(
                category(c),
                GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter
            )
        });
        let folded = fold_compat(word);
        let conj = (!*is_digit && folded == "and").then_some(Conj::Word);
        words.push(ServiceWord {
            start,
            end,
            folded,
            capital,
            raw: word.chars().collect(),
            digit: *is_digit,
            conj,
        });
        word.clear();
        *is_digit = false;
    };
    let chars: Vec<(usize, char)> = compat.char_indices().collect();
    for (at, &(byte_at, raw)) in chars.iter().enumerate() {
        let next_byte = byte_at + raw.len_utf8();
        let c = read_as(raw, own);
        if invisible(c)
            || matches!(
                category(c),
                GeneralCategory::Format | GeneralCategory::PrivateUse
            )
        {
            continue;
        }
        if !word.is_empty()
            && !is_digit
            && apostrophe(c)
            && chars
                .get(at + 1)
                .is_some_and(|&(_, next)| word_char(read_as(next, own)))
        {
            end = next_byte;
            continue;
        }
        if !word.is_empty() && !is_digit && GeneralCategoryGroup::Mark.contains(category(c)) {
            word.push(c);
            end = next_byte;
            continue;
        }
        if c == '&' || c == '+' {
            if !word.is_empty() {
                flush(&mut word, &mut is_digit, start, end, &mut words);
            }
            gaps.push(fold_compat(&std::mem::take(&mut gap)));
            words.push(ServiceWord {
                start: byte_at,
                end: next_byte,
                folded: c.to_string(),
                capital: false,
                raw: vec![c],
                digit: false,
                conj: Some(Conj::Sym),
            });
            continue;
        }
        if word_char(c) {
            if !word.is_empty() && is_digit {
                flush(&mut word, &mut is_digit, start, end, &mut words);
            }
            if word.is_empty() {
                gaps.push(fold_compat(&std::mem::take(&mut gap)));
                start = byte_at;
                is_digit = false;
            }
            word.push(c);
            end = next_byte;
        } else if decimal_digit(c) {
            if !word.is_empty() && !is_digit {
                flush(&mut word, &mut is_digit, start, end, &mut words);
            }
            if word.is_empty() {
                gaps.push(fold_compat(&std::mem::take(&mut gap)));
                start = byte_at;
                is_digit = true;
            }
            word.push(c);
            end = next_byte;
        } else {
            if !word.is_empty() {
                flush(&mut word, &mut is_digit, start, end, &mut words);
            }
            gap.push(c);
        }
    }
    if !word.is_empty() {
        flush(&mut word, &mut is_digit, start, end, &mut words);
    }
    gaps.push(fold_compat(&gap));
    (words, gaps)
}
/// A word ordinary prose uses (core/src/service-names.ts `everyday`): a common word, a weekday or
/// month, a plural of one, or a number.
fn everyday(word: &str, common: &HashSet<String>) -> bool {
    let plain = |w: &str| common.contains(w) || CALENDAR_WORDS.contains(&w);
    word.chars().all(decimal_digit) && !word.is_empty()
        || plain(word)
        || word.strip_suffix('s').is_some_and(plain)
        || word.strip_suffix("es").is_some_and(|w| common.contains(w))
}
/// The comparison form with every run of whitespace one space, trimmed.
fn spaced(folded: &str) -> String {
    folded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Remembered name terms for this session. Deliberately not Debug, Serialize or persisted.
#[derive(Clone, Default)]
pub struct NameGuard {
    /// Rewording's terms (`present`).
    terms: BTreeSet<String>,
    /// The same with lookalike letters read as Latin.
    lookalike_terms: BTreeSet<String>,
    /// Ask's terms (`present_as_word`): the same plus joined runs of parts.
    word_terms: Terms,
    /// Ask's terms with lookalike letters read as Latin.
    lookalike_word_terms: Terms,
    /// Every run of two or more consecutive parts of a name, one space between (`present_as_phrase`).
    phrases: Terms,
    /// The runs of parts a question can't hold, whatever stands between them (`run_of_parts`;
    /// core/src/ask.ts `nameRuns`): a whole name (`true`), and shorter runs of parts of two letters
    /// or more, by their first part.
    runs: HashMap<String, Vec<(Vec<String>, bool)>>,
    /// The runs of a name's parts by their first two letters, for one typed with its letters parted otherwise than recorded
    /// (`parted`): as they are, then with look-alike letters read as Latin.
    parted: [HashMap<[char; 2], Vec<PartedRun>>; 2],
    /// For each calendar word or "church" among a name's parts, every other part of that name
    /// (`present_in_prose`).
    neighbours: HashMap<String, HashSet<String>>,
    /// The watched services' own names while more than one is watched (`service_named`): with
    /// look-alike letters read as Latin, then as themselves.
    services: [Vec<ServiceName>; 2],
    /// How many watched services those names are, two that read the same counted as two.
    watched: usize,
}
/// The comparison form as words: each run of letters and numbers, one space between.
fn words(folded: &str) -> String {
    folded
        .split(|c: char| !letter_or_number(c))
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
/// The parts of a text for `run_of_parts` and `spelled_out` (core/src/ask.ts `RUN_PART`), as byte
/// ranges: runs of letters of a spaced script, of numbers, or of letters of an unspaced script,
/// each ending the others, as `word_char` has it (Codex review 7, #2).
fn run_spans(text: &str) -> Vec<(usize, usize)> {
    let kind = |c: char| {
        if letter(c) {
            Some(if unspaced_char(c) { 2 } else { 0 })
        } else {
            GeneralCategoryGroup::Number.contains(category(c)).then_some(1)
        }
    };
    let (mut out, mut last): (Vec<(usize, usize)>, Option<u8>) = (Vec::new(), None);
    for (at, c) in text.char_indices() {
        let now = kind(c);
        if let Some(span) = out.last_mut().filter(|_| now.is_some() && now == last) {
            span.1 = at + c.len_utf8();
        } else if now.is_some() {
            out.push((at, at + c.len_utf8()));
        }
        last = now;
    }
    out
}
/// Words after which a few lowercase parts of a longer name are ordinary words (core/src/ask.ts
/// `BEFORE_PROSE`, word for word).
const BEFORE_PROSE: [&str; 17] = [
    "who", "else", "i", "you", "we", "they", "he", "she", "someone", "somebody", "anyone", "anybody",
    "everyone", "everybody", "nobody", "people", "volunteers",
];
/// `run_spans` as each part and what stands before it.
fn run_parts(text: &str) -> Vec<(String, String)> {
    let spans = run_spans(text);
    spans
        .iter()
        .enumerate()
        .map(|(i, &(a, b))| {
            let from = i.checked_sub(1).map_or(0, |p| spans[p].1);
            (text[a..b].to_owned(), text[from..a].to_owned())
        })
        .collect()
}
/// The letters and digits of a text or a name in a row (core/src/draft-request.ts `lettersInRow`): each with what stands before
/// it, its kind (`run_spans`) and whether it was written as a capital or a small letter. `latin`: look-alike letters read as Latin.
#[derive(Default)]
struct Row {
    s: Vec<char>,
    gap: Vec<String>,
    kind: Vec<u8>,
    upper: Vec<bool>,
    lower: Vec<bool>,
    /// What stands after the last one.
    rest: String,
}
fn letters_in_row(compat: &str, latin: bool) -> Row {
    let (mut row, mut gap) = (Row::default(), String::new());
    for raw in compat.chars() {
        let read = if latin { lookalike(raw).unwrap_or(raw) } else { raw };
        for c in fold_compat(read.encode_utf8(&mut [0; 4])).chars() {
            if !letter_or_number(c) {
                gap.push(c);
                continue;
            }
            row.s.push(c);
            row.gap.push(std::mem::take(&mut gap));
            row.kind.push(if !letter(c) { 1 } else if unspaced_char(c) { 2 } else { 0 });
            row.upper.push(matches!(category(raw), GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter));
            row.lower.push(category(raw) == GeneralCategory::LowercaseLetter);
        }
    }
    row.rest = gap;
    row
}
impl Row {
    /// Whether a word may start or end just before the letter at `i`.
    fn edge(&self, i: usize) -> bool {
        i == 0 || i >= self.s.len() || !self.gap[i].is_empty() || self.kind[i] != self.kind[i - 1]
    }
    /// Where a run of `length` letters from `k` ends, a plural or possessive "s" after it included; None inside another word.
    fn end_of(&self, k: usize, length: usize) -> Option<usize> {
        let end = k + length;
        if self.edge(end) {
            Some(end)
        } else {
            (self.s[end] == 's' && self.edge(end + 1)).then_some(end + 1)
        }
    }
    fn starts_with(&self, at: usize, run: &[char]) -> bool {
        self.s.get(at..at + run.len()).is_some_and(|here| here == run)
    }
}
/// A run of a name's parts as its letters: where it may be parted (between its parts, and at a capital inside one), whether it is
/// within one word of the name or initials that are its words ("A. J. Thornbury"), and that name's other words (core/src/draft-request.ts `PartedRun`).
#[derive(Clone)]
struct PartedRun {
    s: Vec<char>,
    marks: Vec<usize>,
    parts: Vec<usize>,
    short: bool,
    one: bool,
    initials: bool,
    /// Only letters ("AJ", "T.J.M."), so nothing in it parts small ones.
    letters: bool,
    others: Vec<Vec<char>>,
}
/// Every run of a name's parts: the whole, and any shorter one with two letters or more of each word it takes in.
fn parted_runs(n: &Row) -> Vec<PartedRun> {
    let (total, mut out) = (n.s.len(), Vec::new());
    let word_start = |i: usize| i == 0 || n.gap[i].chars().any(char::is_whitespace);
    let starts: Vec<usize> = (0..total).filter(|&i| n.edge(i)).collect();
    let next = |i: usize| starts.iter().copied().find(|&x| x > i).unwrap_or(total);
    let mixed = n.lower.iter().any(|&l| l);
    // A capital inside a part, beside a small letter ("OBrien", "MacDonald"), or in initials of a name that has small letters ("AJ OBrien").
    let joined = |a: usize, b: usize| b - a <= 3 && n.upper[a..b].iter().all(|&u| u);
    let capital = |i: usize| {
        if n.edge(i) || !n.upper[i] {
            return false;
        }
        let (a, b) = (starts.iter().copied().filter(|&x| x < i).max().unwrap_or(0), next(i));
        n.lower[i - 1] || i + 1 < b && n.lower[i + 1] || mixed && joined(a, b)
    };
    let word_starts: Vec<usize> = (0..total).filter(|&i| word_start(i)).collect();
    let words: Vec<(usize, usize)> = word_starts
        .iter()
        .enumerate()
        .map(|(w, &a)| (a, word_starts.get(w + 1).copied().unwrap_or(total)))
        .collect();
    for (at, &a) in starts.iter().enumerate() {
        for b in starts[at + 1..].iter().copied().chain([total]) {
            let taken = |&&(from, to): &&(usize, usize)| from < b && a < to;
            let whole = a == 0 && b == total;
            let initials = !whole
                && words.iter().filter(taken).count() > 1
                && words.iter().filter(taken).all(|&(from, to)| to - from == 1 && n.kind[from] == 0);
            if b - a < 2 || !whole && !initials && words.iter().filter(taken).any(|&(from, to)| to.min(b) - from.max(a) < 2) {
                continue;
            }
            let parts: Vec<usize> = (1..b - a).filter(|&i| n.edge(a + i)).collect();
            let bounds: Vec<usize> = std::iter::once(0).chain(parts.iter().copied()).chain([b - a]).collect();
            out.push(PartedRun {
                s: n.s[a..b].to_vec(),
                marks: (1..b - a).filter(|&i| n.edge(a + i) || capital(a + i)).collect(),
                short: bounds.windows(2).any(|w| w[1] - w[0] < 2),
                letters: parts.len() == b - a - 1 || joined(a, b),
                parts,
                one: initials || words.iter().filter(taken).count() == 1,
                initials,
                others: words
                    .iter()
                    .filter(|w| !taken(w) && w.1 - w.0 >= 2)
                    .map(|&(from, to)| n.s[from..to].to_vec())
                    .collect(),
            });
        }
    }
    out
}
/// What may stand where a word of a name is parted: one of ". - _ ' ·" with spaces either side of it, or only spaces.
fn parted_close(gap: &str) -> bool {
    let space = |c: char| c.is_whitespace() && !line_break(c);
    let mark = gap.trim_matches(space);
    mark.is_empty() || mark.chars().count() == 1 && ".-_'\u{b7}".contains(mark)
}
/// The same with no space: anywhere in the word ("O'Brien", "Mary-Ann", "A.J.").
fn parted_tight(gap: &str) -> bool {
    (1..=2).contains(&gap.chars().count()) && gap.chars().all(|c| ".-_'\u{b7}".contains(c))
}
/// The same with a period among it, whatever the name is recorded in ("A. J." for AJ THORNBURY, "St. Vale" for STVALE; Codex reviews 21, #1, and 25, #1).
fn period_gap(gap: &str) -> bool {
    parted_close(gap) && gap.contains(['.', '\u{b7}'])
}
/// Whether a sentence starts at the letter `at`, so its capital says nothing of a name (core/src/draft-request.ts `SENTENCE`).
fn sentence_starts(t: &Row, at: usize) -> bool {
    let gap = t.gap[at].trim_end_matches(|c: char| c.is_whitespace() && !line_break(c) || "\"'(\u{201c}\u{201d}".contains(c));
    (at == 0 && gap.is_empty())
        || gap.ends_with(|c: char| ".?!:;\u{2026}".contains(c) || line_break(c))
        || gap.strip_suffix('-').is_some_and(|g| g.ends_with(char::is_whitespace))
}
/// What an apostrophe leaves of an ordinary word ("we'll", "I'm"), never the rest of a name (Well, Im).
const SHORTENED: [&str; 5] = ["ll", "d", "ve", "re", "m"];
/// Whether a number that can be an hour, with minutes or without, stands before the letter at `k` ("9", "11:30"): never a room's
/// ("42") or one of a longer number (core/src/draft-request.ts `HOUR`).
fn after_hour(t: &Row, k: usize) -> bool {
    // Where the digits that end just before `to` start, and what they say.
    let digits = |to: usize| (0..to).rev().take_while(|&i| t.kind[i] == 1 && (i + 1 == to || t.gap[i + 1].is_empty())).last().unwrap_or(to);
    let says = |a: usize, b: usize, most: u32| t.s[a..b].iter().all(char::is_ascii_digit) && t.s[a..b].iter().collect::<String>().parse::<u32>().is_ok_and(|n| n <= most);
    let mark = |i: usize| t.gap[i] == ":" || t.gap[i] == ".";
    let last = digits(k);
    let first = if last < k && mark(last) { digits(last) } else { last };
    let (from, to) = if first < last { (first, last) } else { (last, k) };
    t.gap[k].chars().all(char::is_whitespace)
        && (1..=2).contains(&(to - from))
        && says(from, to, 23)
        && (to == k || k - to == 2 && says(to, k, 59))
        && (from == 0 || !t.gap[from].is_empty() && !(mark(from) && t.kind[from - 1] == 1))
}
/// Whether a person's name is typed with its letters parted otherwise than recorded, as this run of it (core/src/draft-request.ts
/// `partedNames`, line for line, with shared vectors; Codex review 18, #1), the run's letters starting at `k` of `t`.
fn parted_here(t: &Row, k: usize, run: &PartedRun, common: Option<&HashSet<String>>) -> bool {
    let m = run.s.len();
    if !t.starts_with(k, &run.s) {
        return false;
    }
    let own = t.kind[k] == 2 && t.kind[k + m - 1] == 2 && m >= 3;
    let Some(end) = t.end_of(k, m).or(own.then_some(k + m)) else {
        return false;
    };
    // (What follows an apostrophe inside a word is that word's: "What's Zavi" is never Szavi; Codex review 26, #1.)
    if !(t.edge(k) || own) || k > 0 && t.gap[k] == "'" {
        return false;
    }
    let breaks: Vec<usize> = (1..m).filter(|&i| !t.gap[k + i].is_empty()).collect();
    let all = t.upper[k..k + m].iter().all(|&u| u);
    // ("AM" and "PM" are a time after its number, never someone's: "A.M.'s"; Codex review 23, #1.)
    let time = matches!(run.s[..2], ['a' | 'p', 'm'])
        && after_hour(t, k)
        && if m > 2 { !t.gap[k + 2].is_empty() } else { !(t.s.get(k + m) == Some(&'s') && t.edge(k + m + 1) && !t.gap[k + m].contains(char::is_whitespace)) };
    // (Initials recorded apart and typed together, in capitals: "AJ" for A. J. Thornbury.)
    if breaks.is_empty() && run.parts.len() == m - 1 && !time && all {
        return true;
    }
    if breaks.is_empty()
        || breaks.iter().any(|&i| t.gap[k + i].chars().any(apart))
        || !run.short && breaks == run.parts
    {
        return false;
    }
    let bounds: Vec<usize> = std::iter::once(0).chain(breaks.iter().copied()).chain([m]).collect();
    let pieces: Vec<String> = bounds.windows(2).map(|w| t.s[k + w[0]..k + w[1]].iter().collect()).collect();
    let letters = breaks.len() == m - 1;
    let word = |p: &str| p == "a" || p == "i" || common.is_some_and(|c| c.contains(p));
    let everyday = pieces.iter().all(|p| word(p) || (letters || !run.one) && (SHORTENED.contains(&p.as_str()) || p == "t" || p == "s"));
    if !run.one {
        return breaks.iter().any(|i| run.marks.contains(i)) || m >= 6 && !everyday;
    }
    let close = |i: usize| parted_close(&t.gap[k + i]);
    let capitals = bounds[..breaks.len() + 1].iter().all(|&i| t.upper[k + i]);
    // (Small letters typed apart are words: a mark counts beside two letters or more of a name that isn't only letters, or between capitals; Codex review 23, #5.)
    let beside_two = |i: usize| breaks.iter().position(|&x| x == i).is_some_and(|n| pieces[n].chars().count() > 1 || pieces[n + 1].chars().count() > 1);
    let marked = |i: usize| close(i) && run.marks.contains(&i) && !run.initials && (capitals || !run.letters && beside_two(i));
    let tight = |i: usize| {
        let gap = &t.gap[k + i];
        parted_tight(gap) || letters && (period_gap(gap) || capitals && parted_close(gap))
    };
    // (Two letters or initials with only a period between, or a dash, in small letters too, whichever they are: "a.m.", "d. t.", "d-t"; Codex reviews 26, #4, and 27, #3.)
    let dotted = (run.letters || m == 2) && letters && breaks.iter().all(|&i| period_gap(&t.gap[k + i]) || parted_tight(&t.gap[k + i]) && !t.gap[k + i].contains('\''));
    // A small "a" or "i" after a period and a space, with a word of its own after it, is the next sentence's: "plan d. i need two", "plan d. i'd say", never "j. a's" or "j. a?" (Codex review 27, #3).
    let after = t.gap.get(end).unwrap_or(&t.rest);
    let next = letters
        && t.gap[k + m - 1].ends_with(char::is_whitespace)
        && matches!(pieces[pieces.len() - 1].as_str(), "a" | "i")
        && !t.upper[k + m - 1]
        && (after.starts_with(char::is_whitespace) && (end < t.s.len() || !after.trim().is_empty())
            || after == "'" && SHORTENED.iter().any(|e| t.starts_with(end, &e.chars().collect::<Vec<char>>()) && t.edge(end + e.len())));
    // A piece whose capital says it is a name: not in a text all in capitals, not "I", and not where a sentence starts, unless all of the name is in them.
    let shouted = !t.lower.iter().any(|&l| l);
    let named = |n: usize| !shouted && (all || t.upper[k + bounds[n]] && pieces[n] != "i" && !sentence_starts(t, k + bounds[n]));
    // An everyday word with its own ending: "we'll", "don't", "child's".
    let ended = breaks.iter().enumerate().any(|(i, &x)| {
        let (stem, end) = (pieces[i].as_str(), pieces[i + 1].as_str());
        t.gap[k + x] == "'"
            && if end == "s" { word(stem) && !named(i) } else { (common.is_none_or(HashSet::is_empty) || word(stem)) && (SHORTENED.contains(&end) || end == "t" && stem.ends_with('n')) }
    });
    let little = |n: usize| pieces[n].chars().count() <= 2 && word(&pieces[n]) && !named(n);
    let (first, last) = (breaks[0], breaks[breaks.len() - 1]);
    let spaced = common.is_some() && !(run.letters && !run.marks.is_empty());
    if !time
        && !ended
        && !next
        && (breaks.iter().all(|&i| marked(i))
            || own && breaks.iter().all(|&i| close(i))
            || breaks.iter().all(|&i| marked(i) || tight(i)) && (!everyday || capitals || dotted || !letters && breaks.iter().any(|&i| t.gap[k + i] != "-"))
            || !letters
                && breaks.iter().all(|&i| tight(i) || close(i) && (spaced || period_gap(&t.gap[k + i])))
                && if everyday {
                    capitals && (1..pieces.len()).all(named)
                } else {
                    (tight(last) || !little(pieces.len() - 1)) && (tight(first) || !little(0) || !(sentence_starts(t, k) || pieces[0] != "i" && t.upper[k + first] && t.gap[k + first].chars().all(char::is_whitespace)))
                })
    {
        return true;
    }
    if time {
        return false;
    }
    let beside = |at: usize| neighbour_gap(t.gap.get(at).unwrap_or(&t.rest));
    breaks.iter().all(|&i| close(i) || tight(i))
        && run.others.iter().any(|other| {
            t.starts_with(end, other) && beside(end) && t.end_of(end, other.len()).is_some()
                || k.checked_sub(other.len())
                    .is_some_and(|from| t.starts_with(from, other) && t.edge(from) && beside(k))
        })
}
impl NameGuard {
    pub fn remember<'a>(&mut self, names: impl IntoIterator<Item = &'a String>) {
        let latin = |term: &String| lookalike_fold(term).unwrap_or_else(|| term.clone());
        // As recorded, and in the normal form a text is read in ("Thornbury\u{2163}" is read as
        // "Thornbury IV"). Mirrors `nameForms` in core/src/draft-request.ts.
        let forms = names.into_iter().flat_map(|name| {
            let form = compat_form(name).into_owned();
            let other = (form != *name).then_some(form);
            std::iter::once(name.clone()).chain(other)
        });
        for name in &forms.collect::<Vec<String>>() {
            for term in terms(name) {
                self.lookalike_terms.insert(latin(&term));
                self.terms.insert(term);
            }
            for term in word_terms(name) {
                self.lookalike_word_terms.insert(latin(&term));
                self.word_terms.insert(term);
            }
            let parts = words(&fold(name));
            let parts: Vec<&str> = parts.split(' ').filter(|p| !p.is_empty()).collect();
            for start in 0..parts.len() {
                for end in start + 2..=parts.len() {
                    self.phrases.insert(parts[start..end].join(" "));
                }
            }
            let pieces: Vec<String> =
                run_parts(&fold(name)).into_iter().map(|(p, _)| p).collect();
            for start in 0..pieces.len() {
                for end in start + 2..=pieces.len() {
                    let run = &pieces[start..end];
                    let whole = run.len() == pieces.len();
                    if whole || run.iter().all(|p| p.chars().count() >= 2) {
                        let known = self.runs.entry(run[0].clone()).or_default();
                        match known.iter_mut().find(|(r, _)| r.as_slice() == run) {
                            Some((_, was)) => *was |= whole,
                            None => known.push((run.to_vec(), whole)),
                        }
                    }
                }
            }
            for (latin, known) in [false, true].into_iter().zip(&mut self.parted) {
                for run in parted_runs(&letters_in_row(name, latin)) {
                    let same = known.entry([run.s[0], run.s[1]]).or_default();
                    if !same.iter().any(|r| r.s == run.s && r.marks == run.marks && r.parts == run.parts && r.one == run.one && r.letters == run.letters && r.others == run.others) {
                        same.push(run);
                    }
                }
            }
            for part in parts.iter().filter(|part| beside_only(part)) {
                let near = self.neighbours.entry((*part).to_owned()).or_default();
                near.extend(
                    parts
                        .iter()
                        .filter(|other| other != &part)
                        .map(|o| (*o).to_owned()),
                );
            }
        }
    }
    /// Every watched service's own name, replacing the last list (the webview tells native when its
    /// page starts and whenever they change; an empty list clears them). Two names that read the
    /// same are one service.
    pub fn set_services(&mut self, names: &[String]) {
        self.watched = 0;
        for own in [false, true] {
            let services = &mut self.services[usize::from(own)];
            services.clear();
            for name in names {
                let Some(service) = service_name(name, own) else {
                    continue;
                };
                if !own {
                    self.watched += 1;
                }
                if !services.iter().any(|known| known.key() == service.key()) {
                    services.push(service);
                }
            }
        }
    }
    /// Whether a watched service's own name counts in `text` (core/src/service-names.ts
    /// `serviceNamed`, the same rules and shared vectors): its whole name, or two or more of its
    /// words in a row that aren't another watched service's whole name and hold a word that marks
    /// them out (not an everyday word, of three letters or more; or written with a capital by the
    /// service, typed with one, and in no other watched service's name; never a number, a single
    /// letter, "s", "am" or "pm"), separated by any characters that aren't letters, digits or line
    /// breaks, however many, or joined by "-", "_" or "/"; a whole name also run together (made only of
    /// everyday words and no number, with the service's capitals where its words start), and a part run together
    /// when a word that isn't an everyday one, or two of its words' capitals, mark it; the last word
    /// with a plural "s" or "es"; a name made only of everyday words, no number among them, spaced, only where every word
    /// the service writes with a capital is typed with one; a one-word name that is a weekday or
    /// month never; a whole name in another spelling (`respelled`); an unspaced-script name anywhere. Look-alike letters are read as Latin,
    /// and as themselves ("νεολαία" for "Νεολαία"); a name with a sign in it ("🎸", "🎸 Sunday")
    /// wherever its signs and words stand in a row. With fewer than two watched services nothing counts.
    pub fn service_named(&self, text: &str) -> bool {
        self.watched >= 2 && [false, true].into_iter().any(|own| self.service_read(text, own))
    }
    fn service_read(&self, text: &str, own: bool) -> bool {
        let services = &self.services[usize::from(own)];
        let norm = compat_form(text);
        if services.iter().any(|s| !s.signed.is_empty()) {
            let typed = service_letters_compat(&norm, own, true);
            let sym_end = sym_runs(&typed);
            if services.iter().any(|s| signed(&typed, &sym_end, &s.signed)) {
                return true;
            }
        }
        let common = crate::fixed::common_words();
        let folded = spaced(&fold_compat(&norm));
        if services
            .iter()
            .filter_map(|s| s.anywhere.as_deref())
            .any(|term| unspaced_bounded(&folded, term))
        {
            return true;
        }
        let letters = service_letters_compat(&norm, own, false);
        let sym_end = sym_runs(&letters);
        if services.iter().any(|s| {
            let daily = s.prose && s
                .words
                .iter()
                .enumerate()
                .filter(|&(i, _)| s.conj[i] == 0)
                .all(|(_, w)| everyday(w, common));
            respelled(&letters, &sym_end, s, daily)
        }) {
            return true;
        }
        let written_words = |s: &ServiceName, a: usize, b: usize| -> Vec<(String, bool, usize)> {
            let mut out: Vec<(String, bool, usize)> = Vec::new();
            for i in a..b {
                if s.conj[i] > 0 {
                    continue;
                }
                if s.stuck[i]
                    && let Some(prev) = out.last_mut()
                {
                    prev.0.push_str(&s.words[i]);
                } else {
                    out.push((s.words[i].clone(), s.caps[i], i));
                }
            }
            out
        };
        let all_written: Vec<Vec<String>> = services
            .iter()
            .map(|s| {
                written_words(s, 0, s.words.len())
                    .into_iter()
                    .map(|(w, _, _)| w)
                    .collect()
            })
            .collect();
        let canon_key = |s: &ServiceName, a: usize, b: usize| -> String {
            (a..b)
                .map(|i| if s.conj[i] > 0 { "&" } else { s.words[i].as_str() })
                .collect::<Vec<_>>()
                .join(" ")
        };
        let wholes: HashSet<String> = services
            .iter()
            .filter(|s| !s.words.is_empty() && !s.sign_only)
            .map(|s| canon_key(s, 0, s.words.len()))
            .collect();
        let typed = service_words_compat(&norm, own);
        let last = |typed: &str, w: &str| {
            typed == w || typed.strip_suffix('s') == Some(w) || typed.strip_suffix("es") == Some(w)
        };
        let markable = |w: &str| {
            !w.chars().all(decimal_digit)
                && w.chars().count() >= 2
                && !NEVER_MARKS.contains(&w)
        };
        let marks_word = |of: usize, w: &str, cap: bool, capital: bool| {
            if !markable(w) {
                return false;
            }
            if !everyday(w, common) {
                return w.chars().count() >= 3;
            }
            cap && capital
                && all_written
                    .iter()
                    .enumerate()
                    .all(|(other, ws)| other == of || !ws.iter().any(|x| x == w))
        };
        // One written word that marks the part out, or two words the service capitalises typed with capitals.
        // Run together (`joined`), one capital marks nothing: a compound word starts with one.
        let marked = |of: usize, ww: &[(String, bool, usize)], capitals: &[bool], joined: bool| {
            ww.iter()
                .enumerate()
                .any(|(r, (w, cap, _))| marks_word(of, w, *cap, !joined && capitals[r]))
                || ww
                    .iter()
                    .enumerate()
                    .filter(|&(r, (w, cap, _))| *cap && capitals[r] && markable(w))
                    .count()
                    >= 2
        };
        // Where each word of a part run together into one token starts: capital or not.
        let glued_capitals = |token: &ServiceWord, words: &[&str]| -> Vec<bool> {
            if token.raw.len() != token.folded.chars().count() {
                return vec![false; words.len()];
            }
            let mut at = 0;
            words
                .iter()
                .map(|w| {
                    let capital = token.raw.get(at).is_some_and(|&c| {
                        matches!(
                            category(c),
                            GeneralCategory::UppercaseLetter | GeneralCategory::TitlecaseLetter
                        )
                    });
                    at += w.chars().count();
                    capital
                })
                .collect()
        };
        let named = |tokens: &[ServiceWord], gaps: &[String], only: Option<usize>| {
            let mut tok_sym_end = vec![tokens.len(); tokens.len() + 1];
            for i in (0..tokens.len()).rev() {
                tok_sym_end[i] =
                    if tokens[i].conj == Some(Conj::Sym) && !gaps[i].chars().any(line_break) {
                        tok_sym_end[i + 1]
                    } else {
                        i
                    };
            }
            let mut last_pos: HashMap<&str, usize> = HashMap::new();
            for (i, tok) in tokens.iter().enumerate() {
                if tok.conj == Some(Conj::Sym) {
                    continue;
                }
                let w = tok.folded.as_str();
                last_pos.insert(w, i);
                if !tok.digit {
                    if let Some(stem) = w.strip_suffix('s') {
                        last_pos.insert(stem, i);
                    }
                    if let Some(stem) = w.strip_suffix("es") {
                        last_pos.insert(stem, i);
                    }
                }
            }
            services.iter().enumerate().any(|(of, s)| {
                if s.sign_only || only.is_some_and(|only| only != of) {
                    return false;
                }
                let n = s.words.len();
                (0..n).any(|a| {
                    (a + 1..=n).any(|b| {
                        let whole = a == 0 && b == n;
                        if !whole {
                            if s.conj[a] > 0
                                || s.conj[b - 1] > 0
                                || s.stuck[a]
                                || (b < n && s.stuck[b])
                            {
                                return false;
                            }
                            let key = canon_key(s, a, b);
                            if wholes.contains(&key) {
                                return false;
                            }
                        }
                        let ww = written_words(s, a, b);
                        if !whole && ww.len() < 2 {
                            return false;
                        }
                        let content_idx: Vec<usize> =
                            (a..b).filter(|&idx| s.conj[idx] == 0).collect();
                        let content_words: Vec<&str> = content_idx
                            .iter()
                            .map(|&idx| s.words[idx].as_str())
                            .collect();
                        let ww_pos: Vec<usize> = ww
                            .iter()
                            .map(|(_, _, first)| {
                                content_idx.iter().position(|&idx| idx == *first).unwrap()
                            })
                            .collect();
                        let all_everyday = (!whole || s.prose)
                            && content_words.iter().all(|w| everyday(w, common));
                        let same_kind = content_idx.len() >= 2
                            && content_idx
                                .iter()
                                .all(|&idx| s.digit[idx] == s.digit[content_idx[0]]);
                        let glued_digit = same_kind && s.digit[content_idx[0]];
                        let glued_target = if same_kind {
                            content_words.concat()
                        } else {
                            String::new()
                        };
                        let has_glued =
                            !glued_target.is_empty() && last_pos.contains_key(glued_target.as_str());
                        let max_start = if content_words
                            .iter()
                            .all(|w| last_pos.contains_key(w))
                        {
                            tokens
                                .len()
                                .min(last_pos[content_words.last().unwrap()] + 1)
                        } else {
                            0
                        };
                        if !has_glued && max_start == 0 {
                            return false;
                        }
                        let k = b - a;
                        let stride = tokens.len() + 1;
                        // Typed as the service writes it, with an accent (core/src/service-names.ts `asNamed`; Codex review 15, #2).
                        let as_named = |t: usize| {
                            s.odd && accented(&norm[tokens[t].start..tokens[t].end])
                        };
                        (0..tokens.len()).any(|t| {
                            if has_glued
                                && tokens[t].digit == glued_digit
                                && tokens[t].conj != Some(Conj::Sym)
                                && if glued_digit {
                                    tokens[t].folded == glued_target
                                } else {
                                    last(&tokens[t].folded, &glued_target)
                                }
                            {
                                let capitals = glued_capitals(&tokens[t], &content_words);
                                let counted = as_named(t) || if whole {
                                    !all_everyday
                                        || content_idx
                                            .iter()
                                            .enumerate()
                                            .all(|(r, &idx)| !s.caps[idx] || capitals[r])
                                } else {
                                    let ww_caps: Vec<bool> =
                                        ww_pos.iter().map(|&p| capitals[p]).collect();
                                    marked(of, &ww, &ww_caps, true)
                                };
                                if counted {
                                    return true;
                                }
                            }
                            if t >= max_start || tokens[t].conj == Some(Conj::Sym) {
                                return false;
                            }
                            // Match phrase tokens[a..b) starting at t; each joiner slot matches any &/+ run and 0..=conj_max "and"s.
                            let mut matched = Vec::with_capacity(content_idx.len());
                            let mut walk_fail = HashSet::new();
                            #[allow(clippy::too_many_arguments)]
                            fn walk(
                                s: &ServiceName,
                                a: usize,
                                k: usize,
                                t: usize,
                                ti: usize,
                                m: usize,
                                tokens: &[ServiceWord],
                                gaps: &[String],
                                tok_sym_end: &[usize],
                                only: Option<usize>,
                                matched: &mut Vec<usize>,
                                walk_fail: &mut HashSet<usize>,
                                stride: usize,
                                check: &dyn Fn(&[usize], bool) -> bool,
                            ) -> bool {
                                if m == k {
                                    let end_ti = *matched.last().unwrap();
                                    let (mut all_split, mut joined) = (end_ti > t, end_ti > t);
                                    for j in t + 1..=end_ti {
                                        let g = &gaps[j];
                                        if g.chars().any(line_break) {
                                            return false;
                                        }
                                        let edge_zero = g.is_empty()
                                            && (tokens[j - 1].digit != tokens[j].digit
                                                || tokens[j - 1].conj == Some(Conj::Sym)
                                                || tokens[j].conj == Some(Conj::Sym));
                                        if g.is_empty() && only.is_none() && !edge_zero {
                                            return false;
                                        }
                                        if !(g.is_empty() && !edge_zero) {
                                            all_split = false;
                                        }
                                        if !["-", "_", "/"].contains(&g.as_str()) && !edge_zero {
                                            joined = false;
                                        }
                                    }
                                    return !all_split && check(matched, joined);
                                }
                                let f_key = m * stride + ti;
                                if m > 0 && walk_fail.contains(&f_key) {
                                    return false;
                                }
                                let conj_max = s.conj[a + m];
                                if conj_max > 0 {
                                    let mut stops = Vec::with_capacity(conj_max + 1);
                                    let mut cur = tok_sym_end[ti];
                                    stops.push(cur);
                                    for _ in 0..conj_max {
                                        if cur < tokens.len()
                                            && tokens[cur].conj == Some(Conj::Word)
                                            && !gaps[cur].chars().any(line_break)
                                        {
                                            cur = tok_sym_end[cur + 1];
                                            stops.push(cur);
                                        } else {
                                            break;
                                        }
                                    }
                                    for &to in stops.iter().rev() {
                                        if walk(
                                            s,
                                            a,
                                            k,
                                            t,
                                            to,
                                            m + 1,
                                            tokens,
                                            gaps,
                                            tok_sym_end,
                                            only,
                                            matched,
                                            walk_fail,
                                            stride,
                                            check,
                                        ) {
                                            return true;
                                        }
                                    }
                                    if m > 0 {
                                        walk_fail.insert(f_key);
                                    }
                                    return false;
                                }
                                let at = if m > 0 && s.conj[a + m - 1] == 0 {
                                    tok_sym_end[ti]
                                } else {
                                    ti
                                };
                                if at >= tokens.len()
                                    || tokens[at].conj == Some(Conj::Sym)
                                    || (m > 0 && gaps[at].chars().any(line_break))
                                {
                                    if m > 0 {
                                        walk_fail.insert(f_key);
                                    }
                                    return false;
                                }
                                let w = s.words[a + m].as_str();
                                let ok = if m + 1 == k && !s.digit[a + m] {
                                    tokens[at].folded == w
                                        || tokens[at].folded.strip_suffix('s') == Some(w)
                                        || tokens[at].folded.strip_suffix("es") == Some(w)
                                } else {
                                    tokens[at].folded == w
                                };
                                if !ok {
                                    if m > 0 {
                                        walk_fail.insert(f_key);
                                    }
                                    return false;
                                }
                                matched.push(at);
                                let hit = walk(
                                    s,
                                    a,
                                    k,
                                    t,
                                    at + 1,
                                    m + 1,
                                    tokens,
                                    gaps,
                                    tok_sym_end,
                                    only,
                                    matched,
                                    walk_fail,
                                    stride,
                                    check,
                                );
                                matched.pop();
                                if !hit && m > 0 {
                                    walk_fail.insert(f_key);
                                }
                                hit
                            }
                            let check = |matched: &[usize], joined: bool| {
                                if matched.iter().any(|&ti| as_named(ti)) {
                                    return true;
                                }
                                if content_words.len() == 1
                                    && CALENDAR_WORDS.contains(&content_words[0])
                                {
                                    let tok = &tokens[matched[0]];
                                    let ws = match_edge(&norm, tok.start, &s.lead, false);
                                    let we = match_edge(&norm, tok.end, &s.trail, true);
                                    let edged = whole
                                        && (!s.lead.is_empty() || !s.trail.is_empty())
                                        && (s.lead.is_empty() || ws < tok.start)
                                        && (s.trail.is_empty() || we > tok.end);
                                    if !edged {
                                        return false;
                                    }
                                }
                                let capitals: Vec<bool> =
                                    matched.iter().map(|&ti| tokens[ti].capital).collect();
                                if !whole {
                                    let ww_caps: Vec<bool> =
                                        ww_pos.iter().map(|&p| capitals[p]).collect();
                                    if !marked(of, &ww, &ww_caps, false) {
                                        return false;
                                    }
                                }
                                joined
                                    || !all_everyday
                                    || content_idx
                                        .iter()
                                        .enumerate()
                                        .all(|(r, &idx)| !s.caps[idx] || capitals[r])
                            };
                            walk(
                                s,
                                a,
                                k,
                                t,
                                t,
                                0,
                                tokens,
                                gaps,
                                &tok_sym_end,
                                only,
                                &mut matched,
                                &mut walk_fail,
                                stride,
                                &check,
                            )
                        })
                    })
                })
            })
        };
        named(&typed.0, &typed.1, None)
            || services.iter().enumerate().any(|(of, s)| {
                !s.sign_only
                    && split(&typed, s)
                        .is_some_and(|(tokens, gaps)| named(&tokens, &gaps, Some(of)))
            })
    }
    pub fn len(&self) -> usize {
        self.terms.len()
    }
    pub fn is_empty(&self) -> bool {
        self.terms.is_empty()
    }
    /// Deliberately broad: substring match for unspaced scripts and 3+ character parts;
    /// letter-only boundaries for 2-character parts. A letters-and-numbers-only copy of the
    /// text is also searched for 4+ character and unspaced-script parts, so "R.i.l.e.y" or
    /// "Ri ley" still match (as in core/src/draft-request.ts `containsName`). Lookalike letters
    /// are read as Latin too (native only).
    pub fn present(&self, text: &str) -> bool {
        reword_hit(&fold(text), &self.terms)
            || self.parted(&compat_form(text), Some(&HashSet::new()))
            || lookalike_fold(text).is_some_and(|latin| reword_hit(&latin, &self.lookalike_terms))
    }

    /// Ask Ozzie (model.rs `check_ask`); rewording keeps `present`. Mirrors `hits` in
    /// core/src/ask.ts (coordinator decisions 2026-11-13: substring matching refused ordinary
    /// words such as "same" for Sam). Whole words, where only a letter of a spaced script
    /// continues a word (`word_char`), with an optional plural or possessive "s" ("Riley's",
    /// "Rileys"); any occurrence for unspaced scripts; and names spelled out one letter at a time:
    /// with gaps of one or two of " .-_'·" for three-character terms ("S.a.m"), and of one to three
    /// of anything but letters, numbers and line breaks for longer ones ("R/i/l/e/y", "R, i, l, e,
    /// y"). A name split into two ordinary words ("Ri ley") or glued to other letters ("RileyTM",
    /// "Samwise") is deliberately not matched here (`present_in_prose` knows everyday words, so there a
    /// split name counts). Native only so far: the same again with lookalike
    /// letters read as Latin ("Rіley" with a Cyrillic і, "ʀɪʟᴇʏ").
    pub fn present_as_word(&self, text: &str) -> bool {
        self.find(text, Gaps::Ask)
    }

    /// The agent path (agent.rs), where text spans lines freely: `present_as_word`, with names
    /// spelled out across wider gaps too (`Gaps::Wide`: tabs, line breaks, slashes, runs of spaces,
    /// " -- "). Stricter than the webview's Ask rule, by design.
    pub fn present_as_word_strict(&self, text: &str) -> bool {
        self.find(text, Gaps::Wide)
    }

    /// The agent path's question and the model's own output (owner decision 2026-11-14,
    /// "capitalized only", refined by the coordinator the same day within it; core/src/harness/
    /// names.ts, core/src/ask.ts `proseHit` and core/test/ask-parity.json `capitalizedCommonWords`):
    /// `present_as_word_strict`, except for one-word terms that are calendar words or common words
    /// (core/src/harness/fixed/common-words.txt: will, grace, hope …). A weekday or month name,
    /// and "church" followed by "rules" (Ozzie's own term), counts only beside another part of the
    /// same member's name, in any case: "this Sunday" and "Your Church rules" name no one; "June
    /// Carter" and "Adeyemi, Sunday" do. Any other common word counts only where its first letter
    /// is written as a capital, a capital at the start of a sentence included, and never with a
    /// contraction directly after it: "Who will cover" and "Don't" name no one; "Will can't" names
    /// Will. Terms of two or more words (whatever stands between them), joined parts, spelled-out names, unspaced scripts and
    /// lookalike disguises stay strict. Ask itself, rewording, tool arguments and the ledger keep
    /// the strict rules.
    pub fn present_in_prose(&self, text: &str) -> bool {
        self.find_capitalized(text, Gaps::Wide, crate::fixed::common_words())
    }

    /// Sentences a tool result assembles from fixed words (fixed.rs `tool_message`): any run of two or
    /// more consecutive parts of one name, in any case and across any separators ("way, long" for a
    /// member Way Long), since fixed words can spell such a run. A single word is not checked here:
    /// every word of such a sentence is fixed vocabulary, and reading one as a name would bring back
    /// the collisions pinning removed (a member surnamed Center against "Planning Center", Long
    /// against "took too long").
    pub fn present_as_phrase(&self, text: &str) -> bool {
        self.phrases.whole_word(&words(&fold(text)))
    }

    /// A name typed with its letters parted otherwise than recorded: "Mary Ann O'Brien" for "MaryAnn OBrien" (`parted_here`).
    fn parted(&self, text: &str, common: Option<&HashSet<String>>) -> bool {
        let odd = text.chars().any(|c| lookalike(c).is_some());
        [false, true].into_iter().zip(&self.parted).any(|(latin, runs)| {
            if runs.is_empty() || latin && !odd {
                return false;
            }
            let t = letters_in_row(text, latin);
            (0..t.s.len().saturating_sub(1)).any(|k| {
                (t.edge(k) || t.kind[k] == 2)
                    && runs
                        .get(&[t.s[k], t.s[k + 1]])
                        .is_some_and(|runs| runs.iter().any(|run| parted_here(&t, k, run, common)))
            })
        })
    }

    fn find_capitalized(&self, text: &str, gaps: Gaps, common: &HashSet<String>) -> bool {
        let norm = compat_form(text);
        let folded = fold_compat(&norm);
        self.word_terms.whole_word_where(&folded, &|term| {
            !common.contains(term) && !beside_only(term)
        }) || self.prose_word(&norm, common)
            || self.run_of_parts(&folded)
            || self.parted(&norm, Some(common))
            || self.word_terms.spelled_out(&folded, gaps)
            || lookalike_fold(&norm)
                .is_some_and(|latin| self.lookalike_word_terms.found(&latin, gaps))
    }

    /// A whole name, or two or more of its parts in a row, whatever stands between them but a line
    /// break or a question's end ("will-grace"), the last with a plural "s"; a digit or a letter of an unspaced script
    /// ends a part ("will-grace2"; Codex review 7, #2). A shorter run of a longer name's parts too,
    /// but with only plain spaces between them after a word like "who" or "we" ("who will cook this
    /// week?") the one-word rules decide (#6). `folded` is in comparison form.
    fn run_of_parts(&self, folded: &str) -> bool {
        !self.runs.is_empty()
            && folded.split(apart).any(|line| {
                let line = run_parts(line);
                (0..line.len()).any(|at| {
                    self.runs.get(&line[at].0).is_some_and(|runs| {
                        runs.iter().any(|(run, whole)| {
                            line.len() >= at + run.len()
                                && run.iter().enumerate().all(|(m, part)| {
                                    let typed = &line[at + m].0;
                                    typed == part
                                        || m + 1 == run.len()
                                            && typed.strip_suffix('s') == Some(part.as_str())
                                })
                                && (*whole
                                    || at == 0
                                    || !BEFORE_PROSE.contains(&line[at - 1].0.as_str())
                                    || line[at..at + run.len()].iter().any(|(_, gap)| {
                                        gap.is_empty() || !gap.chars().all(char::is_whitespace)
                                    }))
                        })
                    })
                })
            })
    }

    /// The one-word terms `find_capitalized` leaves to the prose rule, word by word.
    fn prose_word(&self, text: &str, common: &HashSet<String>) -> bool {
        let (words, gaps) = prose_words(text);
        let beside = |at: usize, gap: usize| {
            words
                .get(at)
                .filter(|_| neighbour_gap(&gaps[gap]))
                .map(|w| w.folded.as_str())
        };
        words.iter().enumerate().any(|(at, word)| {
            let before = at.checked_sub(1).and_then(|b| beside(b, at));
            let after = beside(at + 1, at + 1);
            let plain = std::iter::once((word.folded.as_str(), false));
            let plural = word.folded.strip_suffix('s').map(|stem| (stem, true));
            plain.chain(plural).any(|(term, plural)| {
                if !self.word_terms.all.contains(term)
                    || !(common.contains(term) || beside_only(term))
                {
                    return false;
                }
                // Typed with an accent it is no ordinary word, whatever it folds to (core/src/ask.ts `proseHit`; Codex review 15, #2).
                if word.odd {
                    return true;
                }
                if CALENDAR_WORDS.contains(&term) || (term == "church" && after == Some("rules")) {
                    return self.neighbours.get(term).is_some_and(|near| {
                        before.is_some_and(|b| near.contains(b))
                            || after.is_some_and(|a| near.contains(a))
                    });
                }
                !common.contains(term)
                    || (word.capital && (plural || !contracted(&words, &gaps, at, term)))
            })
        })
    }

    fn find(&self, text: &str, gaps: Gaps) -> bool {
        let norm = compat_form(text);
        self.word_terms.found(&fold_compat(&norm), gaps)
            || self.parted(&norm, None)
            || lookalike_fold(&norm)
                .is_some_and(|latin| self.lookalike_word_terms.found(&latin, gaps))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Produced by core/src/draft-request.ts `fold` and `nameTerms` (Node 22, ICU 77).
    const PARITY: &[(&str, &str, &[&str])] = &[
        (
            "Jos\u{e9} \u{d1}\u{fa}\u{f1}ez",
            "jose nunez",
            &["jose", "jose nunez", "nunez"],
        ),
        ("\u{ff2a}\u{ff2f}\u{ff33}\u{c9}", "jose", &["jose"]),
        ("Zo\u{eb}\u{200b}Ann", "zoeann", &["zoeann"]),
        (
            "O\u{2019}Neil-Smith",
            "o'neil-smith",
            &["neil", "o'neil-smith", "oneilsmith", "smith"],
        ),
        (
            "Mary\u{2013}Kate",
            "mary-kate",
            &["kate", "mary", "mary-kate", "marykate"],
        ),
        (
            "\u{ff21}\u{ff56}\u{ff45}\u{ff52}\u{ff59} \u{fb01}nch",
            "avery finch",
            &["avery", "avery finch", "finch"],
        ),
        ("\u{e000}Pri\u{e0041}vate", "private", &["private"]),
        ("\u{c4}\u{308}str\u{f6}m", "astrom", &["astrom"]),
        ("\u{ff2a}o\u{fe0f}e", "joe", &["joe"]),
        (
            "\u{674e} \u{5c0f}\u{9f8d}",
            "\u{674e} \u{5c0f}\u{9f8d}",
            &["\u{5c0f}\u{9f8d}", "\u{674e}", "\u{674e} \u{5c0f}\u{9f8d}"],
        ),
        (
            "\u{ae40}\u{bbfc}\u{c900}",
            "\u{1100}\u{1175}\u{11b7}\u{1106}\u{1175}\u{11ab}\u{110c}\u{116e}\u{11ab}",
            &["\u{1100}\u{1175}\u{11b7}\u{1106}\u{1175}\u{11ab}\u{110c}\u{116e}\u{11ab}"],
        ),
        ("\u{130}stanbul", "istanbul", &["istanbul"]),
        // Final sigma is unified with sigma (coordinator decision 2026-11-13).
        (
            "\u{3a3}\u{39f}\u{3a6}\u{39f}\u{3a3}",
            "\u{3c3}\u{3bf}\u{3c6}\u{3bf}\u{3c3}",
            &["\u{3c3}\u{3bf}\u{3c6}\u{3bf}\u{3c3}"],
        ),
        (
            "Jean-Luc D\u{b4}Arcy",
            "jean-luc d arcy",
            &["arcy", "jean", "jean-luc d arcy", "jeanluc", "luc"],
        ),
        ("Al Li", "al li", &["al", "al li", "li"]),
    ];

    #[test]
    fn fold_and_terms_match_the_webview_boundary() {
        for (input, folded, expected) in PARITY {
            assert_eq!(fold(input), *folded, "{input:?}");
            let got: BTreeSet<String> = terms(input).into_iter().collect();
            let expected: BTreeSet<String> = expected.iter().map(|t| t.to_string()).collect();
            assert_eq!(got, expected, "{input:?}");
        }
    }

    /// core/test/ask-parity.json, which core/test/ask-parity.test.ts runs against the webview.
    #[derive(serde::Deserialize)]
    struct Parity {
        fold: Vec<(String, String)>,
        terms: Vec<ParityTerms>,
        roster: Vec<String>,
        names: Split,
    }
    #[derive(serde::Deserialize)]
    struct ParityTerms {
        name: String,
        reword: Vec<String>,
        ask: Vec<String>,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Split {
        found: Vec<String>,
        not_found: Vec<String>,
    }
    fn parity() -> Parity {
        let mut value: serde_json::Value =
            serde_json::from_str(include_str!("../../test/ask-parity.json")).unwrap();
        for key in ["about", "contact", "questionLines"] {
            value.as_object_mut().unwrap().remove(key);
        }
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn the_shared_parity_vectors_fold_and_make_terms_as_the_webview_does() {
        let parity = parity();
        for (input, folded) in &parity.fold {
            assert_eq!(fold(input), *folded, "{input:?}");
        }
        for case in &parity.terms {
            let reword: BTreeSet<String> = terms(&case.name).into_iter().collect();
            let ask: BTreeSet<String> = word_terms(&case.name).into_iter().collect();
            assert_eq!(
                reword,
                case.reword.iter().cloned().collect(),
                "{:?}",
                case.name
            );
            assert_eq!(ask, case.ask.iter().cloned().collect(), "{:?}", case.name);
        }
    }

    /// core/test/service-names-parity.json, which core/test/service-names.test.ts runs against the
    /// webview's own reading of a watched service's name.
    #[test]
    fn watched_services_names_count_where_the_webview_counts_them() {
        #[derive(serde::Deserialize)]
        struct Case {
            text: String,
            named: bool,
        }
        #[derive(serde::Deserialize)]
        struct Group {
            services: Vec<String>,
            cases: Vec<Case>,
        }
        #[derive(serde::Deserialize)]
        struct Parity {
            groups: Vec<Group>,
        }
        let parity: Parity =
            serde_json::from_str(include_str!("../../test/service-names-parity.json")).unwrap();
        assert!(parity.groups.iter().map(|g| g.cases.len()).sum::<usize>() >= 50);
        for group in &parity.groups {
            let mut guard = NameGuard::default();
            guard.set_services(&group.services);
            for case in &group.cases {
                assert_eq!(
                    guard.service_named(&case.text),
                    case.named,
                    "{:?} in {:?}",
                    case.text,
                    group.services
                );
            }
        }
        // A new list replaces the last; an empty one clears it, as with one service watched.
        let mut guard = NameGuard::default();
        guard.set_services(&["Weekend Service".to_owned(), "Youth Night".to_owned()]);
        assert!(guard.service_named("Is Weekend Service covered?"));
        guard.set_services(&["Evening Service".to_owned(), "Youth Night".to_owned()]);
        assert!(!guard.service_named("Is Weekend Service covered?"));
        guard.set_services(&[]);
        assert!(!guard.service_named("Is Youth Night covered?"));
        // Service names are never person names: no roster term is added for them.
        assert!(guard.is_empty());
        // Codex review 8, #1: a leading or trailing digit is not split across a longer number.
        let mut num = NameGuard::default();
        num.remember(&["2Pac Fictional".to_owned(), "C3".to_owned()]);
        assert!(!num.present_as_word("Is 12Pac here?"));
        assert!(!num.present_as_word("Is C30 covered?"));
        assert!(num.present_as_word("Is C3 covered?"));
        assert!(num.present_as_word("Is C3\u{3055}\u{3093} covered?"));
        assert!(!bounded("is stage 21 covered?", 3, "stage 2"));
        assert!(bounded("is stage 2\u{3055}\u{3093} covered?", 3, "stage 2"));
        // Codex review 9, H1: consecutive joiners, literal "and" at edges/alone, and parts beside joiners.
        let mut h1 = NameGuard::default();
        h1.set_services(&[
            "55+ and Up".to_owned(),
            "And Beyond".to_owned(),
            "Come And".to_owned(),
            "And".to_owned(),
            "Lantern && Harbor".to_owned(),
            "Kids+Riverside Campus".to_owned(),
        ]);
        for text in [
            "Who is serving at 55+ and Up?",
            "Who is serving at And Beyond?",
            "Who is serving at Come And?",
            "Is And covered?",
            "Is Lantern && Harbor covered?",
            "Is Lantern &&& Harbor covered?",
            "Is Lantern & and Harbor covered?",
            "Is Riverside Campus covered?",
        ] {
            assert!(h1.service_named(text), "H1: {text:?}");
        }
        assert!(!h1.service_named("is and covered?"));
        // Codex review 9, M1: visibly distinct service names keep separate keys.
        let mut m1 = NameGuard::default();
        m1.set_services(&["Service2".to_owned(), "Service 2".to_owned()]);
        assert_eq!(m1.services[0].len(), 2);
        // Codex review 9, M2, and 16, #3: letters and digits typed apart are that name, in any case once a number stands in it.
        let mut m2 = NameGuard::default();
        m2.set_services(&["Service2".to_owned(), "Weekend Service".to_owned()]);
        assert!(!m2.service_named("We have 2 services a week, are both covered?"));
        assert!(m2.service_named("is service 2 covered?"));
        assert!(m2.service_named("Is Service 2 covered?"));
        assert!(m2.service_named("is service2 covered?"));
        assert!(m2.service_named("is s e r v i c e 2 covered?"));
        // Codex review 9, L1: trailing/leading digit boundary holds with an unspaced script too.
        let mut l1 = NameGuard::default();
        l1.set_services(&["\u{4e3b}\u{65e5} 2".to_owned(), "2 \u{4e3b}\u{65e5}".to_owned(), "Lantern Night".to_owned()]);
        assert!(!l1.service_named("Is \u{4e3b}\u{65e5} 21 covered?"));
        assert!(l1.service_named("Is \u{4e3b}\u{65e5} 2 covered?"));
        assert!(l1.service_named("Is \u{4e3b}\u{65e5} 2\u{3055}\u{3093} covered?"));
        assert!(!l1.service_named("Is 12 \u{4e3b}\u{65e5} covered?"));
        assert!(l1.service_named("Is 2 \u{4e3b}\u{65e5} covered?"));
        // L1 sibling: unspaced person/word term ending or starting with a digit in present_as_word.
        let mut l1_word = NameGuard::default();
        l1_word.remember(&["\u{4e3b}\u{65e5}2".to_owned(), "2\u{4e3b}\u{65e5}".to_owned()]);
        assert!(!l1_word.present_as_word("Is \u{4e3b}\u{65e5}21 covered?"));
        assert!(!l1_word.present_as_word("Is 12\u{4e3b}\u{65e5} covered?"));
        assert!(l1_word.present_as_word("Is \u{4e3b}\u{65e5}2 covered?"));
        assert!(l1_word.present_as_word("Is \u{4e3b}\u{65e5}2\u{3055}\u{3093} covered?"));
        assert!(l1_word.present_as_word("Is 2\u{4e3b}\u{65e5} covered?"));
        // H1 regressions from wide.mjs: glued "and", consecutive marks, digit-only glued, alphanumeric parts.
        let mut reg = NameGuard::default();
        reg.set_services(&[
            "O'Brien & Prayer".to_owned(),
            "Night && And".to_owned(),
            "And & And".to_owned(),
            "24/7 Prayer".to_owned(),
            "Youth + Table & 3rd St.".to_owned(),
        ]);
        for text in [
            "Is O'BrienAndPrayer covered?",
            "and Night &&& And and the team",
            "Is And & And covered?",
            "Is And and And covered?",
            "Is 247 Prayer covered?",
            "Is Youth+Tableand3rd St. covered?",
            "Is 3rd St. covered?",
        ] {
            assert!(reg.service_named(text), "H1 regression: {text:?}");
        }
        assert!(!reg.service_named("is and and and covered?"));
        // Codex review 9, H2: NameGuard::present catches a short multi-word name across a line break too.
        let mut h2_person = NameGuard::default();
        h2_person.remember(&["A B".to_owned()]);
        assert!(h2_person.present("Could you cover A\nB on Sunday?"));
        // Codex review 10, #H1, #H2: unified NFKC/symbol-word normal form across names and text.
        // Exact H1 repro in its own guard (without plain YTH shadowing it).
        let mut r10_h1 = NameGuard::default();
        r10_h1.set_services(&["YTH\u{2122}".to_owned(), "Weekend Worship".to_owned()]);
        for text in [
            "Who is serving at YTH\u{2122}?",
            "Who is serving at YTH TM?",
            "Who is serving at YTHTM?",
            "Who is serving at yth tm?",
        ] {
            assert!(r10_h1.service_named(text), "Codex review 10, #H1: {text:?}");
        }
        let mut r10_nfkc = NameGuard::default();
        r10_nfkc.set_services(&[
            "\u{2122}YTH".to_owned(),
            "YTH\u{2122}Night".to_owned(),
            "YTH\u{2120}".to_owned(),
            "Kids\u{00b2}".to_owned(),
            "\u{00b2}Kids".to_owned(),
            "Kids\u{00b2}Night".to_owned(),
            "Kids\u{2082}".to_owned(),
            "\u{00bd} Hour".to_owned(),
            "\u{2460} Youth".to_owned(),
            "\u{2163} Worship".to_owned(),
            "\u{fb01}re Night".to_owned(),
            "5\u{338f}".to_owned(),
            "20\u{2103}".to_owned(),
            "Lantern\u{2026}".to_owned(),
            "\u{ff39}\u{ff34}\u{ff28}".to_owned(),
            "Weekend Worship".to_owned(),
        ]);
        for text in [
            "Who is serving at \u{2122}YTH?",
            "Who is serving at TM YTH?",
            "Who is serving at YTH\u{2122}Night?",
            "Who is serving at YTH TM Night?",
            "Who is serving at YTHTMNight?",
            "Who is serving at YTH\u{2120}?",
            "Who is serving at YTH SM?",
            "Who is serving at Kids\u{00b2}?",
            "Who is serving at Kids2?",
            "Who is serving at Kids 2?",
            "Who is serving at \u{00b2}Kids?",
            "Who is serving at 2Kids?",
            "Who is serving at Kids\u{00b2}Night?",
            "Who is serving at Kids\u{2082}?",
            "Who is serving at \u{00bd} Hour?",
            "Who is serving at 1/2 Hour?",
            "Who is serving at \u{2460} Youth?",
            "Who is serving at 1 Youth?",
            "Who is serving at \u{2163} Worship?",
            "Who is serving at IV Worship?",
            "Who is serving at \u{fb01}re Night?",
            "Who is serving at fire Night?",
            "Who is serving at 5\u{338f}?",
            "Who is serving at 5 kg?",
            "Who is serving at 5kg?",
            "Who is serving at 20\u{2103}?",
            "Who is serving at 20 \u{00b0}C?",
            "Who is serving at 20 C?",
            "Who is serving at Lantern\u{2026}?",
            "Who is serving at Lantern...?",
            "Who is serving at \u{ff39}\u{ff34}\u{ff28}?",
        ] {
            assert!(r10_nfkc.service_named(text), "Codex review 10, #H1/#H2: {text:?}");
        }
        // Person-name sibling: Riley™ caught even without prior Ask cleaning.
        let mut r10_person = NameGuard::default();
        r10_person.remember(&["Riley Thornbury".to_owned()]);
        assert!(r10_person.present_as_word("Is Riley\u{2122} free?"));
        assert!(r10_person.present_in_prose("Is Riley\u{2122} free?"));
        assert!(!r10_person.present_as_word("Is RileyTM free?"));
        for ordinary in ["2nd service", "\u{00bd} of the team", "10 \u{00b0}C", "the 9:30 is full"] {
            assert!(!r10_nfkc.service_named(ordinary), "Codex review 10 ordinary: {ordinary:?}");
        }
        // Codex review 10, #L1: unspaced and other scripts' own digits respect number boundaries.
        let mut r10_l1 = NameGuard::default();
        r10_l1.set_services(&[
            "\u{0e23}\u{0e2d}\u{0e1a} \u{0e52}".to_owned(),
            "\u{0e52} \u{0e23}\u{0e2d}\u{0e1a}".to_owned(),
            "\u{0eae}\u{0ead}\u{0e9a} \u{0ed2}".to_owned(),
            "\u{179c}\u{17c1}\u{1793} \u{17e2}".to_owned(),
            "\u{1021}\u{1005}\u{102e}\u{1021}\u{1005}\u{1009}\u{103a} \u{1042}".to_owned(),
            "\u{062e}\u{062f}\u{0645}\u{0629} \u{0662}".to_owned(),
            "\u{0938}\u{0947}\u{0935}\u{093e} \u{0968}".to_owned(),
            "Lantern Night".to_owned(),
        ]);
        for longer in [
            "Is \u{0e23}\u{0e2d}\u{0e1a} \u{0e52}\u{0e51} covered?",
            "Is \u{0e51}\u{0e52} \u{0e23}\u{0e2d}\u{0e1a} covered?",
            "Is \u{0e23}\u{0e2d}\u{0e1a} \u{0e52}1 covered?",
            "Is \u{0eae}\u{0ead}\u{0e9a} \u{0ed2}\u{0ed1} covered?",
            "Is \u{179c}\u{17c1}\u{1793} \u{17e2}\u{17e1} covered?",
            "Is \u{1021}\u{1005}\u{102e}\u{1021}\u{1005}\u{1009}\u{103a} \u{1042}\u{1041} covered?",
            "Is \u{062e}\u{062f}\u{0645}\u{0629} \u{0662}\u{0661} covered?",
            "Is \u{0938}\u{0947}\u{0935}\u{093e} \u{0968}\u{0967} covered?",
        ] {
            assert!(!r10_l1.service_named(longer), "Codex review 10, #L1 longer: {longer:?}");
        }
        for exact in [
            "Is \u{0e23}\u{0e2d}\u{0e1a} \u{0e52} covered?",
            "Is \u{0e52} \u{0e23}\u{0e2d}\u{0e1a} covered?",
            "Is \u{0eae}\u{0ead}\u{0e9a} \u{0ed2} covered?",
            "Is \u{179c}\u{17c1}\u{1793} \u{17e2} covered?",
            "Is \u{1021}\u{1005}\u{102e}\u{1021}\u{1005}\u{1009}\u{103a} \u{1042} covered?",
            "Is \u{062e}\u{062f}\u{0645}\u{0629} \u{0662} covered?",
            "Is \u{0938}\u{0947}\u{0935}\u{093e} \u{0968} covered?",
        ] {
            assert!(r10_l1.service_named(exact), "Codex review 10, #L1 exact: {exact:?}");
        }
        // L1 sibling: Thai digit in person name via present_as_word.
        let mut r10_l1_word = NameGuard::default();
        r10_l1_word.remember(&["\u{0e23}\u{0e2d}\u{0e1a}\u{0e52}".to_owned()]);
        assert!(!r10_l1_word.present_as_word("Is \u{0e23}\u{0e2d}\u{0e1a}\u{0e52}\u{0e51} covered?"));
        assert!(r10_l1_word.present_as_word("Is \u{0e23}\u{0e2d}\u{0e1a}\u{0e52} covered?"));
    }

    #[test]
    fn compat_form_matches_whole_string_nfkc_and_unifies_service_keys_codex_review_11_h1() {
        assert_eq!(compat_form("\u{ff76}\u{ff9e}\u{ff72}\u{ff84}\u{ff9e}"), "\u{30ac}\u{30a4}\u{30c9}");
        assert_eq!(compat_form("\u{1100}\u{1161}"), "\u{ac00}");
        assert_eq!(compat_form("\u{3131}\u{314f}"), "\u{ac00}");
        assert_eq!(compat_form("\u{ffa1}\u{ffc2}"), "\u{ac00}");
        assert_eq!(compat_form("c\u{0300}\u{0327}"), "\u{00e7}\u{0300}");
        assert_eq!(compat_form("a\u{ff9e}\u{0301}"), "\u{00e1}\u{3099}");
        assert_eq!(compat_form("\u{3317}\u{ff9e}"), "\u{30ad}\u{30ed}\u{30ef}\u{30c3}\u{30c9}");
        assert_eq!(compat_form("a\u{2122}\u{0301}b"), "a T\u{1e3e} b");
        assert_eq!(compat_form("a1\u{0e33}\u{0e33}b"), "a1\u{0e4d}\u{0e32}\u{0e4d}\u{0e32}b");
        assert_eq!(norm_exact("\u{ff76}\u{ff9e}\u{ff72}\u{ff84}\u{ff9e}"), norm_exact("\u{30ac}\u{30a4}\u{30c9}"));
        let mut guard = NameGuard::default();
        guard.set_services(&["\u{30ac}\u{30a4}\u{30c9}".to_owned(), "\u{ff76}\u{ff9e}\u{ff72}\u{ff84}\u{ff9e}".to_owned()]);
        assert_eq!(guard.services[0].len(), 1);
        assert!(guard.service_named("Is \u{ff76}\u{ff9e}\u{ff72}\u{ff84}\u{ff9e} covered?"));
        // Calendar word with trailing mark ("Sunday +") and NFKC-unchanged non-decimal number signs ("❶", "⓫", "❶ Sunday").
        let mut plus = NameGuard::default();
        plus.set_services(&[
            "Sunday +".to_owned(),
            "\u{2776}".to_owned(),
            "\u{24eb}".to_owned(),
            "\u{2776} Sunday".to_owned(),
            "Weekend Worship".to_owned(),
        ]);
        assert!(plus.service_named("Is Sunday + covered?"));
        assert!(!plus.service_named("Is Sunday covered?"));
        assert!(plus.service_named("Is \u{2776} covered?"));
        assert!(plus.service_named("Is \u{24eb} covered?"));
        assert!(plus.service_named("Is \u{2776} Sunday covered?"));
        // Property test in Rust over every Unicode scalar NFKC changes: (a) without added spaces equals NFKC, (b) idempotent.
        let nfkc = ComposingNormalizerBorrowed::new_nfkc();
        let contexts = ["a", "7", "\u{0301}", "\u{0327}", "\u{30ab}", "\u{ff76}", "\u{ff9e}", "\u{1100}", "\u{ac00}"];
        let mut changed = 0usize;
        for c in '\u{80}'..=char::MAX {
            let mut buf = [0u8; 4];
            let s: &str = c.encode_utf8(&mut buf);
            if nfkc.normalize(s) == s {
                continue;
            }
            changed += 1;
            let mut samples = vec![s.to_owned()];
            for ctx in contexts {
                samples.push(format!("{ctx}{s}"));
                samples.push(format!("{s}{ctx}"));
            }
            for text in samples {
                let norm = compat_form(&text);
                let whole = nfkc.normalize(&text);
                // (a) removing only added ASCII spaces gives whole-string NFKC.
                let mut ni = norm.chars().peekable();
                let mut wi = whole.chars().peekable();
                while ni.peek().is_some() || wi.peek().is_some() {
                    if ni.peek() == wi.peek() {
                        ni.next();
                        wi.next();
                    } else if ni.peek() == Some(&' ') {
                        ni.next();
                    } else {
                        panic!("NFKC mismatch for {text:?}: norm={norm:?} whole={whole:?}");
                    }
                }
                // (b) idempotent.
                assert_eq!(compat_form(&norm), norm, "not idempotent: {text:?}");
            }
        }
        assert!(changed > 4000);
    }

    /// core/test/service-names-generated.json: deterministic matrix of fictional names across all
    /// capitals, conjunction swaps, sign spacing, plurals/possessives, and boundary characters,
    /// plus ordinary church questions that must pass untouched (Codex review 8).
    #[test]
    fn generated_service_names_match_the_webview_matrix() {
        #[derive(serde::Deserialize)]
        struct Generated {
            services: Vec<String>,
            frames: Vec<(String, String)>,
            variants: Vec<(String, Vec<usize>)>,
            ordinary: Vec<String>,
            compat: Vec<(String, String)>,
        }
        let file: Generated = serde_json::from_str(include_str!(
            "../../test/service-names-generated.json"
        ))
        .unwrap();
        assert!(file.services.len() >= 25);
        assert!(file.ordinary.len() >= 60);
        assert!(file.compat.len() > 5000);
        for (input, expected) in &file.compat {
            assert_eq!(compat_form(input), *expected, "compat mismatch: {input:?}");
        }
        let mut guard = NameGuard::default();
        guard.set_services(&file.services);
        let mut total = 0usize;
        for (base, exempt) in &file.variants {
            for (idx, (before, after)) in file.frames.iter().enumerate() {
                let text = format!("{before}{base}{after}");
                let expected = !exempt.contains(&idx);
                assert_eq!(guard.service_named(&text), expected, "{text:?}");
                total += 1;
            }
        }
        assert!(total > 10_000);
        for question in &file.ordinary {
            assert!(!guard.service_named(question), "{question:?}");
        }
    }

    #[test]
    fn the_shared_parity_vectors_find_names_as_the_webview_does() {
        let parity = parity();
        let mut guard = NameGuard::default();
        guard.remember(&parity.roster);
        for text in &parity.names.found {
            assert!(guard.present_as_word(text), "{text:?}");
        }
        for text in &parity.names.not_found {
            assert!(!guard.present_as_word(text), "{text:?}");
        }
        assert!(parity.names.found.len() >= 40 && parity.names.not_found.len() >= 10);
    }

    #[test]
    fn names_spelled_with_separators_are_found_in_a_letters_and_numbers_copy() {
        let mut guard = NameGuard::default();
        guard.remember(&[
            "Riley Fictional".to_string(),
            "Sam Li".to_string(),
            "小龍".to_string(),
        ]);
        for text in [
            "R.i.l.e.y",
            "R i l e y",
            "Ri-ley",
            "r_i_l_e_y",
            "R\u{200b}i l\u{2019}e-y",
            "F-i-c-t-i-o-n-a-l",
            "小 龍",
        ] {
            assert!(guard.present(text), "{text:?}");
        }
        // Short parts keep their stricter rules; the compact copy is only for 4+ characters.
        for text in ["S a m", "s.a.m", "a l i", "mail it"] {
            assert!(!guard.present(text), "{text:?}");
        }
    }

    #[test]
    fn remembered_names_are_found_through_case_accents_and_disguises() {
        let mut guard = NameGuard::default();
        guard.remember(&[
            "Avery Fictional".to_string(),
            "José Ñúñez".to_string(),
            "Al Li".to_string(),
            "小龍".to_string(),
        ]);
        for text in [
            "Hi AVERY, can you help?",
            "Thanks, avéry",
            "Ａｖｅｒｙ",
            "A\u{200b}very",
            "jose",
            "JOSÉ ÑÚÑEZ",
            "nunez family",
            "fictionally speaking",
            "ask Al first",
            "AL.",
            "li",
            "小龍さん",
        ] {
            assert!(guard.present(text), "{text:?}");
        }
        for text in [
            "Hi [Volunteer A], could you help this Sunday?",
            "always",
            "alive",
            "lily",
            "",
        ] {
            assert!(!guard.present(text), "{text:?}");
        }
        assert!(NameGuard::default().is_empty());
        assert!(!NameGuard::default().present("anything at all"));
    }

    #[test]
    fn rewording_keeps_its_substring_rule_with_stroked_letters_folded() {
        // Rewording's rule is unchanged; only fold spells stroked letters plainly, so more is caught.
        let mut guard = NameGuard::default();
        guard.remember(&[
            "Søren Bjørnstad".to_string(),
            "Mary Kate Strauß".to_string(),
        ]);
        for text in ["Hi Soren", "BJORNSTAD", "sorensen", "Strauss", "S.o.r.e.n"] {
            assert!(guard.present(text), "{text:?}");
        }
        // Joined runs are Ask's terms only, so rewording's term set is exactly as before.
        assert_eq!(guard.len(), 7);
        assert!(!guard.present("Mark Kat"));
    }

    #[test]
    fn ask_matches_whole_words_while_rewording_stays_strict() {
        // The same vectors as core/test/ask.test.ts ("matches names as whole words ...").
        let mut guard = NameGuard::default();
        guard.remember(&["Tim Fictional".to_string(), "Will Grace".to_string()]);
        assert!(!guard.present_as_word("What time is it? Is anyone willing? Gracefully."));
        for text in [
            "Is Tim free?",
            "tim's",
            "TIMS",
            "Will can't",
            "Ask GRACE",
            "T.i.m is out",
            "Graces",
            "Ask T\u{200b}im",
            "\u{ff34}\u{ff49}\u{ff4d}?",
            // Digits and unspaced scripts are boundaries (coordinator decision 2026-11-13).
            "Tim2",
            "Tim\u{3055}\u{3093}",
        ] {
            assert!(guard.present_as_word(text), "{text:?}");
        }
        // Rewording keeps substring matching: "time" still refuses there.
        assert!(guard.present("What time is it?"));
        let mut sam = NameGuard::default();
        sam.remember(&["Sam Whitcombe".to_string(), "\u{738b}\u{4f1f}".to_string()]);
        assert!(!sam.present_as_word("Who could cover at the same time as the 9:30 service?"));
        assert!(sam.present("Who could cover at the same time as the 9:30 service?"));
        for text in [
            "Can Sam help?",
            "sam's",
            "SAM",
            "S.a.m",
            "S a m",
            "Whitcombes",
            "\u{738b}\u{4f1f}\u{80fd}\u{6765}\u{5417}",
        ] {
            assert!(sam.present_as_word(text), "{text:?}");
        }
        // Documented narrowing: split into two ordinary words, or glued inside another word.
        for text in ["Sa m", "Samwise", "awesome", "a b c d", "S, a, m"] {
            assert!(!sam.present_as_word(text), "{text:?}");
        }
        assert!(!NameGuard::default().present_as_word("anything"));
    }

    #[test]
    fn overlapping_occurrences_are_all_checked() {
        let mut guard = NameGuard::default();
        guard.remember(&["A-A".to_string()]);
        // The first "a-a" is glued to "x"; the overlapping second one stands alone.
        assert!(guard.present_as_word("xa-a-a"));
    }

    /// The rule `Terms::whole_word` implements, term by term over every occurrence, as the guard
    /// read it before the index.
    fn whole_word_by_scan(text: &str, terms: &BTreeSet<String>) -> bool {
        terms.iter().any(|term| {
            if unspaced(term) {
                return unspaced_bounded(text, term);
            }
            occurrences(text, term).any(|at| bounded(text, at, term))
        })
    }

    #[test]
    fn the_indexed_search_finds_exactly_what_a_scan_of_every_term_finds() {
        let parity = parity();
        let mut roster = parity.roster.clone();
        roster.extend(
            [
                "A-A",
                "O\u{2019}Neil-Smith",
                "Jean-Luc D\u{b4}Arcy",
                "Al Li",
                "2Pac Fictional",
                "\u{674e} \u{5c0f}\u{9f8d}",
            ]
            .map(str::to_owned),
        );
        let mut guard = NameGuard::default();
        guard.remember(&roster);
        let mut texts: Vec<String> = parity.names.found.clone();
        texts.extend(parity.names.not_found.clone());
        texts.extend(
            [
                "xa-a-a",
                "a-a",
                "Rileys and Riley's",
                "o'neil-smith's",
                "jean-luc d'arcy",
                "ask al first",
                "alli",
                "2pac",
                "x2pac",
                "\u{674e}\u{5c0f}\u{9f8d}\u{3055}\u{3093}",
                "",
                "s",
                "rileyss",
            ]
            .map(str::to_owned),
        );
        for text in &texts {
            let folded = fold(text);
            assert_eq!(
                guard.word_terms.whole_word(&folded),
                whole_word_by_scan(&folded, &guard.word_terms.all),
                "{text:?}"
            );
        }
    }

    /// core/test/ask-parity.json `capitalizedCommonWords`, which core/test/harness/names.test.ts
    /// runs against the webview's rule.
    #[test]
    fn capitalized_common_words_match_the_webview_rule() {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("../../test/ask-parity.json")).unwrap();
        let list = |path: &str| -> Vec<String> {
            serde_json::from_value(all.pointer(path).unwrap().clone()).unwrap()
        };
        let mut guard = NameGuard::default();
        guard.remember(&list("/capitalizedCommonWords/roster"));
        let found = list("/capitalizedCommonWords/found");
        let not_found = list("/capitalizedCommonWords/notFound");
        assert!(found.len() >= 20 && not_found.len() >= 10);
        for text in &found {
            assert!(guard.present_in_prose(text), "{text:?}");
        }
        for text in &not_found {
            assert!(!guard.present_in_prose(text), "{text:?}");
            // The strict rules still find them.
            assert!(guard.present_as_word(text), "{text:?}");
        }
        // Disguises stay strict: lookalike letters, spelled out, invisible characters folded away.
        for text in [
            "who w\u{456}ll cover",
            "w-i-l-l is free",
            "Who Wi\u{200b}ll cover",
            "\u{ff37}ill",
        ] {
            assert!(guard.present_in_prose(text), "{text:?}");
        }
        assert!(!guard.present_in_prose("who wi\u{200b}ll cover"));
        assert!(crate::fixed::common_words().contains("will"));
    }

    /// core/test/ask-parity.json `partedNames`, which core/test/harness/names.test.ts runs against the webview's rule (Codex review 18, #1).
    #[test]
    fn a_name_with_its_letters_parted_otherwise_is_found_as_the_webview_finds_it() {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("../../test/ask-parity.json")).unwrap();
        let list = |path: &str| all.pointer(path).unwrap().clone();
        let pairs: Vec<(String, String)> = serde_json::from_value(list("/partedNames/pairs")).unwrap();
        let parts: Vec<(String, String)> = serde_json::from_value(list("/partedNames/parts")).unwrap();
        assert!(pairs.len() >= 60 && parts.len() >= 25);
        let other = pairs.iter().map(|(name, typed)| (typed.clone(), name.clone()));
        for (name, typed) in pairs.iter().cloned().chain(other).chain(parts) {
            let mut guard = NameGuard::default();
            guard.remember([&name]);
            let text = format!("Is {typed} serving?");
            assert!(guard.present_in_prose(&text), "{name:?} typed {typed:?}");
            assert!(guard.present_as_word(&text), "{name:?} typed {typed:?}");
            assert!(guard.present_as_word_strict(&text), "{name:?} typed {typed:?}");
            assert!(guard.present(&text), "{name:?} typed {typed:?}");
        }
        // Initials however they are typed, whatever case the rest is recorded in (Codex review 21, #1).
        for group in list("/partedNames/initials").as_array().unwrap() {
            let of = |key: &str| -> Vec<String> { serde_json::from_value(group[key].clone()).unwrap() };
            let surname = group["surname"].as_str().unwrap();
            for name in &of("recorded") {
                let mut guard = NameGuard::default();
                guard.remember([&name.to_string()]);
                let whole = of("typed").into_iter().chain(of("beside"));
                let whole = whole.flat_map(|t| [format!("{t} {surname}"), format!("{surname}, {t}")]);
                for typed in of("typed").into_iter().chain(whole) {
                    let text = format!("Is {typed} serving?");
                    assert!(guard.present_in_prose(&text), "{name:?} typed {typed:?}");
                    assert!(guard.present_as_word(&text), "{name:?} typed {typed:?}");
                    assert!(guard.present_as_word_strict(&text), "{name:?} typed {typed:?}");
                    assert!(typed == typed.to_lowercase() || guard.present(&text), "{name:?} typed {typed:?}");
                }
                for text in &of("not") {
                    assert!(!guard.parted(text, Some(crate::fixed::common_words())), "{name:?}: {text:?}");
                }
            }
        }
        // Any two capitals someone has, whichever letters they are (Codex review 22, #1).
        for (x, y) in ('A'..='Z').flat_map(|x| ('A'..='Z').map(move |y| (x, y))) {
            let recorded = [format!("{x} {y}"), format!("{x}{y}"), format!("{x}.{y}.")];
            for name in recorded.iter().flat_map(|own| [own.clone(), format!("{own} Thornbury")]) {
                let mut guard = NameGuard::default();
                guard.remember([&name]);
                for typed in recorded.iter().cloned().chain([format!("{x}. {y}."), format!("{x}.{y}.").to_lowercase()]) {
                    let text = format!("Is {typed} serving?");
                    assert!(guard.present_in_prose(&text), "{name:?} typed {typed:?}");
                    assert!(guard.present_as_word(&text), "{name:?} typed {typed:?}");
                    assert!(guard.present_as_word_strict(&text), "{name:?} typed {typed:?}");
                    assert!(guard.present(&text), "{name:?} typed {typed:?}");
                }
            }
        }
        // "AM" and "PM" are a time only after a number that can be an hour, and never someone's (Codex review 23, #1).
        let of = |key: &str| -> Vec<String> { serde_json::from_value(list(&format!("/partedNames/clock/{key}"))).unwrap() };
        for name in of("recorded") {
            let mut guard = NameGuard::default();
            guard.remember([&name]);
            for text in of("person") {
                assert!(guard.present_in_prose(&text) && guard.present_as_word(&text), "{name:?}: {text:?}");
                assert!(guard.present_as_word_strict(&text) && guard.present(&text), "{name:?}: {text:?}");
            }
            for text in of("times") {
                assert!(!guard.parted(&text, Some(crate::fixed::common_words())), "{name:?}: {text:?}");
            }
        }
        // Two small letters typed apart are never someone's initials (Codex review 23, #5).
        for (x, y) in ('A'..='Z').flat_map(|x| ('A'..='Z').map(move |y| (x, y))) {
            let own = [format!("{x}{y}"), format!("{x}.{y}."), format!("{x} {y}"), format!("{x}. {y}.")];
            for name in own.iter().map(|own| format!("{own} Thornbury")).chain([own[0].clone()]) {
                let mut guard = NameGuard::default();
                guard.remember([&name]);
                let (x, y) = (x.to_lowercase(), y.to_lowercase());
                for text in [format!("Is there {x} {y} team?"), format!("Who is on the {x} {y} unit?"), format!("Is it plan {x} or {y}?")] {
                    assert!(!guard.parted(&text, Some(crate::fixed::common_words())), "{name:?}: {text:?}");
                }
            }
        }
        for (name, text) in [("ABT Thornbury", "Is there a bt team?"), ("ABT Thornbury", "Is there ab t team?"), ("D T Thornbury", "Don't we need two?"), ("I T Thornbury", "Is it covered?"), ("I S Thornbury", "Is i s right?"), ("A M Thornbury", "Is 9 AM covered?"), ("P M Thornbury", "Is 6:30 P.M. covered?"), ("A M Thornbury", "Who else i am asking")] {
            let mut guard = NameGuard::default();
            guard.remember([&name.to_string()]);
            assert!(!guard.parted(text, Some(crate::fixed::common_words())), "{name:?}: {text:?}");
        }
        let roster: Vec<String> = serde_json::from_value(list("/partedNames/roster")).unwrap();
        let ordinary: Vec<String> = serde_json::from_value(list("/partedNames/ordinary")).unwrap();
        let mut guard = NameGuard::default();
        guard.remember(&roster);
        assert!(ordinary.len() >= 200);
        for text in &ordinary {
            assert!(!guard.parted(text, Some(crate::fixed::common_words())), "{text:?}");
        }
        for text in ["Is will is serving?", "Is will, is serving?", "Is Will. Is it serving?"] {
            assert!(!guard.parted(text, Some(crate::fixed::common_words())), "{text:?}");
        }
        // A look-alike letter does not hide one either.
        let mut guard = NameGuard::default();
        guard.remember(&["MaryAnn OBrien".to_string()]);
        assert!(guard.present_in_prose("Is M\u{430}ry Ann O'Brien serving?"));
    }

    /// core/test/ask-parity.json `partedNames.table`, cell for cell as core/test/harness/names.test.ts reads it (Codex review 25, #1).
    #[test]
    fn a_name_parted_at_any_place_is_found_as_the_webview_finds_it() {
        let all: serde_json::Value = serde_json::from_str(include_str!("../../test/ask-parity.json")).unwrap();
        let of = |key: &str| all.pointer(&format!("/partedNames/table/{key}")).unwrap().clone();
        let list = |key: &str| -> HashSet<String> { serde_json::from_value(of(key)).unwrap() };
        let (words, little, ending, own) = (list("words"), list("little"), list("ending"), list("own"));
        let common = crate::fixed::common_words();
        let cap = |w: &str| w[..1].to_uppercase() + &w[1..];
        let (mut cells, mut sent, mut wrong) = (0, 0, Vec::new());
        for (names, other) in [("given", "Thornbury"), ("surnames", "Quincy")] {
            let names = of(names).as_str().unwrap().to_lowercase();
            for (name, at) in names.split(' ').flat_map(|name| (1..name.len()).map(move |at| (name, at))) {
                let (a, b) = name.split_at(at);
                let split = format!("{a}|{b}");
                let apart = words.contains(&split) || little.contains(&split);
                for (r, recorded) in [cap(name), name.to_uppercase(), name.to_owned(), cap(a) + &cap(b)].into_iter().enumerate() {
                    let beside = if r == 1 { other.to_uppercase() } else { other.to_owned() };
                    let full = if other == "Quincy" { format!("{beside} {recorded}") } else { format!("{recorded} {beside}") };
                    let mut guard = NameGuard::default();
                    guard.remember([&full]);
                    for gap in [".", ". ", "-", " - ", "'", "\u{2019}", " "] {
                        let small = format!("{a}{gap}{b}");
                        for (c, typed) in [cap(a) + gap + &cap(b), small.to_uppercase(), small].into_iter().enumerate() {
                            let says = match gap {
                                "'" | "\u{2019}" => ending.contains(&split) || c == 2 && own.contains(&split),
                                "." => false,
                                "-" => r < 3 && c == 2 && words.contains(&split),
                                _ => r < 3 && apart && (c == 2 || c == 0 && gap != " "),
                            };
                            for (n, said) in [typed.clone(), format!("{other} {typed}"), format!("{typed} {other}"), format!("{typed}, {other}")].iter().enumerate() {
                                let (text, keep) = (format!("Is {said} serving?"), n > 0 || !says);
                                cells += 1;
                                sent += usize::from(!keep);
                                if guard.parted(&text, Some(common)) != keep
                                    || keep && cells % 53 == 0 && !(guard.present_in_prose(&text) && guard.present(&format!("Could you help, {said}?")))
                                {
                                    wrong.push(format!("{full} typed {said}"));
                                }
                            }
                        }
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{} {:?}", wrong.len(), &wrong[..wrong.len().min(20)]);
        assert_eq!((cells, sent), (347_088, 1_295));
        let pairs = |key: &str| -> Vec<(String, String)> { serde_json::from_value(of(key)).unwrap() };
        for (name, typed) in pairs("person") {
            let mut guard = NameGuard::default();
            guard.remember([&name]);
            assert!(guard.present_in_prose(&format!("Is {typed} serving?")), "{name:?} typed {typed:?}");
            assert!(guard.present(&format!("Could you help, {typed}?")), "{name:?} typed {typed:?}");
        }
        for (name, text) in pairs("asked") {
            let mut guard = NameGuard::default();
            guard.remember([&name]);
            assert!(guard.present_in_prose(&text) && guard.present(&text), "{name:?}: {text:?}");
        }
        for (name, text) in pairs("said") {
            let mut guard = NameGuard::default();
            guard.remember([&name]);
            assert!(!guard.parted(&text, Some(common)), "{name:?}: {text:?}");
        }
        let mut guard = NameGuard::default();
        let names = format!("{} {}", of("given").as_str().unwrap(), of("surnames").as_str().unwrap());
        guard.remember(&names.split(' ').flat_map(|n| [format!("{n} Zyle"), format!("{} Zyle", n.to_uppercase())]).collect::<Vec<_>>());
        for text in list("sentences") {
            assert!(!guard.parted(&text, Some(common)), "{text:?}");
        }
    }

    #[test]
    fn phrases_are_runs_of_two_or_more_parts_of_one_name_in_any_case_or_spacing() {
        let mut guard = NameGuard::default();
        guard.remember(&[
            "Way Long".to_string(),
            "Grace Center".to_string(),
            "Mary Kate Strau\u{df}".to_string(),
            "Hope".to_string(),
        ]);
        for text in [
            "way long",
            "Way, Long",
            "WAY\nLONG",
            "way - long",
            "mary kate",
            "Kate Strauss",
            "MARY KATE STRAUSS",
            "the way longs",
        ] {
            assert!(guard.present_as_phrase(text), "{text:?}");
        }
        for text in [
            "took too long",
            "Planning Center",
            "a long way",
            "way 0 long",
            "hope",
            "Mary Strauss",
            "waylong",
        ] {
            assert!(!guard.present_as_phrase(text), "{text:?}");
        }
    }

    /// core/test/ask-parity.json `pendingNative`: native-only so far.
    #[test]
    fn lookalike_letters_and_invisible_characters_do_not_hide_a_name() {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("../../test/ask-parity.json")).unwrap();
        let list = |path: &str| -> Vec<String> {
            serde_json::from_value(all.pointer(path).unwrap().clone()).unwrap()
        };
        let mut guard = NameGuard::default();
        guard.remember(&list("/roster"));
        for text in list("/pendingNative/names/found") {
            assert!(guard.present_as_word(&text), "{text:?}");
            assert!(guard.present_as_word_strict(&text), "{text:?}");
        }
        for text in list("/pendingNative/names/notFound") {
            assert!(!guard.present_as_word(&text), "{text:?}");
            assert!(!guard.present_as_word_strict(&text), "{text:?}");
        }
        // Rewording's broader rule reads them too.
        assert!(guard.present("Hi R\u{456}ley"));
        assert!(guard.present("Hi Ri\u{3164}ley"));
        // A name written in Greek or Cyrillic is still found as itself.
        assert!(guard.present_as_word("\u{39d}\u{3b9}\u{3ba}\u{3bf}\u{3c2}?"));
        // The Hangul fillers fold away; ordinary Hangul doesn't.
        assert_eq!(fold("a\u{3164}b\u{115f}c\u{ffa0}d\u{2800}e"), "abcde");
        assert_eq!(fold("\u{ae40}"), "\u{1100}\u{1175}\u{11b7}");
    }

    #[test]
    fn the_agent_rule_also_reads_names_spelled_out_across_wider_gaps() {
        let mut guard = NameGuard::default();
        guard.remember(&["Riley Thornbury".to_string(), "Sam Whitcombe".to_string()]);
        for text in [
            "R\ni\nl\ne\ny",
            "R\ti\tl\te\ty",
            "R....i....l....e....y",
            "R  /  i  /  l  /  e  /  y",
            "R -- i -- l -- e -- y",
            "S -- a -- m",
            "S\ta\tm",
            "S\na\nm",
            "S / a / m",
        ] {
            assert!(guard.present_as_word_strict(text), "{text:?}");
        }
        // Ask's own rule is unchanged (these are in the webview's notFound vectors or beside them).
        for text in ["R\ni\nl\ne\ny", "R....i....l....e....y", "S -- a -- m"] {
            assert!(!guard.present_as_word(text), "{text:?}");
        }
        // Still whole letters only: ordinary words, a list of letters, gaps past eight.
        for text in [
            "Is Ri ley free?",
            "Samwise",
            "a b c d",
            "S, a, m",
            "R.........i.........l.........e.........y",
            "Plan A, B or C",
        ] {
            assert!(!guard.present_as_word_strict(text), "{text:?}");
        }
    }
}
