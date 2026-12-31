import './Lives.css'

/** The way into a journey, from the panel of the person whose it is. */
export default function LifeOfferButton({ stages, onFollow }: { stages: number; onFollow: () => void }) {
  return (
    <button type="button" className="life-offer" onClick={onFollow}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M5 19c2-6 5-2 7-7s5-3 7-8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="5" cy="19" r="2" fill="currentColor" />
        <circle cx="19" cy="4" r="2" fill="currentColor" />
      </svg>
      <span>
        <span className="life-offer__title">Follow this life</span>
        <span className="life-offer__detail">{stages} stages across the map</span>
      </span>
    </button>
  )
}
