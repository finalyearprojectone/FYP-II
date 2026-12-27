'use client'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import useSWR from 'swr'
import { PanelSkeleton } from '@/components/loading'
import { apiRequest } from '@/lib/api'
import { ExistingAuction } from '@/modules/ariba/components/existing-auction'
import type { Project } from '@/modules/ariba/types'
import { AuctionForm } from '../components/auctions/auction-form'
import { projectStatusLabel, saleLabel } from '../utils/auctions'
import '../components/auctions/auctions.css'

export default function NewAuctionPage() {
  return (
    <main className="subpage">
      <div className="shell">
        <Link href="/my-projects" className="back-link">
          ← My projects
        </Link>
        <Suspense fallback={<PanelSkeleton kind="form" />}>
          <NewAuction />
        </Suspense>
      </div>
    </main>
  )
}

function NewAuction() {
  const id = useSearchParams().get('project')
  const router = useRouter()
  const { data, error, isLoading, mutate } = useSWR(
    id ? ['auction-project', id] : null,
    () => apiRequest<{ data: Project }>(`/projects/${encodeURIComponent(id!)}/manage`).then((result) => result.data),
    { shouldRetryOnError: false },
  )
  if (isLoading) return <PanelSkeleton kind="form" />
  if (!id || error || !data)
    return (
      <p className="status-box" role="alert">
        This project could not be loaded. Open it from My projects while signed in as its owner.
      </p>
    )
  return (
    <>
      <span className="section-kicker">Set to auction</span>
      <h1>{data.title}</h1>
      {data.sale ? (
        <p className="status-box" role="alert">
          This project cannot be auctioned: {saleLabel[data.sale]}.
          {data.sale === 'DEAL_FAILED' && ' The buyer did not complete the last deal. Report the buyer on the auction page, so that an administrator can release your project.'}
        </p>
      ) : data.auction ? (
        <ExistingAuction project={data} mutate={mutate} />
      ) : data.status !== 'APPROVED' ? (
        <p className="status-box" role="alert">
          Only approved projects can be auctioned. This project is currently {projectStatusLabel(data.status).toLowerCase()}.
          {data.status === 'ARCHIVED' && ' Relist it from My projects first.'}
        </p>
      ) : (
        <>
          <p className="section-intro">
            Set a starting price and closing time. Buyers can bid until the auction closes, and the highest bid leads. If it
            ends without a winner, you can auction the project again.
          </p>
          <AuctionForm projectId={data.id} onCreated={(auctionId) => router.push('/auctions/' + encodeURIComponent(auctionId))} />
        </>
      )}
    </>
  )
}
