import { z } from 'zod'

// Amounts have no currency. They must have at most two decimal places so that the value
// compared here is exactly the value stored in the Decimal(10, 2) column.
const amount = z
  .number()
  .positive()
  .max(1000000)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Use at most two decimal places.')

export const createAuctionInput = z.object({
  projectId: z.string().min(1),
  startingBid: amount,
  endsAt: z.coerce.date().refine((date) => date.getTime() > Date.now(), 'End date must be in the future'),
})

export const bidInput = z.object({ amount })
export const auctionStatusInput = z.object({ status: z.enum(['ACTIVE', 'CANCELLED']) })
