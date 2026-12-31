import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import Daily, { Waiting } from '@/src/daily/Daily'
import { assetUrl } from '@/src/lib/assetUrl'
import { openGraph } from '@/src/lib/site'
import { dailyPuzzles } from '@/src/read/dailyPuzzles'
import ThemeToggle from '@/src/theme/ThemeToggle'
import './daily.css'

/** A file like every other page. Which day it is, is the browser's to work out. */
export const dynamic = 'force-static'

const DESCRIPTION =
  'One figure, one map. Place a pin and set a year to say where and when they belong. A new one every day.'

export const metadata: Metadata = {
  title: 'Daily puzzle',
  description: DESCRIPTION,
  alternates: { canonical: '/daily' },
  openGraph: openGraph({ title: 'Daily puzzle', description: DESCRIPTION, url: '/daily' }),
}

export default async function Page() {
  const daily = await dailyPuzzles()
  const tileset = daily?.region.tilesetKey

  return (
    <main className="daily">
      <header className="daily__masthead">
        <Link className="daily__home" href="/">Chronotope</Link>
        <ThemeToggle />
      </header>
      <h1 className="daily__title">Daily puzzle</h1>
      <noscript>
        <p className="daily__waiting">The puzzle is played on a map, which needs JavaScript.</p>
      </noscript>

      {daily && tileset && daily.puzzles.length > 0 ? (
        <Suspense fallback={<Waiting />}>
          <Daily
            pool={daily.puzzles.map(({ key, pack, answer }) => (
              { key, pack: pack.slug, lng: answer.lng, lat: answer.lat }
            ))}
            packs={daily.packs}
            builtDay={daily.builtDay}
            map={{
              tilesetUrl: assetUrl(process.env.NEXT_PUBLIC_TILES_BASE_URL, tileset),
              center: daily.region.defaultCamera.center,
              maxZoom: daily.region.maxZoom,
              borderYears: daily.region.borderYears,
            }}
          />
        </Suspense>
      ) : (
        <p className="daily__waiting">No atlas has been published yet, so there is nobody to ask about.</p>
      )}
    </main>
  )
}
