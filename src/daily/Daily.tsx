'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Era } from '../data/schemas'
import { SITE_URL } from '../lib/site'
import { formatYear } from '../lib/year'
import type { BorderYears } from '../map/borderFilter'
import { buildScale } from '../timeline/scale'
import DailyMap, { type Mark, type Point } from './DailyMap'
import Dial from './Dial'
import { PuzzleSchema, type Clue, type Puzzle } from './puzzle'
import Reveal from './Reveal'
import { dateOfDay, requestedDay, scheduleThrough, todayFrom, type PoolEntry } from './schedule'
import { GUESSES, playThrough, RIGHT, type Game, type Guess, type Judged } from './score'
import ShareResult from './ShareResult'
import { readDay, readStatuses, saveDay, type DayStatus } from './storage'
import { usePicture } from './usePicture'
import {
  coordinateWords, resultWords, shareText, whenExactly, whenWords, whereExactly, whereWords,
} from './words'
import YearSlider from './YearSlider'

export interface DailyProps {
  pool: readonly PoolEntry[]
  packs: readonly { slug: string; eras: readonly Era[] }[]
  /** The day this page was built. See `todayFrom`. */
  builtDay: number
  map: { tilesetUrl: string; center: [number, number]; maxZoom: number; borderYears?: BorderYears }
}

/** How many earlier days are offered. Any other opens by its address. */
const OTHER_DAYS = 7

/*
 * The clock, as something to subscribe to.
 *
 * Checked every half minute and whenever the reader comes back to the tab,
 * since a phone wakes up on a page it opened yesterday. The value is a whole
 * day, so nothing renders until it changes.
 */
const subscribeToClock = (onChange: () => void) => {
  const timer = setInterval(onChange, 30_000)
  document.addEventListener('visibilitychange', onChange)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onChange)
  }
}

export default function Daily(props: DailyProps) {
  const { builtDay } = props
  // Null on the server and through hydration: the build does not know the date.
  const today = useSyncExternalStore<number | null>(
    subscribeToClock, () => todayFrom(Date.now(), builtDay), () => null,
  )
  return today === null ? <Waiting /> : <Calendar {...props} today={today} />
}

export function Waiting() {
  return <p className="daily__waiting" role="status">Finding the day’s figure.</p>
}

/** Which day is on the table. */
function Calendar({ today, ...props }: DailyProps & { today: number }) {
  const asked = requestedDay(useSearchParams().get('day'), today)
  // Midnight does not take a puzzle out of the reader's hands. The new day is
  // offered, and this one stays until they ask for it.
  const [opened, setOpened] = useState(today)
  const day = asked ?? opened

  const schedule = useMemo(() => scheduleThrough(props.pool, today), [props.pool, today])
  const figure = schedule[day]

  return (
    <>
      {asked === null && opened < today && (
        <p className="daily__rollover" role="status">
          It is past midnight UTC and there is a new figure.{' '}
          <button type="button" className="daily__text-button" onClick={() => setOpened(today)}>
            Play today’s
          </button>
        </p>
      )}
      <Load key={`${day}:${figure.key}`} {...props} day={day} today={today} figure={figure.key} />
    </>
  )
}

type DayProps = Omit<DailyProps, 'pool' | 'builtDay'> & { day: number; today: number }

/** Fetches the day's file, and says so if it cannot. */
function Load({ figure, ...props }: DayProps & { figure: string }) {
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const gone = new AbortController()
    void (async () => {
      try {
        const response = await fetch(`/daily/figure/${figure}`, { signal: gone.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const parsed = PuzzleSchema.parse(await response.json())
        if (gone.signal.aborted) return
        setPuzzle(parsed)
        setFailed(false)
      } catch (cause) {
        if (gone.signal.aborted) return
        console.error(cause)
        setFailed(true)
      }
    })()
    return () => gone.abort()
  }, [figure, attempt])

  if (puzzle) return <Play {...props} puzzle={puzzle} />
  if (!failed) return <Waiting />
  return (
    <p className="daily__waiting" role="alert">
      The puzzle did not load.{' '}
      <button type="button" className="daily__text-button" onClick={() => setAttempt((n) => n + 1)}>
        Try again
      </button>
    </p>
  )
}

/** The clues given so far: one to begin with and one for every miss. */
function cluesGiven(puzzle: Puzzle, game: Game): Clue[] {
  return puzzle.clues.slice(0, game.rounds.length + 1)
}

