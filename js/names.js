// Procedural star names, built from syllables: a start (consonants + vowel), an optional
// middle (consonant + vowel) and an ending. A few get a suffix like "Prime".
// Edit the lists below to change the flavour of the names.

const NAME_ONSETS = [
  '', '', 'b', 'c', 'd', 'f', 'g', 'h', 'k', 'k', 'l', 'm', 'n', 'p', 'r', 's', 's', 't', 't', 'v', 'z',
  'br', 'cr', 'dr', 'gr', 'kr', 'tr', 'th', 'st', 'sk', 'sh', 'ph', 'ch', 'qu', 'x', 'y', 'w', 'vr', 'zh',
];
const NAME_VOWELS = ['a', 'a', 'e', 'e', 'i', 'i', 'o', 'o', 'u', 'ae', 'ei', 'io', 'au'];
const NAME_MIDDLES = [
  'l', 'r', 'n', 'm', 'v', 'th', 's', 'd', 'k', 't', 'x', 'st', 'nd', 'rv', 'lt', 'sh', 'z', 'g', 'b', 'ph',
];
const NAME_ENDINGS = [
  '', '', '', 'n', 'r', 's', 'x', 'th', 'l', 'm', 'nd', 'rn', 'ra', 'ris', 'ne', 'nus', 'ria', 'lis',
  'ron', 'dor', 'ga', 'ss', 'lyn', 'rax', 'mir', 'tos', 'va', 'des', 'lon', 'sar',
];
const NAME_SUFFIXES = [' Prime', ' Minor', ' Major', ' Nova', ' Reach'];

const pick = a => a[rr(0, a.length)];

// One random name, e.g. "Kalorin", "Threx", "Vaesta Prime".
function makeStarName() {
  let s = pick(NAME_ONSETS) + pick(NAME_VOWELS);
  if (R() < 0.55) s += pick(NAME_MIDDLES) + pick(NAME_VOWELS);
  s += pick(NAME_ENDINGS);
  s = s[0].toUpperCase() + s.slice(1);
  if (R() < 0.06) s += pick(NAME_SUFFIXES);
  return s;
}

// A name reads badly with three vowels or three identical letters in a row, a doubled first
// letter, or if it's very short or long.
const goodName = s => {
  const w = s.split(' ')[0];
  return w.length >= 3 && w.length <= 9 && !/[aeiouy]{3}/i.test(w) && !/(.)\1\1/i.test(w) && !/^(.)\1/i.test(w);
};

// n different star names.
function makeStarNames(n) {
  const used = new Set();
  const out = [];
  let tries = 0;
  while (out.length < n) {
    let s = makeStarName();
    if (++tries > 20000) s += ' ' + (out.length + 1); // safety net; never expected to happen
    if (!goodName(s) || used.has(s)) continue;
    used.add(s);
    out.push(s);
  }
  return out;
}
