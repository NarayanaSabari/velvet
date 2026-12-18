import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LinkProvider } from '@astryxdesign/core/Link'

import { AppLink } from '../app/AppLink'
import { createAppRouter } from './router'
import { findPageStatus, pageAlert, queryPageAlert, queryPageStatus } from '../test-utils'

describe('public auth routes', () => {
  beforeEach(() => vi.unstubAllGlobals())

  it('shows check-email without requiring a session', async () => {
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }),
    } as Response))
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/check-email'] }))

    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: 'Check your email', level: 1 })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.queryByRole('link', { name: /sign in with github/i })).toBeNull()
  })
})

const first = { id: 'm1', workspace_id: 'w1', workspace_slug: 'first', workspace_name: 'First', issue_prefix: 'ONE', role: 'member' }
const last = { id: 'm2', workspace_id: 'w2', workspace_slug: 'last', workspace_name: 'Last', issue_prefix: 'TWO', role: 'viewer' }
function show(path: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  vi.stubGlobal('scrollTo', vi.fn())
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }), client)
  // As main.tsx mounts it: links inside Astryx components route through AppLink.
  render(<LinkProvider component={AppLink}><QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider></LinkProvider>)
  return router
}

it.each([
  ['/signin', 'Sign in to Velvet'], ['/expired', 'This link no longer works'], ['/signin/confirm', 'This link no longer works'], ['/invite', 'This link no longer works'],
])('renders public %s without fetching a session', async (path, heading) => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  show(path)
  expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(fetchMock).not.toHaveBeenCalled()
})

it.each([
  { memberships: [], last_workspace: null, path: '/onboarding' },
  { memberships: [first, last], last_workspace: last, path: '/w/last' },
  { memberships: [first], last_workspace: last, path: '/w/first' },
  { memberships: [first, last], last_workspace: { ...last, workspace_slug: 'stale', role: 'admin' }, path: '/w/last' },
])('lands at $path using current memberships', async ({ memberships, last_workspace, path }) => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({ ok: true, status: 200, json: async () => url === '/api/v1/me'
    ? { user: { id: 'u1', email: 'person@example.com', github_login: null, name: '', avatar_url: '' }, memberships, last_workspace }
    : { invites: [], my_issues: [], active_sprint: null, milestones: [], recent_activity: [], unread_mentions: 0 } } as Response)))
  const router = show('/')
  await waitFor(() => expect(router.state.location.pathname).toBe(path))
})

it('shows the public landing page to a signed-out root visitor', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }) } as Response))
  const router = show('/')

  await waitFor(() => expect(router.state.matches.every((match) => match.status === 'success')).toBe(true))
  expect(screen.getByRole('heading', { name: 'Know what you worked on last week.' })).toBeInTheDocument()
  expect(router.state.location.pathname).toBe('/')
})

it('protects the organisation creation page', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }) } as Response))
  show('/orgs/new')
  expect(await screen.findByRole('button', { name: 'Send sign-in link' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Organisation name')).not.toBeInTheDocument()
})

it('gives product routes a page-specific browser title', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({
    ok: true,
    status: 200,
    json: async () => url === '/api/v1/me'
      ? { user: { id: 'u1', email: 'person@example.com', github_login: null, name: '', avatar_url: '' }, memberships: [first], last_workspace: first }
      : { projects: [] },
  } as Response)))

  show('/w/first/projects')

  expect(await screen.findByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument()
  await waitFor(() => expect(document.title).toBe('Projects · Velvet'))
})

