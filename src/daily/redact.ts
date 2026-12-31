/**
 * Taking a figure's name out of text about them.
 *
 * The name is withheld until the end (see `clues.ts`), and everything the
 * clues are cut from was written to go under it: "Humean" in a tradition,
 * "Sun Wukong" in an idea, "Ockham" as the town as well as the man. So this
 * matches the family of words a name makes, not just the name.
 *
 * Folding strips accents and the letters that stand in for a glottal stop, so
 * `Ibn ʿArabī` in the name finds `Ibn Arabi` in the prose.
 */

/** What stands where a name was. Drawn as a rule and read aloud as a word. */
export const BLANK = '[…]'

/** Words in names that are not anybody's name. Folded. */
const ORDINARY = new Set([
  'the', 'and', 'for', 'von', 'van', 'del', 'ibn', 'bin', 'saint', 'swami', 'younger', 'elder',
  'god', 'goddess', 'king', 'queen', 'mother', 'father', 'emperor', 'emperors', 'sun', 'moon',
  'sea', 'west', 'east', 'north', 'south', 'great', 'mythology', 'deity', 'creature', 'folklore',
  'myth', 'roman', 'greek', 'philosopher', 'yellow', 'jade', 'spirit', 'rainbow', 'serpent',
])

/** Endings a short name takes: Plato's, Platonic, Kantian, Marxism. */
const ENDINGS = /^(?:s|es|n|an|ian|ean|ist|ists|ism|ic|nic|nism|nist|nists)$/

export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\p{M}ʿʾʼʻ‘’'`]/gu, '')
    .toLowerCase()
    .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ð/g, 'd')
    .replace(/æ/g, 'ae').replace(/þ/g, 'th').replace(/ß/g, 'ss')
}

/** The article in Al-Kindī, which is in half the Arabic there is. */
const isWord = (part: string) => part.length > 1 && part !== 'al' && part !== 'de' && part !== 'of'
  && part !== 'la' && part !== 'le' && !ORDINARY.has(part)

/** Every part of a figure's names worth hiding, folded. */
export function nameParts(names: readonly string[]): string[] {
  return [...new Set(names.flatMap((name) => fold(name).split(/[^\p{L}\p{N}]+/u)).filter(isWord))]
}

function gives(word: string, part: string): boolean {
  const folded = fold(word)
  // Set, Sin, Nut and Mill are also ordinary words. Only a capital is a name.
  if (part.length <= 4 && !/^\p{Lu}/u.test(word)) return false
  if (folded === part) return true
  if (part.length <= 5) return folded.startsWith(part) && ENDINGS.test(folded.slice(part.length))
  // Confucius and Confucian, Socrates and Socratic: the last two letters of a
  // long name are its ending, and the rest is nobody else's. Four letters are
  // too few to say that of (Frantz would take France with him), so a stem that
  // short counts only as a whole word: Hermes and the herm.
  const stem = part.slice(0, part.length - 2)
  return folded === stem || folded.startsWith(part.slice(0, Math.max(5, stem.length)))
}

export function redact(text: string, parts: readonly string[]): string {
  const blanked = text.replace(
    /[\p{L}\p{M}\p{N}ʿʾʼʻ]+(?:['’]s)?/gu,
    (word) => {
      const possessive = /['’]s$/.exec(word)?.[0] ?? ''
      const bare = word.slice(0, word.length - possessive.length)
      return parts.some((part) => gives(bare, part)) ? `${BLANK}${possessive}` : word
    },
  )
  // "[…] […]" and "[…]-[…]" are one name with several parts, not several people.
  return blanked.replace(/\[…\](?:[\s-]+\[…\])+/gu, BLANK)
}
