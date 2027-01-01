# Chronotope

Chronotope is an atlas that renders history as a place and a year at once: a
map of the world redrawn to match whatever year a timeline is scrubbed to,
with pins for the people, gods, creatures or inventions that were "there" at
that moment.
The same map engine currently drives four content packs — **philosophy**,
**mythology**, **creatures** and **inventions** — all laid over the `world` region.

Content used to live in the repo as JSON; now it lives in Postgres, and the
browser never talks to Postgres directly. A publish step renders each pack
and region into a small hashed JSON artifact, and the atlas fetches that.
Borders take the same road: 48 historical snapshots become interval rows in
PostGIS, tippecanoe cuts them into one PMTiles archive per region, and
scrubbing the timeline re-filters an archive already in the browser rather
than fetching a file per year.

## The stack

- **Next.js 16 (App Router, Turbopack) + React 19** — the landing page and
  entity pages render on the server (see "Why server rendering" below); the
  atlas map is a client island.
- **Postgres 16 + PostGIS 3.4**, via Docker locally. Schema and migrations
  are managed with **Drizzle ORM** / `drizzle-kit`.
- **MapLibre GL** for the map, styled entirely from CSS custom properties
  (see Rule 1).
- **Zod** for the content contract that legacy import, the database rows,
  and the published artifacts all agree to.
- **Vitest** for unit tests, **Playwright** for browser end-to-end tests.

## Running it locally, from a cold start

You need Docker and Node (`.nvmrc` says 22; this has also been run and
verified under Node 24). Copy `.env.example` to `.env.local` first if you
don't already have one — the defaults point at the docker-compose database.

You also need **tippecanoe** to build PMTiles archives from boundary
geometry, but only for that — the atlas itself runs fine without it once an
archive exists. On Arch it is AUR-only, `aur/tippecanoe`, a source build:
`paru -S tippecanoe`. Elsewhere, see
https://github.com/felt/tippecanoe. `scripts/check-tiletools.sh` checks for
it and explains what's missing if it isn't there.

```bash
docker compose down -v && docker compose up -d --wait
npx drizzle-kit migrate
npx tsx scripts/import-legacy.ts --all
npx tsx scripts/import-regions.ts
npx tsx scripts/import-boundaries.ts
npx tsx scripts/build-tiles.ts
npx tsx scripts/import-layers.ts
npx tsx scripts/seed-tours.ts
npx tsx scripts/publish-all.ts
npx tsx scripts/snapshot.ts
npm run build && npm start
```

That's the whole path from nothing to a running app on
`http://localhost:3000`. Every step is unattended, there is no file to
hand-edit and no manual click anywhere in this sequence.

There is a `Makefile` wrapping these: `make cold` runs exactly the sequence
above, `make dev` brings the database up and starts the dev server, and
`make stop` stops both, including a server left holding the port from an
earlier run. `make` on its own lists the rest. It is a convenience over the
commands here, not a replacement for them.

The root of the site is a landing page listing whatever has been published.
The atlases themselves live at `/<region>/<pack>` — with the committed content
imported, that is `/world/philosophy`, `/world/mythology`, `/world/creatures`,
`/world/inventions` and the same four packs read through each regional plate, at `/india/philosophy`,
`/europe/philosophy`, `/east-asia/philosophy` and so on. An individual figure
is a further segment down,
`/world/philosophy/laozi`.

A few things about that sequence that are easy to misread:

- `docker compose up -d --wait` (not the bare `-d`) matters: the compose
  file has a healthcheck, and `--wait` blocks until Postgres is actually
  ready to accept connections, rather than racing the migration against a
  container that's merely been *started*.
- `docker/initdb/01-provision-databases.sql` runs once, the first time the
  data directory is empty, and installs the PostGIS extension plus a second
  `chronotope_test` database used only by the test suite. `docker compose
  down -v` wipes the volume, so a cold start always replays it.
- `drizzle-kit migrate` will print
  `NOTICE: extension "postgis" already exists, skipping`. That's expected,
  not a failure — the initdb script above already installed it, and the
  migration also carries a (now redundant) `CREATE EXTENSION IF NOT EXISTS
  postgis` so that `drizzle-kit generate` can be re-run from scratch without
  silently losing extension provisioning.