it('marks only the current page in the workspace navigation on a nested route', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({
    ok: true,
    status: 200,
    json: async () => url === '/api/v1/me'
      ? { user: { id: 'u1', email: 'person@example.com', github_login: null, name: '', avatar_url: '' }, memberships: [first], last_workspace: first }
      : { projects: [] },
  } as Response)))

  show('/w/first/projects')

  const navigation = await screen.findByRole('navigation', { name: 'Workspace navigation' })
  await waitFor(() => expect(within(navigation).getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page'))
  expect(within(navigation).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  expect(within(navigation).getAllByRole('link').filter((link) => link.hasAttribute('aria-current'))).toHaveLength(1)
})

describe('sign-in pages', () => {
  it.each([
    ['/signin', 'Sign in to Velvet', /No password needed/],
    ['/check-email', 'Check your email', /a link is on its way/],
    ['/expired', 'This link no longer works', /Each link works once/],
    ['/auth/recovery', 'GitHub was not connected', /session that expired/],
  ])('%s leads with its task and one line of help, without a session', async (path, heading, lead) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    show(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByText(lead)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('offers asking for another link as the fallback after sending one', async () => {
    vi.stubGlobal('fetch', vi.fn())
    show('/check-email')
    expect(await screen.findByRole('link', { name: 'Request another link' })).toHaveAttribute('href', '/signin')
  })
})

it('routes a signed-out MCP consent request to sign-in with the canonical return route', async () => {
  vi.stubGlobal('scrollTo', vi.fn())
  const requestId = '123e4567-e89b-12d3-a456-426614174000'
  window.history.replaceState(null, '', `/mcp/approve?request=${requestId}`)
  const fetchMock = vi.fn().mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }),
  } as Response)
  vi.stubGlobal('fetch', fetchMock)

  const router = show(`/mcp/approve?request=${requestId}`)

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to Velvet' })).toBeInTheDocument()
  expect(screen.getByText(/Sign in to review this connection request/)).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Workspace navigation' })).not.toBeInTheDocument()
  expect(router.state.location.pathname).toBe('/mcp/approve')
  expect(router.state.location.search).toEqual({ request: requestId })
})

