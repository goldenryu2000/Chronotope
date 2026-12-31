import Link from 'next/link'
import { atlasHref } from '../atlas/atlasUrl'
import { formatDates } from '../lives/journey'
import type { RegionLife } from '../read/lives'
import './Lives.css'

/** Whose journeys can be followed, as one quiet list of ways onto the map. */
export default function Lives({ region, lives }: { region: string; lives: readonly RegionLife[] }) {
  if (lives.length === 0) return null
  return (
    <section className="section" id="lives" aria-labelledby="lives-title">
      <div className="section__head">
        <h2 className="section__title" id="lives-title">Follow a life</h2>
        <p className="section__note">
          One person&rsquo;s journey, place by place, with the borders of each year under it.
          Every stage says how sure we are and where to check.
        </p>
      </div>
      <ul className="lives">
        {lives.map((life) => (
          <li key={`${life.pack}/${life.entity}`}>
            <Link
              className="lives__link"
              href={atlasHref(region, life.pack, { entity: life.entity, stage: 1 })}
            >
              <span className="lives__name">{life.name}</span>
              <span className="lives__route">
                {formatDates({ year: life.span.start, endYear: life.span.end, dating: 'exact' })}, {life.stages} stages
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
