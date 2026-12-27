import { CancellationStatus, WinnerReportReason, WinnerReportStatus } from '@prisma/client'
import { z } from 'zod'
import {
  MAX_AMOUNT,
  MIN_STARTING_BID_CENTS,
  MIN_STARTING_BID_MESSAGE,
  TERMS_REQUIRED_MESSAGE,
  TERMS_VERSION,
  toCents,
} from '../services/auction-policy.js'

// Amounts are in PKR. They must have at most two decimal places so that the value compared here is exactly
// the value stored in the Decimal(10, 2) column.
const amount = z
  .number()
  .positive()
  .max(MAX_AMOUNT)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Use at most two decimal places.')

// The person accepted the terms for this auction or bid, in the wording currently in force.
const required = { errorMap: () => ({ message: TERMS_REQUIRED_MESSAGE }) }
const acceptedTerms = { acknowledged: z.literal(true, required), policyVersion: z.literal(TERMS_VERSION, required) }

export const createAuctionInput = z.object({
  ...acceptedTerms,
  projectId: z.string().min(1),
  startingBid: amount.refine((value) => toCents(value) >= MIN_STARTING_BID_CENTS, MIN_STARTING_BID_MESSAGE),
  endsAt: z.coerce.date().refine((date) => date.getTime() > Date.now(), 'End date must be in the future'),
})

export const bidInput = z.object({ amount, ...acceptedTerms })
export const listingInput = z.object({ listed: z.boolean() }).strict()
export const auctionStatusInput = z.object({ status: z.enum(['ACTIVE', 'CANCELLED']) })

export const HISTORY_FILTERS = ['all', 'active', 'completed', 'no-bids', 'sold', 'failed', 'cancelled'] as const
export const historyInput = z.object({
  filter: z.enum(HISTORY_FILTERS).default('all'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})

const text = (min: number, max: number) => z.string().trim().min(min).max(max).regex(/^[^\0]*$/, 'Remove unsupported characters.')

export const dealResponseInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('ACCEPT') }),
  z.object({ decision: z.literal('DECLINE'), reason: text(10, 1000) }),
])
export const winnerReportInput = z.object({ reason: z.nativeEnum(WinnerReportReason), details: text(20, 2000) })
export const reportListInput = z.object({
  status: z.nativeEnum(WinnerReportStatus).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
export const reportChatInput = z.object({ before: z.string().trim().min(1).max(128).optional() })
const note = text(5, 1000)
export const cancellationInput = z.object({ reason: text(10, 1000) })
export const cancellationListInput = z.object({
  status: z.nativeEnum(CancellationStatus).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
export const cancellationDecisionInput = z.object({ decision: z.enum(['APPROVE', 'REJECT']), note })
export const reportDecisionInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('BIDDING_RESTRICTION'), note, days: z.number().int().min(1).max(365) }),
  z.object({
    action: z.enum(['REVIEW_STARTED', 'REPORT_REJECTED', 'WARNING', 'STRIKE', 'RESTRICTION_LIFTED', 'SUSPENSION_ESCALATED', 'PROJECT_REOPENED']),
    note,
  }),
])
