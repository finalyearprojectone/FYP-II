import { categoryNames, hasCategory } from '../../shared/categories.js'
import { z } from 'zod'

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[\w-]+$/)
const content = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !value.includes('\0') && /[\p{L}\p{N}\p{So}]/u.test(value), 'Enter meaningful text.')

// Catch direct commissioning requests while allowing research about these industries.
const commission =
  /^(?:please\s+)?(?:(?:i|we)\s+(?:need|want|am looking for|are looking for)\s+(?:an?\s+)?(?:freelancer|developer)\s+to\s+(?:build|make|create|develop)|(?:build|make|create|develop)\s+(?:me|us)\s+(?:an?\s+)?(?:website|billing system|business website|app))\b/i
const problemText = (min: number, max: number) =>
  content(min, max).refine(
    (value) => !commission.test(value),
    'Describe a community problem and its impact instead of requesting a software contractor.',
  )

const challengeFields = z
  .object({
    title: problemText(12, 140),
    body: problemText(80, 12000),
    categoryId: identifier.optional(),
    categoryNames,
    categoryIds: z.array(identifier).min(1).max(100).optional(),
  })
  .strict()

export const challengeInput = challengeFields.refine(hasCategory, 'Select at least one category.')
export const challengeUpdate = challengeFields
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Provide a title, description or category.')

export const commentUpdate = z.object({ body: content(2, 3000) }).strict()
export const commentInput = commentUpdate.extend({ parentId: identifier.optional() })

export const listInput = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(15),
  q: z
    .string()
    .trim()
    .max(100)
    .regex(/^[^\0]*$/)
    .optional(),
  sort: z.enum(['latest','oldest','votes','comments','fewest','active','views']).default('latest'),
  category: identifier.optional(),
})