- `scripts/import-legacy.ts --all` reads the previous static build's content
  directory (a machine-local path, set with `LEGACY_CONTENT_DIR`) and imports
  all four packs, one transaction per pack. It lays them over no region: where
  a pack is read is the next step's business.
- `scripts/import-regions.ts` reads `data/regions/` into the `regions` table:
  one file per plate, carrying its edges, its zooms, its periodization, which
  plate it sits inside, and which packs are laid over it. It runs *after* the
  packs because it writes the `era_sets` row that places one, and only for a
  pack that is already there. See "Regional atlases" below.
- `scripts/import-boundaries.ts` folds the 48 historical border snapshots in
  `data/borders/` into the `boundaries` table as validity intervals —
  10,614 rows — deduplicating geometry that does not change between
  consecutive snapshots, and applying the Jammu and Kashmir correction
  described below as it goes.
- `scripts/build-tiles.ts` cuts one archive per region: it clips those rows to
  each region's bbox and hands them to tippecanoe, producing
  `public/tiles/<region>.pmtiles` (also
  gitignored: they are generated from the database). It records each archive's
  path on its region row, which is how the next step finds it. A slug narrows
  it to one plate; no argument cuts them all, which is what the cold start
  wants — `world` is a row like any other and defaulting to its slug meant a
  second plate silently never got an archive.
- `scripts/import-layers.ts` reads the nine historical layers in `data/layers/`
  into the `layers` and `layer_features` tables. It runs *before*
  `seed-tours.ts` because a tour stop names the layers it lights through a
  foreign key: seeding a stop that lights a route the database has never heard
  of is refused outright, naming the layer. It runs before `publish-all` for a
  second reason, that a lit stop is validated against the *published* layer to
  check the route actually draws in the year the stop sits in.
- `scripts/seed-tours.ts` reads the eleven guided tours in `data/tours/` into the
  database. It runs *before* `publish-all` because that script publishes packs
  and then tours, and a tour is validated against published packs: seeding
  afterwards would leave eleven tours in the database with no artifact behind them
  and `/world/tours` empty with nothing to say why.
- `scripts/publish-all.ts` renders every region and every pack
  into content-hashed JSON files under `public/artifacts/` (gitignored —
  see "Read path" below) and points each one's "current version" at what it
  just wrote. **It must run after `build-tiles`**, and refuses to run before
  it: the region artifact carries the archive's path, and the atlas draws no
  map without one. Getting that order wrong used to produce six successful
  commands and a blank page.
- `npm run build` also regenerates `public/maplibre/`, copying MapLibre's
  worker script out of `node_modules` so Turbopack doesn't need to resolve
  it at runtime (see the comment in `src/map/MapCanvas.tsx` if curious why
  that matters — a `new Worker("")` failure here is silent, not an error).

## Importing and publishing content

- `npx tsx scripts/import-legacy.ts --all` imports all four packs.
  Pass no `--all` for usage help.
- `npx tsx scripts/import-regions.ts` re-reads `data/regions/` into the
  `regions` table. Safe to re-run; it replaces each plate it finds a file for,
  which cascades to that plate's era sets, its placements and any tour authored
  on it — so `seed-tours.ts` runs after it, never before. A slug or several
  narrows it to those plates and their ancestors.
- `npx tsx scripts/import-boundaries.ts` re-reads `data/borders/` into the
  `boundaries` table. Safe to re-run; it replaces what is there.
- `npx tsx scripts/build-tiles.ts` rebuilds every region's archive; a slug
  rebuilds one. Run it after any change to boundary geometry or to a region's
  bbox or zooms, and run `publish-all` after it. It reports what it wrote:

  ```
  Built public/tiles/world.pmtiles: 10614 features into 2557 tiles,
  9.57 MB, largest tile 341 KB, 6 features missing at max zoom
  (widest 6.10e-4°), in 5.6s.
  ```

  One 9.57 MB archive covers every year from 3000 BCE to 2010 CE, in place
  of the 6.6 MB of per-year TopoJSON snapshots the previous build fetched
  one file at a time. It is larger on disk and much smaller in use: a
  reader scrubbing the timeline downloads the handful of tiles their
  viewport needs, once, and every subsequent year change is a style filter
  rather than another request.
- `npx tsx scripts/import-layers.ts` re-reads `data/layers/` into the `layers`
  and `layer_features` tables. Safe to re-run; it replaces each layer it finds
  a file for. Run it before `seed-tours.ts`, which needs the layer rows to
  exist before a stop can name one.
