import { dailyPuzzles } from '@/src/read/dailyPuzzles'

/**
 * One figure's puzzle, as a file.
 *
 * Apart from the page so that a visit downloads one day and not two hundred.
 * Written at build like everything else, so an unlisted key is a 404 that
 * reads nothing.
 */
export const dynamic = 'force-static'
export const dynamicParams = false

export async function generateStaticParams() {
  return (await dailyPuzzles())?.puzzles.map(({ key }) => ({ key })) ?? []
}

export async function GET(_request: Request, { params }: RouteContext<'/daily/figure/[key]'>) {
  const { key } = await params
  const puzzle = (await dailyPuzzles())?.puzzles.find((one) => one.key === key)
  return puzzle ? Response.json(puzzle) : new Response(null, { status: 404 })
}
