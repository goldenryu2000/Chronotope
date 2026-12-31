import { lifeOf, livesOnRegion } from '@/src/read/lives'
import { tourIndexPages } from '@/src/read/site'

/**
 * One figure's journey, written once at build and fetched when someone follows
 * it. See `data/lives/` for where it is authored and `src/lives` for its use.
 *
 * Under the figure's own page, so it needs no reserved name: a slug cannot
 * contain a dot. Only the journeys a plate offers have one.
 */
export const dynamic = 'force-static'
export const dynamicParams = false

export async function generateStaticParams() {
  // Every region with an atlas, which is also every region with a tour index.
  const regions = await tourIndexPages()
  const lives = await Promise.all(regions.map(async ({ region }) =>
    (await livesOnRegion(region)).map(({ pack, entity }) => ({ region, pack, entity }))))
  return lives.flat()
}

export async function GET(
  _request: Request,
  { params }: RouteContext<'/[region]/[pack]/[entity]/life.json'>,
): Promise<Response> {
  const { pack, entity } = await params
  const life = lifeOf(pack, entity)
  return life ? Response.json(life) : new Response(null, { status: 404 })
}