- `npx tsx scripts/seed-tours.ts` re-reads `data/tours/` into the `tours` and
  `tour_stops` tables. Safe to re-run; it replaces each tour it finds a file
  for.
- `npx tsx scripts/publish-all.ts` re-publishes every region, every pack and
  every tour currently in the database. Run it again any time the database content
  changes — a fresh publish is a new content-hashed file; nothing is
  overwritten in place, and the "current version" pointer moves atomically.
- There is no content in the repository. If `public/artifacts/` is empty,
  the atlas 404s rather than showing a blank map — that's deliberate: a
  stale "current version" pointer with nothing behind it is a bug worth
  surfacing, not hiding.

## Guided tours

A tour is an ordered walk through views of one region's map: each stop names a
pack, a year, someone to select and where to put the camera, and carries the
prose read over it. The eleven that ship live in `data/tours/`, are seeded into
Postgres by `scripts/seed-tours.ts`, and are published as content-hashed
artifacts exactly the way packs are. `/world/tours` lists them; a single stop
is `/world/tours/gods-grew-quiet/5`, which is a real address that reloads and
shares.

Two things about them are worth knowing before touching either:

- **A tour can cross packs.** The flagship starts in mythology and ends in
  philosophy, and the switch happens in place: one artifact is fetched and the
  map, its loaded tiles and the camera all stay put. `tours` is a reserved slug
  because of the route shape, held by a check constraint on `packs.slug` rather
  than by a convention.
- **An unpublishable tour is refused, not shipped.** `publishTour` validates
  every stop against the *published* packs and will not write an artifact if one
  fails: an entity in no pack, a year outside the lifetime the map draws, or a
  camera framing somewhere the pin is not. The build this was ported from shipped
  four broken stops out of twenty-eight, and every one of them passed lint,
  typecheck and build, because a stop that selects nobody is data and a type
  checker cannot see data.

A stop can also light layers, below. Twelve stops across five tours do: the Silk
Road under the translators who carried Aristotle east, the Atlantic passage
under the orishas who crossed it. A stop's layers replace whatever the reader
had lit, the same way its year replaces one they scrubbed to, so a stop naming
none puts every layer out.

### A reader's own tour

The pencil in an atlas's corner opens a builder (`src/tours/build/`): add the view on screen as a
stop, write a few lines, reorder, and share one link. There is no account and no server part.

- **The link is the tour.** It is deflated into the fragment of `/<region>/tours/shared#...`, which
  browsers never send, so the words reach no server or log. `shared` is a reserved tour slug.
  A tour as long as ours makes a link of about 2,700 characters; the longest possible in English
  is about 5,200. Past 2,000 the builder says which chats would cut it.
- **Reading one is a boundary with strangers.** `tourLink.ts` bounds it before and while
  unpacking, checks every value, and strips marks that reorder text. Whatever is wrong has a plain
  sentence to say so. Words are drawn as text and never turned into links.
- **Stops keep the rules ours do.** `stops.ts` runs `validateView` against the search index, when a
  stop is added and again when a link is opened. A stop the atlas can no longer show is left out,
  and the card says so.
- **It always says who wrote it.** The same player reads both kinds (`TourCard.tsx`), and a
  reader's carries "Written by a reader, not by Chronotope" on every stop.
- **The draft is in localStorage**, one for each region. Opening somebody's tour never touches it,
  and copying one asks first.

## Layers

A layer is a historical route or spread drawn over the map: the Silk Road, the
spread of alphabets, the Atlantic passage. Nine ship, in `data/layers/`, and
they are rows in `layers` and `layer_features` published as content-hashed
artifacts the way packs and tours are. The menu on any atlas page lists the
ones that reach that region, and a layer's geometry is fetched the first time
a reader lights it, not before.

- **A layer picks a palette slot, not a colour.** Each theme defines nine
  `--map-layer-n` colours and a layer names a slot from 1 to 9. A layer a
  reader writes one day cannot ship CSS, and a hex value in the data would be
  a colour literal in map code by another route (Rule 1). A theme switch
  restyles every lit line in place, without reloading the map.
- **A layer draws only inside its years.** Lit at 1900, the Silk Road draws
  nothing, and the checkbox stays checked: the menu says "not yet" or "long
  gone" rather than quietly unticking, and the timeline marks each lit layer's
  years in its own lane so there is somewhere to scrub to.
