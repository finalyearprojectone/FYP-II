import { z } from 'zod'

const secureUrl = z.string().url().refine(value => new URL(value).protocol === 'https:', 'Only HTTPS links are allowed.')

export const projectInput = z.object({
  title: z.string().trim().min(4).max(100),
  summary: z.string().trim().min(20).max(300),
  description: z.string().trim().min(40).max(12000),
  categoryId: z.string().min(1),
  techStack: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  demoUrl: secureUrl.optional().or(z.literal('')),
  repositoryUrl: secureUrl.optional().or(z.literal('')),
  coverUrl: secureUrl.optional().or(z.literal('')),
  expectedPrice: z.number().positive().max(1000000).nullable().optional(),
})

export const documentInput = z.object({
  name: z.string().trim().min(1).max(160),
  url: z.string().url().max(2000).refine(value => new URL(value).protocol === 'https:', 'Only HTTPS links are allowed.'),
  mimeType: z.string().max(120).optional(),
})
