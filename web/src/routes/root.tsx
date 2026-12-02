import { useEffect } from 'react'
import { Outlet, useNavigate, useParams, useRouterState, Link } from '@tanstack/react-router'
import { Button as LinkButton } from '@astryxdesign/core/Button'

import { Shell } from '../app/Shell'
import { NavLinkProvider, type NavLinkProps } from '../app/nav'
import { PublicAuthPage } from '../features/auth/PublicAuthPage'
import { SOURCE_URL } from '../features/landing/PublicPageLayout'
import { NotFoundState } from '../ui/QueryState'
import { productPageTitle } from './productTitle'

function RouterNavLink({ to, children, className, activeClassName: _activeClassName, attributes, ...linkProps }: NavLinkProps) {
  // NavLink owns the active state, including a section staying current on its
  // nested pages. The router spreads its own aria-current last, so it is only
  // allowed to match exactly: a prefix match marked the dashboard current on
  // every nested route, and NavLink's aria-current is then applied on top.
  return (
    <Link {...attributes} to={to} className={className} activeOptions={{ exact: true }} {...linkProps}>
      {children}
    </Link>
  )
}

function isProductPath(pathname: string) {
  return pathname === '/w' || pathname.startsWith('/w/')
    || pathname === '/me/worklog' || pathname.startsWith('/me/worklog/')
}

export function RootNotFound() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // Keep the existing product not-found content inside its workspace shell.
  if (isProductPath(pathname)) {
    const slug = /^\/w\/([^/]+)/.exec(pathname)?.[1]
    return (
      <NotFoundState
        title="Page not found"
        message="This page does not exist or the link is no longer available."
        backTo={slug ? `/w/${slug}` : '/'}
        backLabel={slug ? 'Back to the dashboard' : 'Back to your organisations'}
      />
    )
  }

  return (
    <PublicAuthPage
      title="Page not found"
      layout="notfound"
      kicker="Error 404"
      lead="This page does not exist or the link is no longer available."
      art={(
        // The missing page as a ticket nobody filed: the address they tried, and nowhere it belongs.
        <div className="auth-unfiled" aria-hidden="true">
          <div className="flex items-center justify-between"><code>404</code><span className="poster-mono-label">Not filed</span></div>
          <div>
            <h2>This page</h2>
            <dl>
              <dt>Address</dt><dd className="[overflow-wrap:anywhere]"><code>{pathname}</code></dd>
              <dt>Status</dt><dd>Never existed, or moved</dd>
              <dt>Project</dt><dd>None</dd>
            </dl>
          </div>
        </div>
      )}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <LinkButton variant="primary" size="lg" href="/" label="Go home" />
          <LinkButton size="lg" href="/signin" label="Sign in" />
        </div>
        <nav aria-label="Other places" className="auth-link-row poster-mono-label">
          <a href="/me/worklog">Your work log</a>
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">View source ↗</a>
        </nav>
      </div>
    </PublicAuthPage>
  )
}

export function RootLayout() {
  const params = useParams({ strict: false }) as { slug?: string }
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const navigate = useNavigate()
  const outsideShell = !isProductPath(pathname)

  useEffect(() => {
    if (!outsideShell) document.title = `${productPageTitle(pathname)} · Velvet`
  }, [outsideShell, pathname])

  return (
    <NavLinkProvider value={RouterNavLink}>
      {outsideShell ? (
        <Outlet />
      ) : (
        <Shell slug={params.slug} navigate={(to) => void navigate({ href: to })}>
          <Outlet />
        </Shell>
      )}
    </NavLinkProvider>
  )
}