- **Nothing says which region a layer belongs to.** `layers` has no region
  column and there is no placement table. Which layers a region offers is
  computed per request, by testing the layer's geometry against the region's
  bbox, for the reason `boundaries` works the same way: the Silk Road is not
  owned by a region.
- **A tour cannot narrate a layer the reader will not see.** `publishTour`
  refuses a stop whose layer is unpublished, does not reach the tour's region,
  or does not draw in the stop's year, and refuses a stop with no one selected
  whose camera is not over the layers it lights. A stop with neither a person
  nor a layer is refused outright, as a view of nothing.
- **A layer a tour still names cannot be deleted.** `tour_stop_layers` holds
  the key `on delete restrict`, so the database refuses rather than quietly
  turning a published tour into one describing a route that is gone.
  Re-importing is not deleting: `import-layers` updates a layer in place and
  its id survives, so tours keep pointing at it. It refuses to overwrite a
  layer that belongs to a reader, and refuses a leg that crosses the
  antimeridian, which the atlas would draw the long way round the world.

## Search

`/` or Ctrl/Cmd+K on any atlas opens a search over everything on that plate:
figures in every pack, places, traditions, tours, layers, and years typed as
text. Choosing one is an `AtlasView`, the same thing a tour stop is, so a
cross-pack jump takes the road a cross-pack stop does.

- **The index is a page.** `/<region>/search.json` is rendered at build from
  the same rows the atlas opens (`src/read/searchIndex.ts`), about 12 KB
  gzipped for the world, and fetched the first time a reader opens search. A
  new figure is findable on the deploy after its publish.
- **Matching is plain text comparison** (`src/search/match.ts`): marks and case
  are ignored, and a misspelling is forgiven only when nothing matches as
  typed. Figures are also found by their Wikipedia article's title, which is
  how Averroes finds Ibn Rushd.
- **It stands down during a tour**, whose narration is about where its own stop
  put the map.

## The daily puzzle

`/daily` shows a depiction with the name withheld and asks where and when. Five
guesses, a clue after each, and a reveal that opens the atlas at that year.

- **The browser picks the day's figure.** The page is a file and cannot know
  the date, so it ships the pool and `src/daily/schedule.ts` works out the UTC
  day. Figures added later are listed with a first day in
  `data/daily/joined.json`, and no day before it changes. Date it after the
  change goes live. `/daily?day=2027-01-05` plays a past day.
- **Who can come up** is decided in `src/daily/buildPuzzles.ts`: pictured, and
  with a span no wider than half the timeline. `data/daily/held-back.json`
  leaves out figures whose picture is lettered with their name or whose place
  is not one place, and inventions still in use,
  since any recent year would be right. Look at the picture when adding a figure.
- **The name stays out of the clues.** `src/daily/redact.ts` blanks it, and
  `src/read/dailyPuzzles.test.ts` checks every figure in the pool.
- **Games are kept in localStorage** and sent nowhere.

## Two years at once

`Compare` on the timeline splits the map down the middle: one camera, one year
on each side, and a divider to slide across them. `?year=1914&beside=1920` is
the address of one. It lives in `src/compare/`.

- **The timeline moves one side.** The store's `year` is still the only year it
  knows; it belongs to the side in use, and pressing the other side, or its
  year, swaps the two. The panel, the layers and the timeline never learn there
  is a second map.
- **The second map takes no gestures.** It is mounted inside the first one's
  canvas container and clipped at the divider, so every touch reaches the map
  that owns the camera and copying goes one way. Two live maps mirroring each
  other cannot share a pinch with a finger on each side.
- **The first offer is chosen from the archive.** A tile carries every year, so
  the map already knows which later year changes something the reader is looking
  at (`src/compare/suggest.ts`). Two years of one snapshot are called that,
  rather than drawn as two identical halves with nothing said.

## Following a life

A pin holds a figure in one town for their whole life. `data/lives/<slug>.json` is the longer
version for the few whose travels are well enough known: one file a figure, each stage with its
place, years, how sure we are (`attested`, `traditional` or `disputed`) and at least one https
source. A stretch nobody knows about is written as a `gap`, never filled.

