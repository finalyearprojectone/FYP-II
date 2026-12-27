import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { apiRequest } from '@/lib/api'

/** Opens the Foundry chat between the buyer and the seller of a deal about its project. */
export function useDealChat(projectId: string) {
  const router = useRouter()
  const [opening, setOpening] = useState(false)
  const [chatError, setChatError] = useState('')
  async function openChat(recipientId: string) {
    setOpening(true)
    setChatError('')
    try {
      const thread = await apiRequest<{ data: { id: string } }>('/conversations/start', {
        method: 'POST',
        body: JSON.stringify({ recipientId, projectId }),
      })
      router.push('/messages?thread=' + encodeURIComponent(thread.data.id))
    } catch (failure) {
      setChatError(failure instanceof Error ? failure.message : 'The conversation could not be opened.')
      setOpening(false)
    }
  }
  return { openChat, opening, chatError }
}
