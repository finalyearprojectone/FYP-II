import { categoryNames, hasCategory } from '../../shared/categories.js'
import { z } from 'zod'

const link = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine(
    (value) =>
      /^https:\/\//i.test(value) &&
      URL.canParse(value) &&
      !new URL(value).username &&
      !new URL(value).password,
    'Use a public HTTPS link.',
  )
  .or(z.literal(''))
  .nullable()
  .optional()
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\x00-\x1f]+$/)
export const projectInput = z
  .object({
    title: line(100).refine((v) => v.length >= 4, 'Enter at least four characters.'),
    summary: z
      .string()
      .trim()
      .min(20)
      .max(300)
      .regex(/^[^\0]*$/),
    description: z
      .string()
      .trim()
      .min(40)
      .max(12000)
      .regex(/^[^\0]*$/),
    categoryId: line(128).optional(),
    categoryNames,
    categoryIds: z.array(line(128)).min(1).max(100).optional(),
    features: z.array(line(200)).max(20).default([]),
    techStack: z
      .array(line(40))
      .max(12)
      .transform((tags) => Array.from(new Set(tags))),
    demoUrl: link,
    repositoryUrl: link,
    videoUrl: link,
    expectedPrice: z.number().positive().max(1000000).multipleOf(0.01).nullable().optional(),
    confirmed: z.literal(true),
    remove: z.array(line(128)).max(50).default([]),
    clearCover: z.boolean().default(false),
    publicDocuments: z.array(z.boolean()).max(4).default([]),
    share: z.record(line(128), z.boolean()).default({}),
  })
  .strict()
  .refine(hasCategory, 'Select at least one category.')

export const filters = z
  .object({
    q: z
      .string()
      .trim()
      .max(100)
      .regex(/^[^\0]*$/)
      .default(''),
    category: line(128).optional(),
    technology: line(40).optional(),
    min: z.coerce.number().min(0).max(1000000).optional(),
    max: z.coerce.number().min(0).max(1000000).optional(),
    sort: z.enum(['newest', 'oldest', 'az', 'za', 'low', 'high']).default('newest'),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
    status: z.enum(['PENDING', 'REJECTED', 'APPROVED', 'ARCHIVED', 'DRAFT']).optional(),
  })
  .refine(
    (v) => v.min === undefined || v.max === undefined || v.max >= v.min,
    'Maximum price must be at least the minimum.',
  )
