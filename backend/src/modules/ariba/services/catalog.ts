import { prisma } from '../../../database/prisma.js'

// Preserve existing slugs so saved filters and project category IDs remain valid.
export const projectCategories = [
  ['Artificial Intelligence', 'artificial-intelligence'],
  ['Blockchain', 'blockchain'],
  ['Cloud Computing', 'cloud-computing'],
  ['Community', 'community'],
  ['Cybersecurity', 'cybersecurity'],
  ['Data Science', 'data-science'],
  ['E-Commerce', 'e-commerce'],
  ['Education', 'education'],
  ['Environment', 'environment'],
  ['Game Development', 'game-development'],
  ['Healthcare', 'health-access'],
  ['Internet of Things (IoT)', 'internet-of-things'],
  ['Machine Learning', 'machine-learning'],
  ['Mobile App Development', 'mobile-app-development'],
  ['Other', 'other'],
  ['Productivity', 'productivity'],
  ['Software Development', 'software-development'],
  ['Sustainability', 'sustainability'],
  ['UI/UX Design', 'ui-ux-design'],
  ['Web Development', 'web-development'],
] as const

export async function seedProjectCategories() {
  await prisma.$transaction(
    projectCategories.map(([name, slug]) =>
      prisma.projectCategory.upsert({ where: { slug }, create: { name, slug }, update: { name } }),
    ),
  )
}

const technologies = [
  'C',
  'C++',
  'C#',
  'Dart',
  'Go',
  'Java',
  'JavaScript',
  'Kotlin',
  'PHP',
  'Python',
  'R',
  'Ruby',
  'Swift',
  'TypeScript',
  'Angular',
  'Django',
  'Firebase',
  'Flask',
  'Flutter',
  'Laravel',
  'MongoDB',
  'MySQL',
  'Node.js',
  'PostgreSQL',
  'PyTorch',
  'React',
  'React Native',
  'TensorFlow',
  'Vue.js',
  'ASP.NET Core',
  'AWS',
  'Docker',
  'Express.js',
  'FastAPI',
  'Next.js',
  'Redis',
  'Spring Boot',
]

export function technologyOptions(tags: string[]) {
  const options = new Map<string, string>()
  for (const label of [...technologies, ...tags]) {
    const key = label.toLowerCase()
    if (!options.has(key)) options.set(key, label)
  }
  return [...options.values()].sort((a, b) => a.localeCompare(b, 'en'))
}