describe('Administration pages', () => {
  const admin = { ...first, role: 'admin' }
  function adminApi() {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => {
        if (url === '/api/v1/me') return { user: { id: 'u1', email: 'person@example.com', github_login: null, name: 'Ada', avatar_url: '' }, memberships: [admin], last_workspace: admin }
        if (url.endsWith('/memberships')) return { memberships: [{ id: 'm1', workspace_id: 'w1', role: 'admin', user: { id: 'u1', email: 'person@example.com', name: 'Ada', github_login: null, avatar_url: '' } }] }
        if (url.endsWith('/invites')) return { invites: [] }
        if (url.endsWith('/repos')) return { repos: [] }
        if (url.endsWith('/projects')) return { projects: [] }
        if (url.endsWith('/github')) return { installation: null, status: 'disconnected', error: null }
        return {}
      },
    } as Response)))
  }

  it('opens the first page from the old /admin address', async () => {
    adminApi()
    const router = show('/w/first/admin')
    expect(await screen.findByRole('heading', { level: 1, name: 'General' })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/w/first/admin/general'))
  })

  it('gives each page its own address, heading, and title, and marks the current section', async () => {
    adminApi()
    const user = userEvent.setup()
    const router = show('/w/first/admin/general')
    const sections = await screen.findByRole('navigation', { name: 'Administration sections' })

    await user.click(within(sections).getByRole('link', { name: /Members/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/w/first/admin/members')
    expect(screen.queryByLabelText('Organisation name')).not.toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Members · Administration · Velvet'))
    expect(within(sections).getByRole('link', { name: /Members/ })).toHaveAttribute('aria-current', 'page')
    expect(within(sections).getByRole('link', { name: 'General' })).not.toHaveAttribute('aria-current')
  })

  it('opens the Danger zone on its own, without the other pages', async () => {
    adminApi()
    show('/w/first/admin/danger')
    expect(await screen.findByRole('heading', { level: 1, name: 'Danger zone' })).toBeInTheDocument()
    expect(screen.getByLabelText('Type first to confirm deletion')).toBeInTheDocument()
    expect(screen.queryByLabelText('Role for Ada')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Organisation name')).not.toBeInTheDocument()
  })

  it('shows not found for an Administration page that does not exist', async () => {
    adminApi()
    show('/w/first/admin/billing')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})

describe('Profile pages', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => {
        if (url === '/api/v1/me') return { user: { id: 'u1', email: 'person@example.com', github_login: 'ada', name: 'Ada', avatar_url: '' }, memberships: [first], last_workspace: first }
        if (url.endsWith('/tokens')) return init?.method === 'POST'
          ? { id: 't1', name: 'Test key', token: 'velvet_shown_once', created_at: new Date().toISOString(), last_used_at: null }
          : { tokens: [] }
        if (url.endsWith('/projects')) return { projects: [] }
        if (url.endsWith('/onboarding')) return { base_url: 'https://velvet.example.com', state: { agent_connected: false } }
        if (url.endsWith('/me/github')) return { identity: null }
        return {}
      },
    } as Response)))
  })

  it.each([
    ['', 'general', 'General'],
    ['/', 'general', 'General'],
    ['?linked=1', 'general', 'General'],
    ['#agent-config', 'agent-config', 'Agent config'],
    ['?linked=1#agent-config', 'agent-config', 'Agent config'],
  ])('preserves the old profile URL %s', async (suffix, page, heading) => {
    const router = show(`/w/first/settings/profile${suffix}`)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/w/first/settings/profile/${page}`)
    if (suffix.includes('linked=1')) expect(router.state.location.search).toEqual({ linked: 1 })
  })

  it.each([
    ['general', 'General'], ['github', 'GitHub'], ['agent-config', 'Agent config'], ['tokens', 'API tokens'],
  ])('opens %s directly with its own title and a single heading', async (page, heading) => {
    show(`/w/first/settings/profile/${page}`)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await waitFor(() => expect(document.title).toBe(`${heading} · Profile · Velvet`))
  })

  it('uses real links and browser back, discarding one-time keys and confirmations', async () => {
    const router = show('/w/first/settings/profile/tokens')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Token name'), 'Test key')
    await user.click(screen.getByRole('button', { name: 'Create token' }))
    expect(await screen.findByText('velvet_shown_once')).toBeVisible()
    const sections = screen.getByRole('navigation', { name: 'Profile sections' })
    await user.click(within(sections).getByRole('link', { name: 'GitHub' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'GitHub' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Profile sections' })).getByRole('link', { name: 'GitHub' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('button', { name: 'Unlink GitHub profile' }))
    expect(screen.getByRole('button', { name: 'Remove link' })).toBeInTheDocument()
    act(() => router.history.back())
    expect(await screen.findByRole('heading', { level: 1, name: 'API tokens' })).toBeInTheDocument()
    expect(screen.queryByText('velvet_shown_once')).not.toBeInTheDocument()
    act(() => router.history.forward())
    expect(await screen.findByRole('button', { name: 'Unlink GitHub profile' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove link' })).not.toBeInTheDocument()
  })

  it('rejects unknown sections', async () => {
    show('/w/first/settings/profile/billing')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('does not restore a pending token after leaving', async () => {
    const page = 'tokens'
    const originalFetch = globalThis.fetch
    let resolveCreation!: (value: Response) => void
    let created = false
    const token = { id: 'late', name: 'Late key', token: 'velvet_late_secret', created_at: new Date().toISOString(), last_used_at: null }
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/tokens') && init?.method === 'POST') return new Promise<Response>((resolve) => { resolveCreation = resolve })
      if (url.endsWith('/tokens') && created) return Promise.resolve({ ok: true, status: 200, json: async () => ({ tokens: [{ ...token, token: undefined }] }) } as Response)
      return originalFetch(url, init)
    })
    vi.stubGlobal('fetch', fetchMock)
    const router = show(`/w/first/settings/profile/${page}`)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Token name'), 'Late key')
    await user.click(screen.getByRole('button', { name: 'Create token' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Profile sections' })).getByRole('link', { name: 'General' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'General' })).toBeInTheDocument()
    await act(async () => {
      created = true
      resolveCreation({ ok: true, status: 201, json: async () => token } as Response)
    })
    act(() => router.history.back())
    expect(await screen.findByRole('heading', { level: 1, name: 'API tokens' })).toBeInTheDocument()
    expect(screen.queryByText('velvet_late_secret')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    expect(await screen.findByText('Late key')).toBeInTheDocument()
  })
})

it('refreshes a stale session and clears old identity projections before rendering the current account', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['session'], { user: { id: 'old', email: 'old@example.com', name: '', github_login: null, avatar_url: '' }, memberships: [first], last_workspace: first })
  client.setQueryData(['feed', 'first'], ['old account private data'])
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({ ok: true, status: 200, json: async () => url === '/api/v1/me'
    ? { user: { id: 'new', email: 'new@example.com', name: '', github_login: null, avatar_url: '' }, memberships: [last], last_workspace: last }
    : { my_issues: [], active_sprint: null, milestones: [], activity: [], unread_mentions: 0 } } as Response)))
  show('/', client)
  await userEvent.click(await screen.findByRole('button', { name: 'Open account menu' }))
  expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveAttribute('href', '/w/last/settings/profile')
  expect(client.getQueryData(['feed', 'first'])).toBeUndefined()
  expect(screen.getByText('new@example.com')).toBeInTheDocument()
})

it('keeps the public frame visible while the root session check is pending', async () => {
  let resolveSession!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveSession = resolve })))
  show('/')

  expect(await findPageStatus()).toHaveTextContent('Checking your session')
  expect(screen.getByRole('navigation', { name: 'Public navigation' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
  expect(document.title).toBe('Opening Velvet · Velvet')

  await act(async () => resolveSession({ ok: false, status: 401, json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }) } as Response))
  await waitFor(() => expect(queryPageStatus()).toBeNull())
})

it('retries a failed root session check and clears the route error', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { code: 'unavailable', message: 'internal service detail' } }) } as Response)
    .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: { code: 'unauthenticated', message: 'sign-in required' } }) } as Response)
  vi.stubGlobal('fetch', fetchMock)
  const router = show('/')

  expect(await screen.findByRole('heading', { name: 'Unable to open Velvet' })).toBeInTheDocument()
  expect(pageAlert()).toHaveTextContent('We could not check your session')
  expect(screen.queryByText('internal service detail')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

  await waitFor(() => expect(queryPageAlert()).toBeNull())
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(router.state.matches.every((match) => match.status === 'success' && !match.error)).toBe(true))
  expect(screen.getByRole('heading', { name: 'Know what you worked on last week.' })).toBeInTheDocument()
})

it('offers safe recovery links without fetching or replaying a GitHub callback', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  show('/auth/recovery')

  expect(await screen.findByRole('heading', { name: 'GitHub was not connected' })).toBeInTheDocument()
  expect(screen.getByText(/Start a new connection from your profile or organisation settings/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Return to Velvet' })).toHaveAttribute('href', '/')
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
  expect(fetchMock).not.toHaveBeenCalled()
  expect(document.title).toBe('GitHub was not connected · Velvet')
})

it.each(['/missing', '/signin/missing', '/orgs/missing', '/workspace', '/me/worklogs'])('shows a public not-found page at %s without requiring a session', async (path) => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  show(path)

  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
  expect(screen.queryByRole('button', { name: 'Send sign-in link' })).not.toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

it.each(['/w/first/missing', '/me/worklog/missing'])('preserves the product shell and not-found experience at %s', async (path) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({
    user: { id: 'u1', email: 'person@example.com', github_login: null, name: '', avatar_url: '' },
    memberships: [first], last_workspace: first,
  }) } as Response))
  show(path)

  expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Back to/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Open account menu' }))
  expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveAttribute('href', '/w/first/settings/profile')
  expect(screen.queryByRole('navigation', { name: 'Public navigation' })).not.toBeInTheDocument()
})

it('redirects a legacy not-invited link to email sign-in without fetching a session', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const router = show('/not-invited')

  expect(await screen.findByRole('button', { name: 'Send sign-in link' })).toBeInTheDocument()
  expect(router.state.location.pathname).toBe('/signin')
  expect(screen.getByLabelText('Email', { exact: true })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /sign in with github/i })).not.toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})
