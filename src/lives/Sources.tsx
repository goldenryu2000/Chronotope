import type { Stage } from './schema'

/** Where a stage's claims can be checked. The same line on the map's card and the figure's page. */
export default function Sources({ stage }: { stage: Stage }) {
  return (
    <p className="life-sources">
      {stage.sources.length === 1 ? 'Source: ' : 'Sources: '}
      {stage.sources.map((source, index) => (
        <span key={source.url}>
          {index > 0 && '; '}
          <a href={source.url} target="_blank" rel="noreferrer noopener">{source.title}</a>
        </span>
      ))}
    </p>
  )
}
