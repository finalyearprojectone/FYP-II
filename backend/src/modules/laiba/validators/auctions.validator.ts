import { z } from 'zod'

export const createAuctionInput = z.object({
  projectId: z.string().min(1),
  startingBid: z.number().positive().max(1000000),
  endsAt: z.coerce.date().refine(date => date.getTime() > Date.now(), 'End date must be in the future'),
})

export const bidInput = z.object({ amount: z.number().positive().max(1000000) })
export const auctionStatusInput = z.object({ status: z.enum(['ACTIVE', 'CANCELLED']) })
