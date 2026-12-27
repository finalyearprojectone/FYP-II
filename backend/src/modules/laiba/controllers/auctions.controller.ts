import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../../../database/prisma.js'
import { cancelWithBids, decideCancellation, findCancellations, listCancellations } from '../services/auction-cancellations.service.js'
import { findEvidence, prepareEvidence } from '../services/report-evidence.service.js'
import { readReportChat, readReportVoice } from '../services/report-chat.service.js'
import { decideReport, findWinnerReport, listWinnerReports, reportWinner } from '../services/auction-reports.service.js'
import { completeDeal, respondToDeal, settleAuctions } from '../services/auction-results.service.js'
import { findAuction, findAuctionHistory, findAuctionResult, findSellerAuctions } from '../services/auction-views.service.js'
import { relistProject, setProjectListed } from '../services/project-lock.service.js'
import { failure, findLiveAuctions, restrictedUntil } from '../services/auctions.service.js'
import {
  cancellationDecisionInput, cancellationInput, cancellationListInput, dealResponseInput, historyInput, reportDecisionInput,
  listingInput, reportChatInput, reportListInput, winnerReportInput,
} from '../validators/auctions.validator.js'

export async function listActiveAuctions(_req: Request, res: Response) {
  return res.json({ data: await findLiveAuctions() })
}

export async function listAuctionHistory(req: Request, res: Response) {
  const { filter, page } = historyInput.parse(req.query)
  return res.json(await findAuctionHistory(filter, page))
}

export async function listSellerAuctions(req: Request, res: Response) {
  return res.json({ data: await findSellerAuctions(req.user!.id) })
}

export async function relist(req: Request, res: Response) {
  await relistProject(String(req.params.projectId), req.user!.id)
  return res.json({ data: { market: 'LISTED' } })
}

export async function changeListing(req: Request, res: Response) {
  const { listed } = listingInput.parse(req.body)
  await setProjectListed(String(req.params.projectId), req.user!.id, listed)
  return res.json({ data: { status: listed ? 'PENDING' : 'ARCHIVED' } })
}

// Public while the project is public. Otherwise the request continues to showOwnAuction, behind requireAuth.
export async function showPublicAuction(req: Request, res: Response, next: NextFunction) {
  const auction = await findAuction(String(req.params.id))
  if (auction) return res.json({ data: auction })
  if (!req.cookies?.foundry_session) throw failure(404, 'Auction not found.')
  next()
}

// Its owner, its bidders and administrators may still open the record of a project that is no longer listed.
export async function showOwnAuction(req: Request, res: Response) {
  const auction = await findAuction(String(req.params.id), req.user!)
  if (!auction) throw failure(404, 'Auction not found.')
  return res.json({ data: auction })
}

// Reads show the finished result even when no background timer runs. It never fails the request.
export async function settleFirst(_req: Request, _res: Response, next: NextFunction) {
  await settleAuctions()
  next()
}

export async function showAuctionResult(req: Request, res: Response) {
  const result = await findAuctionResult(String(req.params.id), req.user!)
  if (!result) throw failure(404, 'Auction result not found.')
  return res.set('Cache-Control', 'private, no-store').json({ data: result })
}

export async function showBiddingRestriction(req: Request, res: Response) {
  return res.json({ data: { restrictedUntil: await restrictedUntil(prisma, req.user!.id, new Date()) } })
}

export async function answerResult(req: Request, res: Response) {
  await respondToDeal(String(req.params.id), req.user!.id, dealResponseInput.parse(req.body))
  return showAuctionResult(req, res)
}

export async function finishDeal(req: Request, res: Response) {
  await completeDeal(String(req.params.id), req.user!.id)
  return showAuctionResult(req, res)
}

export async function submitWinnerReport(req: Request, res: Response) {
  const input = winnerReportInput.parse(req.body)
  const evidence = await prepareEvidence(Array.isArray(req.files) ? req.files : [])
  return res.status(201).json({ data: await reportWinner(String(req.params.id), req.user!.id, input, evidence) })
}

export async function showEvidence(req: Request, res: Response) {
  const image = await findEvidence(String(req.params.reportId), String(req.params.evidenceId), req.user!)
  return res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' }).type('image/webp').send(image)
}

export async function listReports(req: Request, res: Response) {
  const { status, page } = reportListInput.parse(req.query)
  return res.set('Cache-Control', 'private, no-store').json(await listWinnerReports(status, page))
}

export async function showReport(req: Request, res: Response) {
  const report = await findWinnerReport(String(req.params.reportId))
  if (!report) throw failure(404, 'Report not found.')
  return res.set('Cache-Control', 'private, no-store').json({ data: report })
}

export async function showReportChat(req: Request, res: Response) {
  const { before } = reportChatInput.parse(req.query)
  return res.set('Cache-Control', 'private, no-store').json({ data: await readReportChat(String(req.params.reportId), req.user!.id, before) })
}

export async function playReportVoice(req: Request, res: Response) {
  const wav = await readReportVoice(String(req.params.reportId), String(req.params.messageId), req.user!.id)
  return res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(wav)
}

export async function decideOnReport(req: Request, res: Response) {
  await decideReport(String(req.params.reportId), req.user!.id, reportDecisionInput.parse(req.body))
  return showReport(req, res)
}

export async function showCancellations(req: Request, res: Response) {
  const data = await findCancellations(String(req.params.id), req.user!)
  if (!data) throw failure(404, 'Auction not found.')
  return res.set('Cache-Control', 'private, no-store').json({ data })
}

export async function requestCancellation(req: Request, res: Response) {
  const { reason } = cancellationInput.parse(req.body)
  return res.status(201).json({ data: await cancelWithBids(String(req.params.id), req.user!, reason) })
}

export async function listCancellationRequests(req: Request, res: Response) {
  const { status, page } = cancellationListInput.parse(req.query)
  return res.set('Cache-Control', 'private, no-store').json(await listCancellations(status, page))
}

export async function decideOnCancellation(req: Request, res: Response) {
  const input = cancellationDecisionInput.parse(req.body)
  return res.json({ data: await decideCancellation(String(req.params.cancellationId), req.user!.id, input) })
}
