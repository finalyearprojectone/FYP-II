'use client'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { Avatar } from '@/components/avatar'
import { PanelSkeleton } from '@/components/loading'
import { useViewer } from '@/modules/ariba/components/management'
import { AuctionStatusTag, Countdown } from '../components/auctions/auction-figures'
import { AuctionCancellation } from '../components/auctions/auction-cancellation'
import { AuctionResultPanel, PublicOutcome } from '../components/auctions/auction-result'
import { BidHistory } from '../components/auctions/bid-history'
import { BidPanel } from '../components/auctions/bid-panel'
import { CommitmentText, CommunicationPolicy } from '../components/auctions/terms-text'
import { useAuction } from '../hooks/use-auction'
import { bidCountLabel, canOpenProject, effectiveAuctionStatus, formatDateTime, formatPkr } from '../utils/auctions'
import '../components/auctions/auctions.css'

export default function AuctionDetailPage() {
  const { id } = useParams<{ id: string }>()
  const viewer = useViewer()
  const { data: auction, error, isLoading, mutate } = useAuction(id)
  const status = auction && effectiveAuctionStatus(auction, Date.now() + auction.clockOffset)
  const closed = status === 'ENDED' || status === 'CANCELLED'
  // The seller and the winner have their own panel, which says the same and what to do next.
  const party = !!auction?.winner && [auction.winner.id, auction.project.owner.id].includes(viewer.user?.id ?? '')
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/auctions" className="back-link">
          ← All auctions
        </Link>
        {isLoading && <PanelSkeleton kind="project" />}
        {error && (
          <p className="status-box" role="alert">
            {auction ? 'Live updates are interrupted. Retrying…' : 'This auction could not be loaded.'}{' '}
            <button className="link-button" onClick={() => mutate()}>Retry now</button>
          </p>
        )}
        {auction && status && (
          <>
            <AuctionStatusTag status={status} />
            <h1>{auction.project.title}</h1>
            {auction.project.summary && <p className="section-intro">{auction.project.summary}</p>}
            {closed && status !== 'CANCELLED' && <AuctionResultPanel auction={auction} viewer={viewer.user} onChanged={() => mutate()} />}
            <div className="detail-grid auction-layout">
              <article className="detail-main">
                {auction.project.coverUrl && (
                  <img
                    className="detail-cover"
                    src={auction.project.coverUrl}
                    alt={`${auction.project.title} project preview`}
                    referrerPolicy="no-referrer"
                  />
                )}
                <BidHistory bids={auction.bids} viewerId={viewer.user?.id} closed={closed} />
              </article>
              <aside className="detail-aside auction-side">
                <p className="auction-price" aria-live="polite">
                  <span className="muted-copy">
                    {auction.highestBid === null ? 'Starting price' : closed ? 'Final highest bid' : 'Current highest bid'}
                  </span>
                  <strong>{formatPkr(auction.highestBid ?? auction.startingBid)}</strong>
                  <span className="muted-copy">
                    {bidCountLabel(auction.bidCount)}
                    {auction.highestBid !== null && ` · Started at ${formatPkr(auction.startingBid)}`}
                  </span>
                </p>
                {status === 'CANCELLED' ? (
                  <p className="muted-copy">The auction was cancelled. No bids are being accepted.</p>
                ) : closed ? (
                  <>
                    <p className="muted-copy">Bidding closed on {formatDateTime(auction.endsAt)}.</p>
                    {!party && <PublicOutcome auction={auction} />}
                  </>
                ) : (
                  <>
                    <Countdown endsAt={auction.endsAt} clockOffset={auction.clockOffset} onEnd={() => void mutate()} />
                    <BidPanel auction={auction} active={status === 'ACTIVE'} viewer={viewer} onSettled={() => mutate()} />
                  </>
                )}
                {status !== 'ENDED' && viewer.user && (viewer.user.role === 'ADMIN' || viewer.user.id === auction.project.owner.id) && (
                  <AuctionCancellation auctionId={auction.id} admin={viewer.user.role === 'ADMIN'} active={!closed} onChanged={() => mutate()} />
                )}
                <details className="auction-rules">
                  <summary>Bidding rules</summary>
                  <div className="commitment-text">
                    <CommitmentText />
                    <CommunicationPolicy />
                    <p><Link href="/terms">Read the full Terms &amp; Conditions</Link></p>
                  </div>
                </details>
                <p className="person">
                  <Avatar user={auction.project.owner} />
                  Seller: {auction.project.owner.name}
                </p>
                {canOpenProject(auction, viewer.user) && (
                  <Link className="link-arrow" href={'/projects/' + encodeURIComponent(auction.project.id) + (auction.project.listed === false ? '?mine=1' : '')}>
                    View project details →
                  </Link>
                )}
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