function Play({ puzzle, packs, map, day, today }: DayProps & { puzzle: Puzzle }) {
  const { answer } = puzzle
  const pack = packs.find((one) => one.slug === puzzle.pack.slug) ?? packs[0]
  const scale = useMemo(() => buildScale(pack.eras), [pack])

  const [guesses, setGuesses] = useState<readonly Guess[]>(() => readDay(day, puzzle.key)?.guesses ?? [])
  const game = useMemo(() => playThrough(guesses, answer), [guesses, answer])
  const last = game.rounds.at(-1)

  const [pin, setPin] = useState<Point | null>(() =>
    (last ? { lng: last.guess.lng, lat: last.guess.lat } : null))
  // Null until the reader sets one, and the map stands at the present till then:
  // the borders they already know, and a walk back from them. Opening on a
  // guess of ours would be right by accident for half the gods there are.
  const [chosenYear, setYear] = useState<number | null>(() => last?.guess.year ?? null)
  const [territory, setTerritory] = useState<string | null>(null)
  const [statuses, setStatuses] = useState<Record<string, DayStatus>>(readStatuses)

  const picture = usePicture(puzzle.image)
  const year = game.over ? answer.moment : game.year ?? chosenYear ?? scale.end
  const place = game.place ?? pin
  const missing = whatIsMissing(place !== null, game.year !== null || chosenYear !== null)

  // The name appears where the picture is, which on a phone is a screen away
  // from the button that brought it. Only for a game that ends now: a reader
  // reopening a finished day has not asked to be moved.
  const heading = useRef<HTMLHeadingElement>(null)
  const justEnded = useRef(false)
  useEffect(() => {
    if (game.over && justEnded.current) heading.current?.focus()
  }, [game.over])

  const guess = () => {
    if (!place || missing !== null || game.over) return
    const next = [...guesses, { lng: place.lng, lat: place.lat, year }]
    const after = playThrough(next, answer)
    justEnded.current = after.over
    setGuesses(next)
    saveDay(day, puzzle.key, next, after.over ? (after.solved ? 'found' : 'missed') : undefined)
    setStatuses(readStatuses())
  }

  const marks = useMemo<Mark[]>(() => game.rounds.flatMap(({ guess: at, where }, index) => {
    // A settled place is carried from round to round; one mark says it once.
    const repeated = index > 0 && game.rounds[index - 1].where.near === RIGHT
    if (repeated) return []
    const pointing = !game.over && where.near !== RIGHT
    return [{ lng: at.lng, lat: at.lat, number: index + 1, degrees: pointing ? where.degrees : null }]
  }), [game])
  const truth = useMemo(
    () => (game.over ? { lng: answer.lng, lat: answer.lat } : null),
    [game.over, answer],
  )

  /** The years ruled out from each end, by direction alone. */
  const early = game.rounds.filter((round) => round.when.go === 'later').map((round) => round.guess.year)
  const late = game.rounds.filter((round) => round.when.go === 'earlier').map((round) => round.guess.year)

  const clues = cluesGiven(puzzle, game)
  // The latest is under the button while there is still a guess to make of it.
  const told = game.over ? game.rounds : game.rounds.slice(0, -1)
  const number = day + 1
  const date = dateOfDay(day)

  return (
    <div className="daily__game" data-over={game.over}>
      <section className="daily__figure" aria-labelledby="daily-figure-title">
        <p className="daily__number">
          No. {number}, <time dateTime={date}>{longDate(date)}</time>
        </p>

        <figure className="daily__picture">
          {picture && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={picture}
              alt={game.over
                ? `Depiction of ${answer.name}`
                : 'A depiction of the day’s figure. Their name comes with the answer.'}
              decoding="async"
            />
          )}
          {!game.over && (
            <figcaption>
              {puzzle.creditWhilePlaying ? `${puzzle.creditWhilePlaying}, ` : ''}
              {answer.credit.licence}. Source with the answer.
            </figcaption>
          )}
        </figure>

        {game.over ? (
          <Reveal puzzle={puzzle} game={game} headingRef={heading} />
        ) : (
          <div className="daily__question">
            <h2 className="daily__ask" id="daily-figure-title">Where and when do they belong?</h2>
            <p className="daily__kind">{puzzle.pack.title}. {puzzle.span}.</p>
            <ClueLine clue={clues[0]} />
            {game.rounds.length === 0 && (
              <p className="daily__rules">
                Place a pin and set a year. The borders redraw to the year you choose. There are
                five guesses, and a new clue after each.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="daily__board" aria-label={game.over ? 'The answer on the map' : 'Your guess'}>
        <DailyMap
          {...map}
          year={year}
          pin={game.over ? null : place}
          onPin={game.place || game.over ? undefined : setPin}
          marks={marks}
          truth={truth}
          onTerritory={setTerritory}
        />

        <div className="daily__dock">
          {game.over ? (
            <div className="daily__ending">
              <p className="daily__result">{resultWords(game, GUESSES)}</p>
              <p className="daily__standing">The map is drawn as it was in {formatYear(year)}.</p>
              <ShareResult
                text={shareText(game, number, GUESSES, `${SITE_URL}/daily?day=${date}`)}
              />
            </div>
          ) : (
            <>
              <YearSlider
                scale={scale}
                year={year}
                onYear={setYear}
                settled={game.year !== null}
                after={early.length > 0 ? Math.max(...early) : null}
                before={late.length > 0 ? Math.min(...late) : null}
              />
              <PinReadout place={place} territory={territory} year={year} />
              <button
                type="button"
                className="button button--primary daily__guess"
                onClick={guess}
                disabled={missing !== null}
              >
                {missing ?? `Guess ${formatYear(year)}, here`}
              </button>
              {/* Always there, so its first words are an update and get read out. */}
              <div className="daily__feedback" role="status">
                {last && (
                  <>
                    <Verdict round={last} />
                    <ClueLine clue={clues[clues.length - 1]} fresh />
                    <p className="daily__left">
                      {GUESSES - game.rounds.length === 1
                        ? 'One guess left.'
                        : `${GUESSES - game.rounds.length} guesses left.`}
                    </p>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {told.length > 0 && (
        <section className="daily__ledger" aria-labelledby="daily-ledger-title">
          <h2 className="daily__heading" id="daily-ledger-title">
            {game.over ? 'Your guesses' : 'Earlier guesses'}
          </h2>
          <ol className="daily__rounds">
            {told.map((round, index) => (
              <li key={index} className="daily__round">
                <span className="daily__round-year">
                  <span className="daily__round-number">{index + 1}</span> {formatYear(round.guess.year)}
                </span>
                {game.over
                  ? <p>{sentence(whereExactly(round.where), whenExactly(round.when))}</p>
                  : <Verdict round={round} />}
              </li>
            ))}
          </ol>
          {!game.over && (
            <>
              <h2 className="daily__heading">Clues so far</h2>
              {clues.slice(1, -1).map((clue) => <ClueLine key={clue.label} clue={clue} />)}
            </>
          )}
        </section>
      )}

      <OtherDays day={day} today={today} statuses={statuses} />
    </div>
  )
}

/** What the button asks for while there is nothing to guess with. */
function whatIsMissing(placed: boolean, dated: boolean): string | null {
  if (!placed) return dated ? 'Place a pin to guess' : 'Place a pin and set a year'
  return dated ? null : 'Set a year to guess'
}

function sentence(where: string, when: string): string {
  return `${where.charAt(0).toUpperCase()}${where.slice(1)}, ${when}.`
}

function ClueLine({ clue, fresh = false }: { clue: Clue; fresh?: boolean }) {
  // Split on the blank so it can be drawn as a rule and still be said aloud.
  const parts = clue.text.split('[…]')
  return (
    <p className="daily__clue" data-fresh={fresh}>
      <span className="daily__clue-label">{fresh ? `New clue: ${clue.label.toLowerCase()}` : clue.label}</span>{' '}
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && <span className="daily__blank"><span className="daily__spoken">name withheld</span></span>}
          {part}
        </span>
      ))}
    </p>
  )
}

function Verdict({ round }: { round: Judged }) {
  return (
    <p className="daily__verdict">
      <span data-right={round.where.near === RIGHT}>
        <Dial near={round.where.near} /> {whereWords(round.where)}
      </span>{' '}
      <span data-right={round.when.near === RIGHT}>
        <Dial near={round.when.near} /> {whenWords(round.when)}
      </span>
    </p>
  )
}

/** Whose land the pin is in, in the year on screen. The map draws no names, so this is where they are. */
function PinReadout({ place, territory, year }: { place: Point | null; territory: string | null; year: number }) {
  if (!place) return <p className="daily__pin-readout">Tap the map, or use its arrow keys, to place a pin.</p>
  return (
    <p className="daily__pin-readout" aria-live="polite">
      {territory ? `Under your pin in ${formatYear(year)}: ${territory}.` : `The map has no name for where your pin is in ${formatYear(year)}.`}
      <span className="daily__spoken"> {coordinateWords(place)}.</span>
    </p>
  )
}

const STATUS_WORDS: Record<DayStatus, string> = {
  found: 'Found', missed: 'Not found', started: 'Started',
}

/** A way back to recent days. No counts and no streaks: a missed day is only a day not yet played. */
function OtherDays({ day, today, statuses }: {
  day: number; today: number; statuses: Record<string, DayStatus>
}) {
  const days = Array.from({ length: OTHER_DAYS + 1 }, (_, back) => today - back)
    .filter((one) => one >= 0 && one !== day)
    .slice(0, OTHER_DAYS)
  if (days.length === 0) return null
  return (
    <nav className="daily__days" aria-labelledby="daily-days-title">
      <h2 className="daily__heading" id="daily-days-title">Other days</h2>
      <ul>
        {days.map((one) => {
          const date = dateOfDay(one)
          return (
            <li key={one}>
              <Link href={one === today ? '/daily' : `/daily?day=${date}`}>
                <span>{one === today ? 'Today' : longDate(date)}</span>
                <span className="daily__status">{statuses[date] ? STATUS_WORDS[statuses[date]] : 'Not played'}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** "5 January 2027". In UTC, like the calendar it names. */
function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
}