There is no table and no publish step. The build checks every file against `src/lives/schema.ts`
and against the figure's own years in the pack, then writes `/<region>/<pack>/<figure>/life.json`
for the map and the same stages as text on the figure's page. A plate offers a journey only when
every stage is inside its edges.

A map shows one journey or two years, never both: starting a journey closes a split, and Back
opens it again.

To add one, write the file and run `npx vitest run src/lives src/read/lives.test.ts`.

## Who held this ground

Pressing bare land lists who held that point on each of the 48 maps, and any entry moves the
timeline there. `?at=48.21,16.37` is the address of one, latitude first. A keyboard asks about the
middle of the map with Enter, and a figure's panel asks about where they stood. It lives in
`src/territory/`.

- **Read from the archive's closest tile**, whatever the zoom, so the answer is the same from any
  distance and needs no new data. `readGround.ts` has the measurements.
- **Dates are maps, not changes.** A holder is there "by 1000 CE, and still in 1700 CE". Unnamed
  shapes and maps with nothing drawn are entries of their own, never filled in.
- **A point just off a drawn coast is answered from the nearest shore**, and the panel says so.
  The source's coasts are rough enough to leave Athens in the sea on 46 maps. The maps check each
  other: most of those that know the place must put that shore on the same land, with no other
  holder nearly as near. Otherwise it stays blank, as do inland gaps. Islands the maps leave out,
  Samos for one, have no answer. `shore.ts` has the distances and where they come from.
- **A place and a figure take turns in the right column**, and Back undoes either. With a figure
  open, a press on the map only closes them, as before. A tour or a followed life is not
  interrupted.

## Phones

The same pages and the same controls, laid out for a small screen. There is no separate mobile site.

- **Three shapes, asked about in CSS.** Upright (34rem wide or less) the side columns become sheets
  standing on the timeline; sideways (30rem tall or less) everything is one row above and one below;
  a tablet keeps the columns. `isSmallScreen` in `src/layout/measure.ts` asks the same question.
- **Overlays say what they cover.** Anything that stands over the map carries `data-layout`, and the
  camera keeps what it frames clear of all of it. New chrome needs the attribute, not a z-index.
- **Controls take a 44px press.** `src/layout/touch.css` grows the area around the small ones
  without redrawing them. The segments that jump within a tour or a life are narrower, since a dozen
  share one row; Back and Next do the same job.
- **A tour's card and its figure take turns**, since both are sheets in one place.

`e2e/phone.spec.ts` walks the main journeys by touch. It runs in Chromium: the notch, the keyboard
and the address bar still want a look on a real iPhone.

## Regional atlases

An atlas is a plate: a rectangle of the world, a shape of time, and whatever
content falls inside it. `world` is one; `india`, `europe`, `east-asia`
and `cordoba-to-samarkand` are others drawn inside it, and none is a special case
of the first. All are files in
`data/regions/`, all go through the same importer, the same publisher, the
same tile build and the same map engine, and nothing under `src/` knows any
of their names (Rule 3).

What a plate decides:

- **Its edges.** `bbox` is what `scripts/build-tiles.ts` clips the boundary
  corpus to, what the camera may travel over, and which figures the atlas
  draws. India shows the ten philosophers, seventeen gods and six creatures who
  stand inside it, out of the same published pack artifacts the world
  atlas reads. Nothing is duplicated per region, and adding a plate republishes
  nothing.
- **Its depth.** `maxZoom` is how far in the archive is cut. The world stops at
  6; India goes to 8, from exactly the same `boundaries` rows, which is what
  makes the Mahajanapadas, the Chalukyas and the Palas legible at all. India's
  archive is 1.4 MB against the world's 9.6, and its largest tile 30 KB against
  341. Europe stops at 7 (2.4 MB, largest tile 81 KB): 8 doubled the archive and
  drew nothing new, since the source puts a border's corners about half a degree
  apart. What the seventh level buys is room between pins.
  East Asia stops at 7 too (1.1 MB, largest tile 39 KB). Córdoba to
  Samarkand, the Islamic world and its neighbours, does the same (2.3 MB, largest
  tile 74 KB).
- **What it shares.** Plates may overlap, and that one shares Spain, Italy, Greece
  and Turkey with Europe and the Indus with India. A figure there stands on both.
  The world map still invites the reader into one: of the plates filling much the
  same of the screen, the one the view is deepest inside
  (`src/map/offer.ts`).
