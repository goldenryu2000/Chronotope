import { tourIndexPages } from '@/src/read/publishedPages'
import { searchIndex } from '@/src/read/searchIndex'

/**
 * What search looks through on one region, written once at build.
 *
 * Static for the reason every page is (see `src/read/publishedPages.ts`):
 * nobody's keystrokes, and nobody's guessed address, may reach Postgres.
 *
 * It sits beside `[pack]`, where a static segment wins over a dynamic one. The
 * dot is what keeps that from ever hiding a pack: a slug cannot contain one,
 * so unlike `tours` this name needs no place in `RESERVED_SLUGS`.
 */
export const dynamic = 'force-static'
export const dynamicParams = false

export async function generateStaticParams() {
  // Every region with an atlas, which is also every region with a tour index.
  return tourIndexPages()
}

export async function GET(
  _request: Request,
  { params }: RouteContext<'/[region]/search.json'>,
): Promise<Response> {
  const { region } = await params
  return Response.json(await searchIndex(region))
}
