import Link from 'next/link'
import { atlasHref } from '../atlas/atlasUrl'
import { CERTAINTY_LABEL, CERTAINTY_MEANING, formatDates } from './journey'
import { CERTAINTIES, type Life } from './schema'
import Sources from './Sources'
import './LifeStages.css'

/**
 * A journey as a page: every stage, in order, with its sources.
 *
 * The same words the map's card shows, so none of it needs a map, a script or
 * a press to be read. `offered` is false on a plate too small for the journey,
 * where the reading still holds and the way onto the map would not.
 */
export default function LifeStages({ life, region, offered }: { life: Life; region: string; offered: boolean }) {
  const kinds = CERTAINTIES.filter((kind) => life.stages.some((stage) => stage.certainty === kind))

  return (
    <section className="life-stages" aria-labelledby="life-stages-title">
      <h2 className="life-stages__title" id="life-stages-title">A life in {life.stages.length} stages</h2>
      <p className="life-stages__note">{life.note}</p>
      {offered && (
        <p>
          <Link
            className="life-stages__follow"
            href={atlasHref(region, life.pack, { entity: life.entity, stage: 1 })}
          >
            Follow it on the map
          </Link>
        </p>
      )}
      <ol className="life-stages__list">
        {life.stages.map((stage, index) => (
          // By position: a life may return to the same place, and the list never reorders.
          <li key={index}>
            {stage.gap && <p className="life-stages__gap">{stage.gap}</p>}
            <h3 className="life-stages__place">{stage.place}</h3>
            <p className="life-stages__when">
              {formatDates(stage)}
              {stage.today && ` · ${stage.today}`}
              {` · ${CERTAINTY_LABEL[stage.certainty]}`}
            </p>
            <p className="life-stages__text">{stage.text}</p>
            {stage.dateNote && <p className="life-stages__note">{stage.dateNote}</p>}
            <Sources stage={stage} />
          </li>
        ))}
      </ol>
      <p className="life-stages__note">
        {kinds.map((kind) => `${CERTAINTY_LABEL[kind]}: ${CERTAINTY_MEANING[kind]}`).join(' ')}
      </p>
    </section>
  )
}
