import dotenv from 'dotenv'
import { PrismaClient } from '@prisma/client'

dotenv.config({ path: '../.env.development.local' })
dotenv.config()

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }
export const prisma = globalForPrisma.prisma ?? new PrismaClient({ log: [] })
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
