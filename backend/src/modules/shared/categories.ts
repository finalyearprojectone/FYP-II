import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'

const name = z.string().max(128)
  .transform(value => value.normalize('NFKC').trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(60).regex(/^[\p{L}\p{N}\p{M} &+#./()'’_-]+$/u)
    .regex(/[\p{L}\p{N}]/u, 'Enter a category name.'))

export const categoryNames = z.array(name).min(1).max(100).optional()

type Selection = { categoryId?: string; categoryIds?: string[]; categoryNames?: string[] }
export function hasCategory(input: Selection) {
  return Boolean(input.categoryId || input.categoryIds?.length || input.categoryNames?.length)
}

// Keep accepting legacy IDs. Resolve new names in the content transaction so
// failed submissions never leave custom suggestions behind.
export async function resolveCategories(tx: Prisma.TransactionClient, kind: 'project' | 'challenge', input: Selection) {
  const ids = new Set(input.categoryIds)
  if (input.categoryId) ids.add(input.categoryId)
  const names = new Map<string, string>()
  for (const label of input.categoryNames ?? []) {
    const key = label.toLowerCase()
    if (!names.has(key)) names.set(key, label)
  }
  const query = {
    where: { OR: [
      { id: { in: [...ids] } },
      { name: { in: [...names.values()], mode: 'insensitive' as const } },
    ] },
    select: { id: true, name: true },
  }
  const found = kind === 'project' ? await tx.projectCategory.findMany(query) : await tx.challengeCategory.findMany(query)
  const resolved = new Map(found.map(row => [row.name.toLowerCase(), row.id]))
  if ([...ids].some(id => !found.some(row => row.id === id)))
    throw Object.assign(new Error('Choose a valid category.'), { statusCode: 400 })

  // A deterministic, URL-safe slug lets concurrent submissions converge.
  for (const key of [...names.keys()].sort()) {
    if (resolved.has(key)) continue
    const slug = 'custom-' + createHash('sha256').update(key).digest('hex').slice(0, 32)
    const create = { name: names.get(key)!, slug }
    const args = { where: { slug }, create, update: { slug }, select: { id: true } }
    const row = kind === 'project' ? await tx.projectCategory.upsert(args) : await tx.challengeCategory.upsert(args)
    resolved.set(key, row.id)
  }
  const selected = new Set(input.categoryId ? [input.categoryId] : [])
  for (const id of ids) selected.add(id)
  for (const key of names.keys()) selected.add(resolved.get(key)!)
  if (!selected.size || selected.size > 100)
    throw Object.assign(new Error('Select between 1 and 100 categories.'), { statusCode: 400 })
  return [...selected].map(id => ({ id }))
}
