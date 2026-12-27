import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { apiRequest } from '@/lib/api'
import type { AuctionDetail, CancellationState } from '../types/auctions'
import { effectiveAuctionStatus, type SellerAuction } from '../utils/auctions'

const LIVE_REFRESH = 5000

export type LiveDetail = AuctionDetail & { clockOffset: number }

/**
 * One auction, kept current while it is on screen. The '/auctions' key is also refreshed at once by the existing
 * notification stream (new bids for the seller, outbid alerts for bidders); polling covers every other viewer.
 * SWR stops polling when the component unmounts or the tab is hidden.
 */
export function useAuction(id: string | undefined) {
  return useSWR<LiveDetail>(
    id ? ['/auctions', id] : null,
    async () => {
      const { data } = await apiRequest<{ data: AuctionDetail }>('/auctions/' + encodeURIComponent(id!))
      return { ...data, clockOffset: Date.parse(data.serverTime) - Date.now() }
    },
    {
      refreshInterval: (auction) =>
        auction && effectiveAuctionStatus(auction, Date.now() + auction.clockOffset) === 'ACTIVE' ? LIVE_REFRESH
        // Closing takes a moment, so keep checking until the result is known.
        : auction?.outcome === 'PENDING_RESULT' ? LIVE_REFRESH : 0,
    },
  )
}

/** The current time, corrected to the server clock and updated every second. */
export function useNow(clockOffset = 0) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return now + clockOffset
}

/** The end of the signed-in buyer's bidding restriction, if one is active. */
export function useBidRestriction(userId: string | undefined) {
  return useSWR(userId ? ['/auctions', 'restriction', userId] : null, () =>
    apiRequest<{ data: { restrictedUntil: string | null } }>('/auctions/restriction').then((result) => result.data.restrictedUntil),
  ).data
}

/** Bid count and cancellation requests of one auction, for its seller and administrators. */
export function useCancellation(id: string | undefined) {
  return useSWR(id ? ['/auctions', id, 'cancellation'] : null, () =>
    apiRequest<{ data: CancellationState }>(`/auctions/${encodeURIComponent(id!)}/cancellation`).then((result) => result.data),
  )
}

// Every card shares this key, so a whole My Projects page makes one request.
export function useSellerAuctions(userId: string | undefined) {
  return useSWR(userId ? ['/auctions', 'selling', userId] : null, () =>
    apiRequest<{ data: SellerAuction[] }>('/auctions/selling').then((result) => result.data),
  )
}
