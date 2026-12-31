import type { SearchIndex } from '../data/schemas'
import type { RegionLayer } from '../read/regionLayers'

/**
 * A small made-up index for the search suites. Two packs, because the figure
 * searched for is so often in the one that is not showing.
 */
export const testIndex: SearchIndex = {
  packs: [
    {
      slug: 'thinkers', title: 'Thinkers', activeOffset: 20, range: { start: -800, end: 2026 },
      traditions: [
        { slug: 'platonism', label: 'Platonism', area: 'Mediterranean' },
        { slug: 'falsafa', label: 'Falsafa', area: 'Islamic world' },
      ],
      figures: [
        { slug: 'hypatia', name: 'Hypatia', start: 360, end: 415, lng: 29.92, lat: 31.2, place: 'Alexandria, Eastern Roman Empire', traditions: [0] },
        { slug: 'ibn-sina', name: 'Ibn Sīnā', aka: 'Avicenna', start: 980, end: 1037, lng: 64.4, lat: 39.8, place: 'Afshana, near Bukhara', traditions: [1] },
        { slug: 'philo', name: 'Philo of Alexandria', start: -15, end: 45, fuzzy: true, lng: 29.92, lat: 31.2, place: 'Alexandria, Roman Egypt', traditions: [0] },
        { slug: 'plato', name: 'Plato', start: -428, end: -348, lng: 23.73, lat: 37.98, place: 'Athens', traditions: [0] },
      ],
    },
    {
      slug: 'gods', title: 'Gods', activeOffset: 0, range: { start: -3000, end: 2026 },
      traditions: [{ slug: 'greek', label: 'Greek', area: 'Mediterranean' }],
      figures: [
        { slug: 'athena', name: 'Athena', start: -1400, end: 400, lng: 23.73, lat: 37.98, place: 'Athens', traditions: [0] },
        { slug: 'pluto', name: 'Pluto', start: -500, end: 400, lng: 23.5, lat: 38, place: 'Eleusis', traditions: [0] },
        { slug: 'taniwha', name: 'Taniwha', start: 1300, end: 2026, lng: 175.8, lat: -38.7, place: 'Aotearoa', traditions: [] },
      ],
    },
  ],
  tours: [{ slug: 'quiet', title: 'When the Gods Grew Quiet', subtitle: 'From oracle to argument', stops: 13 }],
  layers: [{ slug: 'silk-road', extent: [28.9, 33.3, 108.9, 42.9] }],
}

export const testLayers: RegionLayer[] = [{
  slug: 'silk-road', name: 'Silk Road', kind: 'trade', paletteSlot: 1,
  valid: { start: -130, end: 1450 }, note: 'Caravans.', artifactUrl: '/artifacts/layers/silk-road/a.json',
}]
