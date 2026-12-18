import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

import { ApproveMCP } from './ApproveMCP'

const REQUEST_ID = '123e4567-e89b-12d3-a456-426614174000'
const membership = { id: 'm1', workspace_id: 'w1', workspace_slug: 'lab', workspace_name: 'Lab', issue_prefix: 'ENG', role: 'member' }
const user = { id: 'u1', email: 'person@example.com', name: '', github_id: null, github_login: null, avatar_url: '' }
const approval = {
  workspace_name: 'Lab',
  project_name: 'Velvet app',
  project_key: 'velvet',
  client_name: 'Claude Code',
}

function response(body: unknown, status = 200) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body } as Response)
}

function show(navigate = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApproveMCP navigate={navigate} />
    </QueryClientProvider>,
  )
  return navigate
}

beforeEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', `/mcp/approve?request=${REQUEST_ID}`)
})

it('rejects a missing or malformed request id without fetching', async () => {
  window.history.replaceState(null, '', '/mcp/approve?request=not-a-uuid')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)

  show()

  expect(await screen.findByRole('heading', { level: 1, name: 'Request not recognised' })).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

it('sends signed-out visitors through sign-in with only the canonical return route', async () => {
  const fetchMock = vi.fn().mockImplementation((url: string) => url === '/api/v1/me'
    ? response({ error: { code: 'unauthenticated', message: 'sign-in required' } }, 401)
    : response({}, 202))
  vi.stubGlobal('fetch', fetchMock)
  const userEventApi = userEvent.setup()

  show()

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to Velvet' })).toBeInTheDocument()
  expect(screen.getByText(/Signing in does not approve it/)).toBeInTheDocument()
  await userEventApi.type(screen.getByLabelText('Email'), 'person@example.com')
  fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
  await userEventApi.click(screen.getByRole('button', { name: 'Send sign-in link' }))

  expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/email', expect.objectContaining({
    body: JSON.stringify({ email: 'person@example.com', return_to: `/mcp/approve?request=${REQUEST_ID}` }),
  }))
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/mcp/approvals/'))).toBe(false)
})

it('shows the request and loads the validated redirect after allowing', async () => {
  const redirect = 'https://claude.ai/oauth/callback?code=abc&state=xyz'
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/v1/me') return response({ user, memberships: [membership] })
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && (!init?.method || init.method === 'GET')) return response(approval)
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && init?.method === 'POST') return response({ redirect_url: redirect })
    throw new Error(`unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const navigate = show()
  const userEventApi = userEvent.setup()

  expect(await screen.findByRole('heading', { level: 1, name: 'Connect an AI agent' })).toBeInTheDocument()
  expect(await screen.findByText(/is asking to connect to Velvet app \(velvet\) in Lab/)).toBeInTheDocument()
  expect(screen.getByText('Claude Code')).toBeInTheDocument()
  expect(screen.getByText(/Read and write tickets and work log entries in Velvet app only/)).toBeInTheDocument()

  await userEventApi.click(screen.getByRole('button', { name: 'Allow access' }))

  await waitFor(() => expect(navigate).toHaveBeenCalledWith(redirect))
  expect(fetchMock).toHaveBeenCalledWith(`/api/v1/mcp/approvals/${REQUEST_ID}`, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ allow: true }),
    credentials: 'same-origin',
  }))
})

it('returns the redirect after refusing without granting access', async () => {
  const redirect = 'https://claude.ai/oauth/callback?error=access_denied'
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/v1/me') return response({ user, memberships: [membership] })
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && (!init?.method || init.method === 'GET')) return response(approval)
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && init?.method === 'POST') return response({ redirect_url: redirect })
    throw new Error(`unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const navigate = show()
  const userEventApi = userEvent.setup()

  await screen.findByText(/is asking to connect to Velvet app/)
  await userEventApi.click(screen.getByRole('button', { name: 'Refuse' }))

  await waitFor(() => expect(navigate).toHaveBeenCalledWith(redirect))
  expect(fetchMock).toHaveBeenCalledWith(`/api/v1/mcp/approvals/${REQUEST_ID}`, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ allow: false }),
  }))
})

it.each([
  'javascript:alert(1)',
  'data:text/html,hi',
  '//evil.example/callback',
  '/relative/callback',
])('never loads an unsafe redirect URL %s', async (redirect) => {
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/v1/me') return response({ user, memberships: [membership] })
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && (!init?.method || init.method === 'GET')) return response(approval)
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && init?.method === 'POST') return response({ redirect_url: redirect })
    throw new Error(`unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const navigate = show()
  const userEventApi = userEvent.setup()

  await screen.findByText(/is asking to connect to Velvet app/)
  await userEventApi.click(screen.getByRole('button', { name: 'Allow access' }))

  expect(await screen.findByRole('heading', { level: 1, name: 'Could not return to your client' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('unsafe return address')
  expect(navigate).not.toHaveBeenCalled()
})

it.each([404, 410])('explains an unavailable request for HTTP %s', async (status) => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => url === '/api/v1/me'
    ? response({ user, memberships: [membership] })
    : response({ error: { message: 'gone' } }, status)))

  show()

  expect(await screen.findByRole('heading', { level: 1, name: 'Request no longer available' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('This request is no longer available')
  expect(screen.getByRole('alert')).toHaveTextContent('expired or already been used')
})

it('keeps consent visible when the decision request fails', async () => {
  let attempts = 0
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/v1/me') return response({ user, memberships: [membership] })
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && (!init?.method || init.method === 'GET')) return response(approval)
    if (url === `/api/v1/mcp/approvals/${REQUEST_ID}` && init?.method === 'POST') {
      attempts++
      return attempts === 1
        ? response({ error: { message: 'Try again later' } }, 503)
        : response({ redirect_url: 'https://claude.ai/oauth/callback' })
    }
    throw new Error(`unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const navigate = show()
  const userEventApi = userEvent.setup()

  await screen.findByText(/is asking to connect to Velvet app/)
  await userEventApi.click(screen.getByRole('button', { name: 'Allow access' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Try again later')
  expect(attempts).toBe(1)
  expect(screen.getByRole('button', { name: 'Allow access' })).toBeEnabled()

  await userEventApi.click(screen.getByRole('button', { name: 'Allow access' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('https://claude.ai/oauth/callback'))
  expect(attempts).toBe(2)
})
