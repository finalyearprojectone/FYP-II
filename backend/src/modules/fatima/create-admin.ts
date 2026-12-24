import { prisma } from '../../database/prisma.js'
import { hashPassword } from './services/password.service.js'
import { displayName, emailInput, resetInput } from './validators/auth.validator.js'
import { pathToFileURL } from 'node:url'

export async function createAdmin(email: string, password: string, name = 'System Administrator') {
  const address = emailInput.parse({ email }).email
  const existing = await prisma.user.findFirst({
    where: { email: { equals: address, mode: 'insensitive' } },
    select: { id: true, role: true, verifiedAt: true, isSuspended: true },
  })
  if (existing) {
    if (existing.role !== 'ADMIN' || !existing.verifiedAt || existing.isSuspended)
      throw Error('Address unavailable')
    return { id: existing.id, created: false }
  }
  resetInput.parse({ password, confirmPassword: password })
  if (password.length < 16 || !displayName.safeParse(name).success)
    throw Error('Invalid administrator configuration')
  const user = await prisma.user.create({
    data: {
      email: address, name: name.trim(), passwordHash: await hashPassword(password),
      role: 'ADMIN', verifiedAt: new Date(), isSuspended: false,
    },
    select: { id: true },
  })
  return { id: user.id, created: true }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createAdmin(process.env.FOUNDRY_ADMIN_EMAIL ?? '', process.env.ADMIN_PASSWORD ?? '', process.env.ADMIN_NAME)
    .then(({ created }) => console.info(created ? 'Administrator created.' : 'Active administrator already exists. No changes made.'))
    .catch(() => {
      console.error('Unable to create administrator. Check the database, unused email, name and 16-character minimum password policy.')
      process.exitCode = 1
    })
    .finally(() => prisma.$disconnect())
}
