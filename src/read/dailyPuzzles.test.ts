import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { HELD_BACK, JOINED, poolOf, WIDEST_SPAN } from '../daily/buildPuzzles'
import type { Puzzle } from '../daily/puzzle'
import { scheduleThrough } from '../daily/schedule'
import { GUESSES } from '../daily/score'
import { db } from '../db/client'
import { entities, packs, regions } from '../db/schema'
import { seedRegionsAndPacks } from '../db/testSeed'
import { publishPack, publishRegion } from '../publish/publishPack'
import { memoryStorage } from '../publish/storage'
import { buildScale } from '../timeline/scale'
import { dailyPuzzles, type Daily } from './dailyPuzzles'

let daily: Daily

beforeAll(async () => {
  await seedRegionsAndPacks()
  const storage = memoryStorage()
  const [world] = await db.select().from(regions).where(eq(regions.slug, 'world'))
  await publishRegion(world.id, storage)
  for (const pack of await db.select().from(packs)) await publishPack(pack.id, storage)
  daily = (await dailyPuzzles())!
})

/** Accents and case off, by a shorter road than `redact` takes, so the two can disagree. */
const plain = (text: string) => text.normalize('NFD').replace(/[^\p{L}\p{N}\s-]/gu, '').toLowerCase()

/** Everything a reader is shown before the answer. */
const shown = (puzzle: Puzzle) => [
  puzzle.pack.title, puzzle.span, puzzle.creditWhilePlaying ?? '',
  ...puzzle.clues.flatMap((clue) => [clue.label, clue.text]),
].join('\n')

describe('the pool', () => {
  it('is most of a year long and draws on every pack', () => {
    expect(daily.puzzles.length).toBeGreaterThan(180)
    expect(new Set(daily.puzzles.map((puzzle) => puzzle.pack.slug)).size).toBe(4)
    expect(new Set(daily.puzzles.map((puzzle) => puzzle.key)).size).toBe(daily.puzzles.length)
  })

  it('leaves out who it says it leaves out, and names nobody who is not there', async () => {
    const all = await db.select({ pack: packs.slug, slug: entities.slug }).from(entities)
      .innerJoin(packs, eq(entities.packId, packs.id))
    const known = new Set(all.map(({ pack, slug }) => `${pack}/${slug}`))
    const asked = new Set(daily.puzzles.map((puzzle) => `${puzzle.pack.slug}/${puzzle.answer.slug}`))
    for (const { pack, slug } of HELD_BACK) {
      expect(known, `${pack}/${slug} is held back but does not exist`).toContain(`${pack}/${slug}`)
      expect(asked).not.toContain(`${pack}/${slug}`)
    }
  })

  it('names nobody as a newcomer who is not there', async () => {
    const all = await db.select({ pack: packs.slug, slug: entities.slug }).from(entities)
      .innerJoin(packs, eq(entities.packId, packs.id))
    const known = all.map(({ pack, slug }) => `${pack}/${slug}`)
    for (const { pack, slugs } of JOINED) {
      expect(known).toEqual(expect.arrayContaining(slugs.map((slug) => `${pack}/${slug}`)))
    }
  })

  it('names nothing from a later pack beside a figure that was there before it', () => {
    const since = new Map(poolOf(daily.puzzles).map(({ key, from = 0 }) => [key, from]))
    const arrival = (slug: string) => Math.min(...daily.puzzles
      .filter((puzzle) => puzzle.pack.slug === slug).map((puzzle) => since.get(puzzle.key)!))
    expect(Math.max(...daily.packs.map((pack) => arrival(pack.slug)))).toBeGreaterThan(0)
    for (const { pack, answer } of daily.puzzles) {
      for (const other of answer.company) {
        expect(arrival(other.pack), `${other.name} beside ${answer.name}`).toBeLessThanOrEqual(arrival(pack.slug))
      }
    }
  })

  it('names no newcomer beside a figure whose answer was already given', () => {
    const batches = JOINED.filter(({ from }) => from > '2027-01-08')
    const from = (pack: string, slug: string) =>
      batches.find((batch) => batch.pack === pack && batch.slugs.includes(slug))?.from ?? ''
    expect(batches.length).toBeGreaterThan(0)
    for (const { pack, answer } of daily.puzzles) {
      for (const other of answer.company) {
        expect(from(other.pack, other.slug) <= from(pack.slug, answer.slug), `${other.name} beside ${answer.name}`).toBe(true)
      }
    }
  })

  it('never asks when of a span too wide to miss', () => {
    for (const { pack, answer } of daily.puzzles) {
      const scale = buildScale(daily.packs.find((one) => one.slug === pack.slug)!.eras)
      expect(scale.toPosition(answer.end) - scale.toPosition(answer.start)).toBeLessThanOrEqual(WIDEST_SPAN)
    }
  })

  it('has a year in it for every reveal, when they were on the map', () => {
    for (const { answer } of daily.puzzles) {
      expect(answer.moment).not.toBe(0)
      expect(answer.moment).toBeGreaterThanOrEqual(answer.start)
      expect(answer.moment).toBeLessThanOrEqual(answer.end)
      expect(answer.company.map((other) => other.name)).not.toContain(answer.name)
    }
  })

  it('makes a calendar where neighbours differ in pack until one runs out', () => {
    const pool = poolOf(daily.puzzles)
    const days = scheduleThrough(pool, pool.length - 1)
    expect(new Set(days.map((day) => day.key)).size).toBe(pool.length)
    const alike = days.filter((day, i) => i > 0 && day.pack === days[i - 1].pack).length
    expect(alike).toBeLessThan(12)
  })
})

