import { describe, expect, it } from 'vitest'
import { editDistance, fold, literalScore, MAX_QUERY, prepare, prepareQuery, typoScore } from './match'

const literal = (query: string, name: string) => literalScore(prepareQuery(query), prepare(name))
const typo = (query: string, name: string) => typoScore(prepareQuery(query), prepare(name))

describe('fold', () => {
  it.each([
    ['Ādi Śaṅkara', 'adi sankara'],
    ['Ibn Sīnā', 'ibn sina'],
    ['Ibn ʿArabī', 'ibn arabi'],
    ['Ṭāʾif, Arabia', 'taif arabia'],
    ['Al-Ghazālī', 'al ghazali'],
    ['Søren Kierkegaard', 'soren kierkegaard'],
    ['Njörðr', 'njordr'],
    ['Ọ̀ṣun', 'osun'],
    ['Lạc Long Quân', 'lac long quan'],
    ["Tan'gun", 'tangun'],
    ['  G. W. F.  Hegel ', 'g w f hegel'],
    ['孔子', '孔子'],
    ['?!…', ''],
  ])('%s is typed %s', (text, folded) => {
    expect(fold(text)).toBe(folded)
  })
})

describe('literalScore', () => {
  it('ranks the name, then its start, then a later word, then the inside of one', () => {
    const scores = [
      literal('plato', 'Plato'),
      literal('plato', 'Platonism'),
      literal('plato', 'Middle Platonism'),
      literal('plato', 'Neoplatonism'),
    ]
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(new Set(scores).size).toBe(4)
    expect(scores[3]).toBeGreaterThan(0)
  })

  it('puts a whole word before the start of a longer one', () => {
    expect(literal('marx', 'Karl Marx')).toBeGreaterThan(literal('marx', 'Marxism'))
  })

  it('finds words in any order, and a name run together', () => {
    expect(literal('rushd ibn', 'Ibn Rushd')).toBeGreaterThan(0)
    expect(literal('ibnsina', 'Ibn Sīnā')).toBeGreaterThan(0)
    expect(literal('alghazali', 'Al-Ghazālī')).toBeGreaterThan(0)
  })

  it('does not match one or two letters inside a word', () => {
    expect(literal('at', 'Plato')).toBe(0)
    expect(literal('pl', 'Plato')).toBeGreaterThan(0)
  })

  it('finds nothing for nothing', () => {
    expect(literal('', 'Plato')).toBe(0)
    expect(literal('  -- ', 'Plato')).toBe(0)
  })

  it('treats pattern characters as the punctuation they are', () => {
    for (const query of ['.*', '(a+)+$', '[a-z]', '\\', '^P', '%', '$&']) {
      expect(() => literal(query, 'Plato')).not.toThrow()
    }
    expect(literal('.*', 'Plato')).toBe(0)
  })
})

describe('typoScore', () => {
  it.each([
    ['nietszche', 'Friedrich Nietzsche'],
    ['kirkegaard', 'Søren Kierkegaard'],
    ['hipatia', 'Hypatia'],
    ['socretes', 'Socrates'],
    ['shankara', 'Ādi Śaṅkara'],
    ['aristotel', 'Aristotle'],
    ['arsitot', 'Aristotle'],
    ['budha', 'Gautama Buddha'],
    ['imanuel knat', 'Immanuel Kant'],
  ])('forgives %s for %s', (query, name) => {
    expect(typo(query, name)).toBeGreaterThan(0)
  })

  it.each([
    ['sin', 'Set'],
    ['mars', 'Baldr'],
    ['zeus', 'Mensch'],
    ['athens', 'Aristotle'],
    ['plato zzzz', 'Plato'],
  ])('does not stretch %s to %s', (query, name) => {
    expect(typo(query, name)).toBe(0)
  })

  it('never outranks a literal match', () => {
    expect(typo('hipatia', 'Hypatia')).toBeLessThan(literal('neo', 'Aneon'))
  })
})

describe('editDistance', () => {
  it('counts a swap of neighbours as one slip', () => {
    expect(editDistance('knat', 'kant')).toBe(1)
    expect(editDistance('kant', 'kant')).toBe(0)
    expect(editDistance('', 'kant')).toBe(4)
  })

  it('compares with the closest beginning when asked to', () => {
    expect(editDistance('arisz', 'aristotle')).toBeGreaterThan(1)
    expect(editDistance('arisz', 'aristotle', true)).toBe(1)
  })
})

it('reads no more of a query than any name is long', () => {
  expect(prepareQuery('a'.repeat(1_000_000)).text).toHaveLength(MAX_QUERY)
})