- **Its shape of time.** `eras` is the region's own periodization and it is
  what the timeline track is built from, so a plate is a different atlas rather
  than a different bounding box. India runs from the Indus cities to the
  Republic in ten eras; the world runs from the Axial Age in eleven.
- **What is laid over it.** `packs` names the packs the plate offers, and
  optionally each one's own periodization for *this* plate. A bare slug means
  no override, which is the normal case: on India the region's centuries drive
  every pack's timeline. The two myth packs carry an override on `world`, which
  is the six-era periodization they have always had there.
- **Where it sits.** `parent` is one slug, or null for a root atlas. That is
  the whole hierarchy: one nullable self-reference on `regions`, which is
  enough to carry World → India → Northern India unchanged, and which nothing
  reads more than one step of.

What a plate does *not* decide, and must not: which entities exist, which
layers there are, how borders are stored, or anything about how the map draws.
An entity belongs to a pack and is laid over whatever plates contain it; a
layer belongs to nobody and reaches whatever plates its geometry touches
(`src/read/regionLayers.ts`); a boundary is a row in one global table. That is
why India needed no new entities, no new layers, no second pipeline and no
`if (region === 'india')` anywhere.

### Adding one

1. Write `data/regions/<slug>.json`. Copy `india.json`: it is the shortest
   of them and every field is commented in `RegionDefinitionSchema`
   (`src/data/schemas.ts`), which refuses a camera outside its own bbox,
   overlapping eras, an era reaching outside the region's range, a pack laid
   twice, and a parent that does not exist.
2. `npx tsx scripts/import-regions.ts` — or just `make import`, which runs the
   whole sequence in the one order that works.
3. `npx tsx scripts/build-tiles.ts` and `npx tsx scripts/publish-all.ts`.

That is the entire list. The plate appears on the landing page nested under its
parent, in the menu on every atlas title, and on its parent's map as soon as
somebody zooms in on it; the trail in its own top-left corner gains a step back
out. No code changes, and no map-engine changes ever.

### Finding one

Two ways in, deliberately, because they answer different questions.

- **The menu on the title.** The atlas title already says which map you are
  looking at, so it is where you go to look at a different one. It lists every
  published plate, nested, with the one you are on marked. It is always there,
  needs no discovering, scales to as many plates as there ever are, and costs
  the map nothing. With only one atlas published it is a plain heading rather
  than a control: a menu whose list holds only where you already are is not an
  offer.
- **The plate offers itself as you approach.** Zooming in is how this atlas
  goes deeper, so when a plate becomes most of what you are looking at — around
  a quarter of the view, which for India on a laptop is about zoom 3.7 — its
  name fades in over it as a caption, with an invitation under it, and fades
  out again when you pull back. Nothing at all is drawn at rest.

The first design marked each plate permanently with a dashed rectangle and a
boxed label. It is worth saying why that was wrong, because the reasons
generalise:

- The rectangle is `regions.bbox`, which is a *clipping* artifact. It is where
  we cut the tiles, not anything true about the place, and putting it on the
  reader's map shows them our implementation.
- Every other line on this map is a historical border. A second kind of
  rectangle competes with the data at every year and every zoom, and the data
  is the whole point.
- A modern region's outline drawn over the year 1200 BCE asserts something
  false. The rest of this project is careful about exactly that (see the note
  on the Jammu and Kashmir correction below), and navigation furniture does not
  get an exemption.
- It does not scale. One box is clutter; ten is a grid over the world.

The caption avoids all four: it draws no geometry, it appears only when asked
for by a gesture the reader already makes, and it says "open the closer atlas"
rather than naming a country over a century that had none.

A second plate inside the world added three rules, all in `src/map/offer.ts`.
One plate is offered at a time, the one filling more of the view. Nothing is
offered until the reader has zoomed in from where the map opened, because on a
phone Europe is a quarter of the screen on arrival. And the caption stands
where no pin or name does, looked for when the map comes to rest.

Two things worth knowing before writing one:

- **A plate is offered only where it would open.** The landing page, the pack
  switcher, the title menu and the caption on the parent's map all require the
  region to be published, the pack to be published, *and* at least one of that
  pack's entities to stand inside the plate. A plate whose packs are all empty
  is not linked from anywhere, which is deliberate: a door onto an empty map is
  worse than no door.
