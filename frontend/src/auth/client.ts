import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError, api } from '../lib/live'

export const sessionKey = ['auth', 'account'] as const
export const connector = z.enum(['CCS2', 'Type 2', 'CHAdeMO', 'GB/T'])
export const accountSchema = z.object({
  id: z.string().nullable().optional(),
  full_name: z.string(),
  email: z.string().nullable().optional(),
  role: z.enum(['driver', 'operator', 'admin']),
  operator: z.string().nullable().optional(),
  vehicle_model: z.string().nullable().optional(),
  vehicle_connector: connector.nullable().optional(),
})
export type Account = z.infer<typeof accountSchema>

export function useAccount() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async () => {
      try {
        return accountSchema.parse(await api('/auth/me'))
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }
    },
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: false,
  })
}

export function sendAccountRequest(path: string, body?: object, method = 'POST', signal?: AbortSignal) {
  return api('/auth' + path, {
    method, signal,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
}

export function dashboard(role: Account['role']) {
  if (role === 'operator') return '/operator'
  if (role === 'admin') return '/admin'
  return '/dashboard'
}

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Connection interrupted. Please try again.'
}
