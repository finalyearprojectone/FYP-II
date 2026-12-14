import { prisma } from './prisma.js'

async function promoteAdmin() {
  const email = process.env.FOUNDRY_ADMIN_EMAIL?.trim().toLowerCase()
  if (!email)
    throw new Error('Set FOUNDRY_ADMIN_EMAIL to an existing account before running the admin bootstrap.')

  try {
    const user = await prisma.user.update({
      where: { email, verifiedAt: { not: null }, isSuspended: false },
      data: { role: 'ADMIN' },
      select: { id: true },
    })
    console.info(`Administrator access granted to account ${user.id}.`)
  } finally {
    await prisma.$disconnect()
  }
}

promoteAdmin().catch((error) => {
  console.error('Administrator bootstrap failed. Check the account and database settings.')
  process.exitCode = 1
})