- **A tour on a plate is validated against it.** `publishTour`'s rule 8 refuses
  a stop selecting someone the plate draws no pin for, and a stop whose camera
  sits outside where the plate lets the camera go. Both were unreachable while
  the world was the only region, and both are the first thing a regional tour
  gets wrong.

## The read path is not the write path

Import and publish write to Postgres and then to storage. Nothing else reads
Postgres. `scripts/snapshot.ts` asks it every question the pages have and
writes the answers to `data/site.json`, which is committed; `src/read/site.ts`
is the only thing under `app/` that reads content, and it reads that file.
Every page is rendered from it at build, and an address it does not list is a
404. An atlas page carries the URL of its pack's published artifact, and the
browser fetches that one JSON file.

So a clone builds the site with no database at all, and content is changed the
way code is: `make publish`, look at the diff in `data/site.json`, commit.
`npx tsx scripts/snapshot.ts --check` says whether the two have drifted.

**Why server rendering, proven, not asserted:** the whole reason Next.js is
in this stack rather than a plain SPA is that entity pages need to exist for
a search engine, not just for a browser that already ran the JavaScript. You
can check this yourself without a browser at all:

```bash
curl -s http://localhost:3000/world/philosophy/laozi | grep -c "State of Chu"
```

A `1` (or more) means the fact arrived in the initial HTML. A `0` would mean
the page is client-rendering and the SEO surface doesn't actually exist.

## Years, and one thing about them that will bite you

Years are plain signed integers with **no year 0**: `-384` means 384 BCE,
`1650` means 1650 CE. Going from `-1` straight to `1` (no `0` in between) is
what "no year 0" means in practice, and cross-epoch arithmetic (`src/lib/
year.ts`) accounts for it explicitly — do not reach for astronomical year
numbering as a shortcut.

Postgres's `int4range` is **end-exclusive**: a range is `[lo, hi)`. A
last-inclusive year `Y` is therefore stored as `hi = Y + 1`. If you're
reading a range straight out of the database and it looks off by one, this
is why — `src/db/types.ts` and `src/publish/renderPack.ts` both have to
undo it on the way back out.

## The three rules

Three unrelated content packs (philosophy, mythology, creatures) ride one
map engine. That only stays true if the engine never learns anything
pack-specific or region-specific. Three rules keep it that way:

1. **No colour literals in map code.** Every colour the map draws comes from
   a CSS custom property, read through `token()` (`src/theme/themes.ts`).
   Packs and themes can repaint the map by changing CSS, never by patching
   `src/map/`.
2. **No pack vocabulary in engine code.** Nothing under `src/` may know what
   a "philosopher" is, or a "god," or a "creature." The engine renders
   entities, traditions, and eras — generic nouns — and gets everything
   pack-specific (labels, colours, copy) from the artifact it's handed.
3. **No region vocabulary in engine code.** The engine renders *a* region.
   The world map is simply the row in `regions` whose slug happens to be
   `world`; it carries no special privileges, no hardcoded bounding box, no
   `if (region === 'world')` anywhere in the engine. India is the falsifiable
   form of that claim: it is a file in `data/regions/`, it goes through every
   step the world does, and its slug appears nowhere under `src/`.

## What's deliberately not here yet

- **Authoring and review (M3).** There's no login, no submissions queue, no
  editor UI. `users` exists as a table, not yet wired to real sessions.
- **Africa south of the Sahel, the Americas and Oceania.** They are on the world
  map and have no plate of their own.
  See "Regional atlases" for what writing one involves.

## Where the borders come from, and where they deliberately differ

