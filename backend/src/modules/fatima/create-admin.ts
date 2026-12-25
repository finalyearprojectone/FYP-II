import { prisma } from '../../database/prisma.js'
import { account } from './services/verification.service.js'
import { hashPassword, verifyPassword } from './services/password.service.js'
import { displayName, emailInput, resetInput } from './validators/auth.validator.js'
import { pathToFileURL } from 'node:url'

export async function createAdmin(email: string, password: string, name = 'System Administrator') {
  const address = emailInput.parse({ email }).email
  const existing = await account(address)
  if (existing) {
    if (existing.role !== 'ADMIN' || !existing.verifiedAt || existing.isSuspended)
      throw Error('Address unavailable')
    return { id: existing.id, created: false, matches: await verifyPassword(password, existing.passwordHash) }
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
    .then((result) => {
      if (result.created) console.info('Administrator created.')
      else if (result.matches) console.info('Active administrator already exists. No changes made.')
      else {
        console.error('Administrator exists but the configured password differs. No changes made. Use Forgot Password.')
        process.exitCode = 1
      }
    })
    .catch(() => {
      console.error('Unable to create administrator. Check the database, unused email, name and 16-character minimum password policy.')
      process.exitCode = 1
    })
    .finally(() => prisma.$disconnect())
}
