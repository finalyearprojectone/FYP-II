import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AssistantApp } from '@/modules/laiba/components/assistant/assistant-app'

export const metadata: Metadata = {
  title: 'Foundry AI Assistant — Foundry',
  description: 'Chat with the Foundry AI Assistant to shape project ideas, find approved projects and learn how Foundry works.',
}

// The selected conversation lives in the URL (?c=…), read with useSearchParams, which needs a Suspense boundary.
export default function AssistantPage() {
  return (
    <Suspense
      fallback={
        <main className="subpage">
          <div className="shell" role="status">
            Loading the assistant…
          </div>
        </main>
      }
    >
      <AssistantApp />
    </Suspense>
  )
}
