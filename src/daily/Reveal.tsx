import Link from 'next/link'
import type { Ref } from 'react'
import { atlasHref } from '../atlas/atlasUrl'
import { formatYear } from '../lib/year'
import ImageCredit from '../panel/ImageCredit'
import type { Puzzle } from './puzzle'
import type { Game } from './score'
import { GUESSES } from './score'
import { resultWords } from './words'

/** Who or what it was. The part of the puzzle that is not a puzzle. */
export default function Reveal({ puzzle, game, headingRef }: {
  puzzle: Puzzle
  game: Game
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { answer, region, pack } = puzzle
  const year = answer.moment

  return (
    <div className="daily__reveal">
      <ImageCredit block="entity" image={answer.credit} />
      <h2 className="daily__name" id="daily-figure-title" ref={headingRef} tabIndex={-1}>
        <span className="daily__spoken">{resultWords(game, GUESSES)}. The figure was </span>
        {answer.name}
      </h2>
      <p className="daily__dates">
        {answer.fuzzy && 'c. '}
        {formatYear(answer.start)} – {formatYear(answer.end)}, {answer.spanLabel}
      </p>
      <p className="daily__place">{answer.place}</p>
      <p className="daily__blurb">{answer.blurb}</p>

      <p className="daily__open">
        <Link
          className="button button--primary"
          href={atlasHref(region, pack.slug, { year, entity: answer.slug })}
        >
          Open the atlas in {formatYear(year)}
        </Link>
      </p>

      <h3 className="daily__heading">The world in {formatYear(year)}</h3>
      <dl className="daily__world">
        {answer.territory && (
          <div>
            <dt>Whose land it was</dt>
            <dd>{answer.territory}</dd>
          </div>
        )}
        {answer.company.length > 0 && (
          <div>
            <dt>Also there that year</dt>
            <dd>
              <ul>
                {answer.company.map((other) => (
                  <li key={`${other.pack}/${other.slug}`}>
                    <Link href={atlasHref(region, other.pack, { year, entity: other.slug })}>
                      {other.name}
                    </Link>
                    , {other.place}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
