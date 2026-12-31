import { formatYear } from '../lib/year'

export interface Hovered {
  name: string
  subjectTo: string
  /** On a split map: whose year this is, and who holds the same ground in the other. */
  year?: number
  beside?: { year: number; name: string }
}

interface Props {
  hovered: Hovered | null
  error: string | null
  layerError: string | null
}

/** What a map has to say in words: the territory under the pointer, and what went wrong. */
export default function PlateNotes({ hovered, error, layerError }: Props) {
  return (
    <>
      {hovered && (
        <div className="map__polity" role="status">
          {hovered.year !== undefined && (
            <span className="map__polity-year">{formatYear(hovered.year)}</span>
          )}
          <span className="map__polity-name">{hovered.name}</span>
          {hovered.subjectTo && hovered.subjectTo !== hovered.name && (
            <span className="map__polity-subject">subject to {hovered.subjectTo}</span>
          )}
          {hovered.beside && (
            <span className="map__polity-subject">
              {hovered.beside.name === hovered.name
                ? `the same in ${formatYear(hovered.beside.year)}`
                : `${hovered.beside.name} in ${formatYear(hovered.beside.year)}`}
            </span>
          )}
        </div>
      )}

      {error && <div className="map__error">Could not load borders: {error}</div>}
      {layerError && !error && (
        <div className="map__error">Could not load a layer: {layerError}</div>
      )}
    </>
  )
}