The boundaries are aourednik's
[historical-basemaps](https://github.com/aourednik/historical-basemaps), 48
snapshots between 3000 BCE and 2010 CE, GPL-3.0. `data/borders/` holds them
as committed source; nothing serves them, and the browser never sees them.

A caution worth repeating from upstream: **historical borders are
interpretations, not measurements.** Many are approximate, many are
contested, and the very idea of a hard linear frontier is anachronistic for
most of the period covered. Each row carries a `confidence` value, and the
map draws the least confident lines thinner because of it.

### Jammu and Kashmir

Boundaries valid from **1945 onward** depart from upstream. Upstream draws
the region on the de facto lines — Aksai Chin within China, Gilgit-Baltistan
and Azad Kashmir within Pakistan. Chronotope shows the whole of the erstwhile
princely state as Indian territory, which is the depiction the Survey of
India requires of maps published in India.

- Applied by `src/boundaries/indiaClaim.ts`, at import, and recorded in each
  affected row's `source` column — so the divergence travels with the data
  instead of living in a script you would have to re-run to believe.
- Claim geometry from **[Natural Earth](https://www.naturalearthdata.com/)**
  `ne_10m_admin_0_disputed_areas` (public domain), unioning *Jammu and
  Kashmir*, *Aksai Chin*, *Gilgit-Baltistan*, *Azad Kashmir*, *Siachen
  Glacier* and *Arunachal Pradesh*, committed as `data/india-claim.geojson`.
- Boundaries before 1945 are untouched. They show the British Raj, the Sikh
  Empire, the Mughals and so on, and applying a modern national convention to
  them would be inventing history rather than following one.
- Two test suites hold it: `src/boundaries/indiaClaim.test.ts` against the
  table, and `src/tiles/jammuKashmir.test.ts` against the built archive.
  The second exists because tippecanoe simplifies between the two, and a
  simplification that moves this particular line has shipped once before.

This is a **depiction choice, recorded rather than hidden**. The territories
concerned are genuinely disputed: Aksai Chin is administered by China,
Gilgit-Baltistan and Azad Kashmir by Pakistan, and Arunachal Pradesh — shown
as Indian by upstream and by us — is claimed by China. Anyone redistributing
this data should know that the modern boundaries here are not upstream's, and
that no map of this region is neutral.

## Deploying

Production is Vercel (Hobby) for pages and Cloudflare R2 for artifacts and tile
archives on `assets.<domain>`. There is no production database.

- **Pushing `main` is the deploy.** Vercel builds from the repository alone and
  holds no credential. The site was once built from a hosted Postgres, and the
  day its free hours ran out it could be neither visited nor deployed.
- **New content goes up first.** `make deploy-data` imports and tiles on this
  machine, uploads the files to R2, reading `.env.deploy` through `ENV_FILE`,
  and writes `data/site.json`. Committing that file is what points the site at
  them. Artifacts are named by content and never overwritten, so the old site
  works until the new one is up, and a revert needs no upload.
- **Headers.** `next.config.ts` sends a CSP and hardening headers on every
  response, and refuses to build on Vercel with a production variable missing.

## Licence

GPL-3.0-or-later, per `package.json`; the full text is in `LICENSE`. The
border data above is GPL-3.0 as well, which is what fixes the choice. Content
credits (images, their licences and their sources) travel with each entity
row rather than living here, because most depictions are not public domain.

## Working notes that aren't part of the shipped project

`docs/superpowers/`, `.superpowers/` and `HANDOVER.md` are gitignored paths
for planning and handover notes. They are working scaffolding from building
this milestone, not documentation for using Chronotope, and a fresh clone
will not have them.

## Development

```bash
npm run dev          # dev server (also copies MapLibre's worker first)
npm run check         # typecheck + lint + unit tests + build, in one gate
npm run test:e2e      # Playwright; starts its own dev server
```

`npm run check` runs four checks in one gate: typecheck, lint, unit tests,
build. `npm run test:e2e` is separate and covers what `check` cannot — the
browser-driven checks, including the one that proves the map's border data
genuinely parsed rather than merely that a canvas exists. There is no CI
configured in this repository yet; `check` is what a CI job would run.

A pre-commit hook (husky) lints staged files, scans them for secrets with
secretlint, and typechecks; `npm install` sets it up.

Both need more than the source tree:

- **`npm test` needs the legacy content.** Several test files import real
  packs rather than fixtures (through `src/db/testSeed.ts`, or directly in
  `scripts/import-legacy.test.ts`, `src/publish/renderPack.test.ts` and
  `src/read/currentArtifact.test.ts`), so they read the directory named by
  `LEGACY_CONTENT_DIR` — see `.env.example`. They also need the
  `chronotope_test` database from docker-compose to be up. Packs are imported
  before regions there, the same order the cold start uses and for the same
  reason: a region file names the packs laid over it.
- **`npm run test:e2e` needs published artifacts**, i.e. the cold-start
  sequence above at least as far as `publish-all.ts`. It starts its own dev
  server, but it will reuse one already on port 3000 if it finds it.
