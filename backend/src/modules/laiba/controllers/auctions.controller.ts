import type { Request, Response } from 'express'
import { findLiveAuctions } from '../services/auctions.service.js'

export async function listActiveAuctions(_req: Request, res: Response) {
  return res.json({ data: await findLiveAuctions() })
}
