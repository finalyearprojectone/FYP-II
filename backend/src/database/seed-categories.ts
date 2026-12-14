import { prisma } from './prisma.js'

const projectCategories = [
  ['Education', 'education'], ['Environment', 'environment'], ['Health & access', 'health-access'], ['Community', 'community'], ['Artificial intelligence', 'artificial-intelligence'], ['Productivity', 'productivity'], ['Sustainability', 'sustainability'], ['Other', 'other'],
] as const
const challengeCategories = [
  ['Education', 'education'], ['Food systems', 'food-systems'], ['Environment', 'environment'], ['Public health', 'public-health'], ['Accessibility', 'accessibility'], ['Community resilience', 'community-resilience'], ['Other', 'other'],
] as const

export async function seedCategories() {
  await Promise.all([
    ...projectCategories.map(([name, slug]) => prisma.projectCategory.upsert({ where: { slug }, create: { name, slug }, update: { name } })),
    ...challengeCategories.map(([name, slug]) => prisma.challengeCategory.upsert({ where: { slug }, create: { name, slug }, update: { name } })),
  ])
}