describe('the clues', () => {
  it('never contain any part of the name, for anyone', () => {
    const ordinary = new Set(['the', 'and', 'goddess', 'sun', 'ibn', 'swami', 'younger'])
    for (const puzzle of daily.puzzles) {
      const words = plain(shown(puzzle)).split(/[^\p{L}\p{N}]+/u)
      const parts = plain(puzzle.answer.name).split(/[^\p{L}\p{N}]+/u)
        .filter((part) => part.length > 3 && !ordinary.has(part))
      for (const part of parts) {
        // The name whole, or cut by its ending: Socrates in "Socratic".
        const stem = part.slice(0, part.length - 2)
        const leak = words.find((word) =>
          word === part || (stem.length >= 5 && word.startsWith(stem)) || (stem.length === 4 && word === stem))
        expect(leak, `${puzzle.answer.name} is given away by "${leak}"`).toBeUndefined()
      }
      // Short names, exactly as written: "Set" is a leak and "set" is a verb.
      const short = puzzle.answer.name.split(/[\s-]+/).filter((part) => part.length <= 3 && /^\p{Lu}/u.test(part) && part !== 'The' && part !== 'Al' && part !== 'Ibn' && part !== 'Sun')
      for (const part of short) {
        expect(shown(puzzle).split(/[^\p{L}\p{M}]+/u), puzzle.answer.name).not.toContain(part)
      }
    }
  })

  it('last as long as the guesses do, and end with the place and the century', () => {
    for (const { clues, answer } of daily.puzzles) {
      expect(clues.length, answer.name).toBeLessThanOrEqual(GUESSES)
      expect(clues.length, answer.name).toBeGreaterThanOrEqual(GUESSES - 1)
      expect(clues.at(-1)!.label).toBe('Place and time')
      expect(clues.at(-1)!.text).toMatch(/century (BCE|CE)\.$/)
      // A clue that is nothing but blanks is a guess spent for nothing.
      for (const clue of clues) expect(clue.text.replace(/\[…\]|[^\p{L}]/gu, '').length).toBeGreaterThan(3)
    }
  })

  it('use no em dashes', () => {
    for (const puzzle of daily.puzzles) expect(shown(puzzle)).not.toContain('\u2014')
  })
})
