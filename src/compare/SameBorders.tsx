import { formatYear } from '../lib/year'
import '../panel/EmptyState.css'

interface Props {
  left: number
  right: number
  /** A year for the moving half that would differ, when the atlas has one. */
  offer: number | null
  onGoTo: (year: number) => void
}

/**
 * Shown when both halves fall in one snapshot of the borders.
 *
 * The same instinct as `EmptyState`: two identical halves and a broken split
 * look alike, so say which it is and offer somewhere to go.
 */
export default function SameBorders({ left, right, offer, onGoTo }: Props) {
  return (
    <div className="empty" role="status">
      <p className="empty__lead">
        {left === right ? (
          <>Both sides are at <strong>{formatYear(left)}</strong>.</>
        ) : (
          <>
            This atlas has one set of borders for <strong>{formatYear(left)}</strong> and{' '}
            <strong>{formatYear(right)}</strong>. Only the figures can differ.
          </>
        )}
      </p>
      {offer !== null && (
        <p className="empty__actions">
          <button type="button" className="empty__jump" onClick={() => onGoTo(offer)}>
            Go to {formatYear(offer)}, where they differ
          </button>
        </p>
      )}
    </div>
  )
}
