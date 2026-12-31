/**
 * Poles trimmed. Antarctica and the top of Greenland are a third of an
 * equirectangular plate's height and say nothing about who ruled what.
 */
export const PLATE = { west: -180, south: -58, east: 180, north: 78 } as const

/** The plate's viewBox, matching `PLATE` with y negated as `ST_AsSVG` emits it. */
export const PLATE_VIEWBOX =
  `${PLATE.west} ${-PLATE.north} ${PLATE.east - PLATE.west} ${PLATE.north - PLATE.south}`
