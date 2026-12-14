import { existsSync, readFileSync } from 'node:fs'
import { parse } from 'dotenv'

export function testDatabase({ demo = false } = {}) {
  const file = new URL('../../../../.env', import.meta.url)
  const value = process.env.TEST_DATABASE_URL || (existsSync(file) && parse(readFileSync(file)).TEST_DATABASE_URL)
  // URL.parse returns null for malformed input without echoing the credentials in an exception.
  const db = value && URL.parse(value)
  if (!db || process.env.NODE_ENV === 'production' ||
      !['postgresql:', 'postgres:'].includes(db.protocol) ||
      !['localhost', '127.0.0.1'].includes(db.hostname) || db.search || db.hash ||
      !(db.pathname === '/foundry_test' || (demo && db.pathname === '/foundry_demo'))) {
    throw Error('Set TEST_DATABASE_URL to a dedicated local foundry_test database without URL parameters.')
  }
  return db
}
