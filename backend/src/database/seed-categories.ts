import { prisma } from './prisma.js'

import { seedProjectCategories } from '../modules/ariba/services/catalog.js'

const challengeCategories = [
  ['Education', 'education'], ['Food systems', 'food-systems'], ['Environment', 'environment'], ['Public health', 'public-health'], ['Accessibility', 'accessibility'], ['Community resilience', 'community-resilience'], ['Other', 'other'],
] as const

export async function seedChallengeCategories() {
  await Promise.all(
    challengeCategories.map(([name, slug]) =>
      prisma.challengeCategory.upsert({ where: { slug }, create: { name, slug }, update: { name } }),
    ),
  )
}

export async function seedCategories() {
  await Promise.all([seedProjectCategories(), seedChallengeCategories()])
}
