import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { atlasQuery, readAtlasLink, type AtlasLink } from '../atlas/atlasUrl'
import type { ActiveEntity } from '../data/entitySpan'
import type { Region } from '../data/schemas'
import { measureInsets } from '../layout/measure'
import { useAtlas } from '../state/store'
import { stageCamera, type LifeOffer } from './journey'
import { loadLife } from './loadLife'
import { stageYear, type Life } from './schema'
import { useLives, type Following } from './store'

/** No journeys. One array for good, so an effect that depends on it can rest. */
export const NO_LIVES: readonly LifeOffer[] = []

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The journey an address asks for, if it names one this plate offers and a stage it has. */
export function followingFrom(
  link: AtlasLink, pack: string, offers: readonly LifeOffer[],
): Following | null {
  const { entity, stage, year } = link
  if (!entity || !stage) return null
  const offer = offers.find((entry) => entry.pack === pack && entry.entity === entity)
  return offer && stage <= offer.stages ? { pack, entity, stage, year } : null
}

interface Props {
  region: Region | null
  /** The pack on the map, once it is on the map. */
  pack: string | null
  /** The pack asked for, which runs ahead of the one above while it loads. */
  active: string
  /** The years the timeline can stand in. */
  range: { start: number; end: number } | null
  offers: readonly LifeOffer[]
  entities: readonly ActiveEntity[]
  /** Whether the address is the atlas's to write. It is not during a tour. */
  writesUrl: boolean
}

export interface FollowingView {
  following: Following | null
  life: Life | null
  failed: boolean
  retry: () => void
  /** Starts, or moves to, a stage of a figure on this pack. */
  start: (entity: string) => void
  close: () => void
}

/**
 * What following someone does to the atlas around them.
 *
 * Kept out of `Atlas.tsx`, which only says where the card goes. Everything
 * here goes through the calls the rest of the app already uses: a stage is a
 * year set and a camera flown, so the borders, the pins and the timeline need
 * to know nothing about journeys.
 *
 * It does not depend on the figure being on the map. The philosophy pack hides
 * a thinker until they are twenty, and these stories start before that, so the
 * card stands on `following` and never on who is selected.
 */
export function useFollowing({
  region, pack, active, range, offers, entities, writesUrl,
}: Props): FollowingView {
  const following = useLives((state) => state.following)
  const life = useLives((state) => state.life)
  const { follow, arrived, leave } = useLives.getState()
  const selectedId = useAtlas((state) => state.selectedId)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const who = following ? `${following.pack}/${following.entity}` : null
  const waiting = who !== null && life === null
  const regionId = region?.id

  useEffect(() => {
    if (!waiting || !who || !regionId) return
    let cancelled = false
    const [inPack, entity] = who.split('/')
    loadLife(regionId, inPack, entity).then(
      (loaded) => {
        if (cancelled) return
        setFailed(null)
        arrived(loaded)
      },
      () => { if (!cancelled) setFailed(who) },
    )
    return () => { cancelled = true }
  }, [waiting, who, regionId, attempt, arrived])

  /*
   * Arriving at a stage. Before paint, so the card never shows a frame of
   * "you have wandered off" between the stage changing and the year catching up.
   */
  const landed = pack === active
  useLayoutEffect(() => {
    if (!following || !life || !region || !range || !landed) return
    const index = Math.min(following.stage, life.stages.length) - 1
    const atlas = useAtlas.getState()
    atlas.setYear(clamp(following.year ?? stageYear(life.stages[index]), range.start, range.end))
    // The card stands in the right column, which may not have rendered yet.
    atlas.flyToTarget(stageCamera(life, index, { region, ...measureInsets({ right: true }) }))
  }, [following, life, region, range, landed])

  /*
   * Opening anyone else, or another pack, ends it. Closing the selection does
   * not: a press on empty sea is how people look around a map. Nor does moving
   * the year or lighting a layer, which the card offers a way back from.
   */
  const elsewhere = following !== null
    && (following.pack !== active || (selectedId !== null && selectedId !== following.entity))
  useEffect(() => {
    if (elsewhere) leave()
  }, [elsewhere, leave])

  // The store outlives a client-side navigation, as the atlas's own does.
  useEffect(() => leave, [leave])

  /*
   * Each stage is an address and a step in the history, so Back goes to the
   * stage before and then to the panel the journey was started from.
   *
   * Read from the stores rather than from this render: the effect that spends
   * an address on load runs in the same pass, and what it just opened must not
   * be written over. Only the stage is pushed here. `Atlas` keeps the year in
   * step by replacing, and the two write the same thing.
   */
  useEffect(() => {
    if (!writesUrl || !pack || !landed) return
    const now = useLives.getState().following
    const here = readAtlasLink(window.location.search)
    if (now ? here.stage === now.stage && here.entity === now.entity : here.stage === undefined) return
    const atlas = useAtlas.getState()
    const query = atlasQuery({
      year: atlas.year, entity: now?.entity ?? atlas.selectedId ?? undefined, stage: now?.stage,
    })
    window.history.pushState(window.history.state, '', window.location.pathname + query)
  }, [following, pack, landed, writesUrl])

  useEffect(() => {
    if (!writesUrl) return
    const onPopState = () => {
      const link = readAtlasLink(window.location.search)
      const next = followingFrom(link, window.location.pathname.split('/')[2] ?? '', offers)
      const atlas = useAtlas.getState()
      if (next) {
        atlas.select(next.entity)
        follow(next)
      } else if (useLives.getState().following) {
        leave()
        atlas.select(link.entity ?? null)
        if (link.year !== undefined && range) atlas.setYear(clamp(link.year, range.start, range.end))
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [writesUrl, offers, range, follow, leave])

  const start = useCallback((entity: string) => {
    useAtlas.getState().select(entity)
    follow({ pack: active, entity, stage: 1 })
  }, [active, follow])

  /** Back to the figure's own panel, at the nearest year the map draws them. */
  const close = useCallback(() => {
    const subject = entities.find((entity) => entity.id === useLives.getState().following?.entity)
    leave()
    if (!subject) return
    const atlas = useAtlas.getState()
    atlas.setYear(clamp(atlas.year, subject.from, subject.to))
    atlas.select(subject.id)
  }, [entities, leave])

  const retry = useCallback(() => {
    setFailed(null)
    setAttempt((value) => value + 1)
  }, [])

  return { following, life, failed: failed !== null && failed === who && waiting, retry, start, close }
}
