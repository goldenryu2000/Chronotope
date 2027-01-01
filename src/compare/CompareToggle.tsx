interface Props {
  comparing: boolean
  onEnter: () => void
  onLeave: () => void
}

/**
 * The way into a split map and out of it.
 *
 * On the timeline rather than among the map's own controls, because it is a
 * question about years: the reader is looking at the one they have, and this
 * asks for another beside it.
 */
export default function CompareToggle({ comparing, onEnter, onLeave }: Props) {
  return (
    <button
      type="button"
      className="compare-toggle"
      data-comparing={comparing}
      onClick={comparing ? onLeave : onEnter}
      aria-label={comparing ? 'Stop comparing' : 'Compare two years'}
      title={comparing ? 'Back to one year' : 'Put another year beside this one'}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path
          d={comparing ? 'M4 4l8 8M12 4l-8 8' : 'M2.5 3.5h11v9h-11zM8 1.5v13'}
          fill="none" stroke="currentColor" strokeWidth="1.4"
          strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
      <span className="compare-toggle__label">
        {/* The first word alone where there is room for one. */}
        {comparing ? <>Stop<span className="compare-toggle__rest"> comparing</span></> : 'Compare'}
      </span>
    </button>
  )
}
