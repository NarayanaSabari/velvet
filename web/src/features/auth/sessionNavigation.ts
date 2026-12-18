import type { QueryClient } from '@tanstack/react-query'

export const navigateTo = (to: string) => window.location.assign(to)

/** Only a device code may survive email sign-in as a consent destination. */
export function cliReturnTo(value?: string): string | undefined {
  if (!value) return undefined
  const match = /^\/cli\/approve\?code=([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4})$/i.exec(value)
  return match ? `/cli/approve?code=${match[1]!.toUpperCase()}` : undefined
}

const CANONICAL_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const CANONICAL_UUID_PATTERN = new RegExp(`^${CANONICAL_UUID}$`)
const MCP_RETURN_PATTERN = new RegExp(`^/mcp/approve\\?request=(${CANONICAL_UUID})$`)

/** A canonical lowercase UUID, as the server writes request identifiers. */
export function canonicalUuid(value?: string | null): string | undefined {
  return value && CANONICAL_UUID_PATTERN.test(value) ? value : undefined
}

/** Only a canonical MCP request id may survive email sign-in as a consent destination. */
export function mcpReturnTo(value?: string): string | undefined {
  if (!value) return undefined
  const match = MCP_RETURN_PATTERN.exec(value)
  return match ? `/mcp/approve?request=${match[1]}` : undefined
}

/** Consent destinations allowed in a sign-in email link. */
export function consentReturnTo(value?: string): string | undefined {
  return cliReturnTo(value) ?? mcpReturnTo(value)
}

/** Only an HTTPS URL, or loopback HTTP for a local client, may be loaded as an OAuth redirect. */
export function safeOAuthRedirect(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point.
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname)) return null
    if (url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

/** Reject browser URL parsing tricks, including backslashes and control characters. */
export function safeSignInNext(value: string): string {
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point.
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\s\u0000-\u001f\u007f]/.test(value)) return '/'
  const url = new URL(value, window.location.origin)
  return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : '/'
}

/** Stop old requests before discarding data belonging to a previous identity or membership. */
export async function clearPrivateQueries(client: QueryClient) {
  await client.cancelQueries()
  await client.invalidateQueries({ refetchType: 'none' })
  client.clear()
}

/** Identity appears in members, authors, feeds and reports, including inactive pages. */
export async function refreshPrivateQueries(client: QueryClient) {
  await client.cancelQueries()
  client.removeQueries({ type: 'inactive' })
  await client.invalidateQueries()
}

export function fragmentToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get('token') ?? ''
}

export function clearFragment() {
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
}
