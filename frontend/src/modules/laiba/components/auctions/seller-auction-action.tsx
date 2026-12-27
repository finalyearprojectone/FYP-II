'use client'
import Link from 'next/link'
import type { useSellerAuctions } from '../../hooks/use-auction'
import { canUnlist, isReleased, sellerAction, type SaleState, type SellerAction } from '../../utils/auctions'
import { NormalListing, ProjectListing } from './released-project'
import './auctions.css'

export function SellerActionView({ action }: { action: SellerAction }) {
  return action.kind === 'link' ? (
    <>
      <Link className="link-arrow seller-auction" data-live={action.live} href={action.href}>
        {action.label}
      </Link>
      {action.note && <small className="muted-copy seller-auction-note">{action.note}</small>}
    </>
  ) : (
    <small className="muted-copy seller-auction-note">{action.label}</small>
  )
}

/** "Set to Auction", or the current auction state, beside View and Edit on a My Projects card. */
export function SellerAuctionAction({ project, data, error }: Pick<ReturnType<typeof useSellerAuctions>, 'data' | 'error'> & { project: { id: string; title: string; status: string; sale?: SaleState | null; owner: { id: string } } }) {
  if (error) return <small className="muted-copy seller-auction-note">Auction status unavailable</small>
  if (!data) return null
  const auction = data.find((item) => item.projectId === project.id)
  const released = !project.sale && isReleased(auction) ? auction : undefined
  return (
    <>
      <SellerActionView action={sellerAction(project, auction)} />
      {released && (
        <small className="muted-copy seller-auction-note">
          {released.outcome === 'DECLINED' ? 'Buyer declined your winning bid. '
            : released.outcome === 'RESPONSE_EXPIRED' ? 'The buyer did not respond in time, so their winning bid expired. ' : 'The last deal was not completed and your project was released. '}
          <Link className="link-button" href={'/auctions/' + encodeURIComponent(released.id)}>View result</Link>
        </small>
      )}
      {released && project.status === 'APPROVED' && <NormalListing className="link-button" projectId={project.id} since={released.normalSince} />}
      {(project.status === 'ARCHIVED' || canUnlist(project, auction)) && <ProjectListing project={project} explain={!released || project.status === 'ARCHIVED'} />}
    </>
  )
}
