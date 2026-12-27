import type { Metadata } from 'next'
import '@/modules/laiba/components/auctions/auctions.css'
import { TermsPage } from '@/modules/laiba/pages'

export const metadata: Metadata = { title: 'Terms & Conditions — Foundry' }

export default function Page() {
  return <TermsPage />
}
