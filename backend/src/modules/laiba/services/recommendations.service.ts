type ProjectCandidate = { id: string; title: string; summary: string; description: string; techStack: string[]; category: { name: string } }

export function rankProjectsByKeywords<T extends ProjectCandidate>(requirements: string, projects: T[]) {
  const terms = [...new Set(requirements.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])]
  return projects.map(project => {
    const content = `${project.title} ${project.summary} ${project.description} ${project.category.name} ${project.techStack.join(' ')}`.toLowerCase()
    const matched = terms.filter(term => content.includes(term))
    const score = terms.length ? Math.round((matched.length / terms.length) * 100) : 0
    return { project, score, explanation: matched.length ? `Matches your interests in ${matched.slice(0, 4).join(', ')}.` : 'A related project to explore alongside your requirements.' }
  }).sort((first, second) => second.score - first.score).slice(0, 10)
}
