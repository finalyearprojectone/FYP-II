import { randomUUID } from 'node:crypto'

export function createProjectSlug(title: string) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 70)
  return `${base}-${randomUUID().slice(0, 8)}`
}
