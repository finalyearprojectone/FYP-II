import { apiRequest } from '@/lib/api'
export type Mode = 'login' | 'register' | 'forgot-password' | 'reset-password'
export type Flow = { flowId: string; purpose: 'SIGNUP' | 'RECOVERY' }
export function submitAuth<T = unknown>(
  action: Mode | 'verify' | 'resend' | 'email-availability',
  input: object,
  signal?: AbortSignal,
) {
  return apiRequest<{ data: T }>('/auth/' + action, { method: 'POST', body: JSON.stringify(input), signal })
}
