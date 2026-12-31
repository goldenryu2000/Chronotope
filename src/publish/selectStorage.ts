import { isLocalDatabase } from '../db/connection'
import { r2Client, r2ConfigFromEnv, r2Storage } from './r2'
import { fileStorage, type Storage } from './storage'

/**
 * Where `publish-all` writes, chosen by `STORAGE`.
 *
 * The database on this machine is the one the site is made from, so publishing
 * it to the bucket is the ordinary case. It cannot change the site by itself:
 * artifacts are named by their content and never overwritten, and what the
 * pages point at is `data/site.json`, which changes by a commit.
 *
 * A remote database to local disk is still refused. It would record pointers
 * to objects the site can never fetch.
 */
export function storageFromEnv(env: Record<string, string | undefined>): Storage {
  const kind = env.STORAGE ?? 'file'
  const local = env.DATABASE_URL ? isLocalDatabase(env.DATABASE_URL) : true

  if (kind === 'file') {
    if (!local) {
      throw new Error('DATABASE_URL is not a local database. Publish it with STORAGE=r2, not to local disk.')
    }
    return fileStorage()
  }
  if (kind === 'r2') {
    const config = r2ConfigFromEnv(env)
    return r2Storage(r2Client(config), config.bucket)
  }
  throw new Error(`STORAGE must be "file" or "r2", not "${kind}"`)
}
