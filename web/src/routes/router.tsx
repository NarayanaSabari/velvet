import {
  lazyRouteComponent,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router'

import type { QueryClient } from '@tanstack/react-query'
import { queryClient } from '../lib/query'
import { SignIn } from '../features/auth/SignIn'
import { ConfirmSignIn } from '../features/auth/ConfirmSignIn'
import { CheckEmail } from '../features/auth/CheckEmail'
import { Expired } from '../features/auth/Expired'
import { Invite } from '../features/auth/Invite'
import { landingWorkspace, sessionQueryOptions } from '../features/auth/useSession'
import { NewOrganisation } from '../features/orgs/NewOrganisation'
import { Onboarding } from '../features/onboarding/Onboarding'
import { PROFILE_PAGES } from '../features/profile/profilePages'
import { LandingPage } from '../features/landing/LandingPage'
import { RootLayout, RootNotFound } from './root'
import { PublicRecovery, PublicSessionPending, PublicSessionError } from '../features/auth/PublicRecovery'
import { ApproveCLI } from '../features/auth/ApproveCLI'
import { ApproveMCP } from '../features/auth/ApproveMCP'
import { ADMIN_PAGE_IDS, type AdminPageId } from '../features/admin/adminPages'
import { LoadingState } from '../ui/QueryState'

const ProfileRoute = lazyRouteComponent(() => import('../features/profile/Profile'), 'ProfileRoute')
const Dashboard = lazyRouteComponent(() => import('../features/dashboard/Dashboard'), 'Dashboard')
const TeamFeed = lazyRouteComponent(() => import('../features/feed/TeamFeed'), 'TeamFeed')
const SprintList = lazyRouteComponent(() => import('../features/sprints/SprintList'), 'SprintList')
const SprintBoard = lazyRouteComponent(() => import('../features/sprints/SprintBoard'), 'SprintBoard')
const MilestonePage = lazyRouteComponent(() => import('../features/milestones/MilestonePage'), 'MilestonePage')
const IssuesPage = lazyRouteComponent(() => import('../features/issues/IssuesPage'), 'IssuesPage')
const ProjectsPage = lazyRouteComponent(() => import('../features/projects/ProjectsPage'), 'ProjectsPage')
const Recap = lazyRouteComponent(() => import('../features/recap/Recap'), 'Recap')
const IssuePage = lazyRouteComponent(() => import('../features/issues/IssuePage'), 'IssuePage')
const UnlinkedPRs = lazyRouteComponent(() => import('../features/evidence/UnlinkedPRs'), 'UnlinkedPRs')
const Reports = lazyRouteComponent(() => import('../features/reports/Reports'), 'Reports')
const Admin = lazyRouteComponent(() => import('../features/admin/Admin'), 'Admin')
const Mentions = lazyRouteComponent(() => import('../features/mentions/Mentions'), 'Mentions')

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: RootLayout, notFoundComponent: RootNotFound })

// Signed-in callers should get back to work immediately. Signed-out callers
// stay at the public root so they can understand the product before signing in.
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.fetchQuery({ ...sessionQueryOptions(context.queryClient), staleTime: 0 })
    if (!session) return
    const workspace = landingWorkspace(session)
    // `href` rather than a typed `to`: the route tree is still being built
    // here, so its literal paths are not yet known to the type checker.
    throw redirect({ href: workspace ? `/w/${workspace.workspace_slug}` : '/onboarding' })
  },
  component: LandingPage,
  pendingComponent: PublicSessionPending,
  pendingMs: 0,
  pendingMinMs: 0,
  errorComponent: PublicSessionError,
})

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug',
  component: function DashboardRoute() {
    const { slug } = dashboardRoute.useParams()
    return <Dashboard slug={slug} />
  },
})

const feedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/feed',
  component: function FeedRoute() {
    const { slug } = feedRoute.useParams()
    return <TeamFeed slug={slug} />
  },
})

const sprintsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/sprints',
  component: function SprintsRoute() {
    const { slug } = sprintsRoute.useParams()
    return <SprintList slug={slug} />
  },
})

const sprintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/sprints/$sprintId',
  component: function SprintRoute() {
    const { slug, sprintId } = sprintRoute.useParams()
    return <SprintBoard slug={slug} sprintId={sprintId} />
  },
})

const milestoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/milestones/$milestoneId',
  component: function MilestoneRoute() {
    const { slug, milestoneId } = milestoneRoute.useParams()
    return <MilestonePage slug={slug} milestoneId={milestoneId} />
  },
})

const issueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/issues/$issueKey',
  component: function IssueRoute() {
    const { slug, issueKey } = issueRoute.useParams()
    return <IssuePage slug={slug} issueKey={issueKey} />
  },
})

const issuesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/issues',
  component: function IssuesRoute() {
    const { slug } = issuesRoute.useParams()
    return <IssuesPage key={slug} slug={slug} />
  },
})

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/projects',
  component: function ProjectsRoute() {
    const { slug } = projectsRoute.useParams()
    return <ProjectsPage slug={slug} />
  },
})

// Outside /w/$slug on purpose: the work log spans every organisation, so
// scoping it to one would answer a smaller question than the one people ask.
const recapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/me/worklog',
  component: Recap,
})

const reportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/reports',
  component: function ReportsRoute() {
    const { slug } = reportsRoute.useParams()
    return <Reports slug={slug} />
  },
})

const unlinkedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/unlinked',
  component: function UnlinkedRoute() {
    const { slug } = unlinkedRoute.useParams()
    return <UnlinkedPRs slug={slug} />
  },
})

// Administration is a set of pages. The bare path opens the first one, so old
// links, bookmarks, and GitHub's return URL keep working.
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/admin',
  beforeLoad: ({ params }) => {
    throw redirect({ href: `/w/${params.slug}/admin/general`, replace: true })
  },
})

const adminPageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/admin/$page',
  beforeLoad: ({ params }) => {
    if (!ADMIN_PAGE_IDS.includes(params.page as AdminPageId)) throw notFound()
  },
  component: function AdminPageRoute() {
    const { slug, page } = adminPageRoute.useParams()
    // Keyed by page so a half-finished confirmation on one page never
    // carries over to the next.
    return <Admin key={page} slug={slug} page={page as AdminPageId} />
  },
})

const mentionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/mentions',
  component: function MentionsRoute() {
    const { slug } = mentionsRoute.useParams()
    return <Mentions slug={slug} />
  },
})

const profilePageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$slug/settings/profile/$page',
  beforeLoad: ({ params }) => {
    if (!PROFILE_PAGES.some((page) => page.id === params.page)) throw notFound()
  },
  component: ProfileRoute,
})

const routes = [
  indexRoute,
  dashboardRoute,
  feedRoute,
  sprintsRoute,
  sprintRoute,
  milestoneRoute,
  issuesRoute,
  issueRoute,
  projectsRoute,
  recapRoute,
  unlinkedRoute,
  mentionsRoute,
  adminRoute,
  adminPageRoute,
  reportsRoute,
  profilePageRoute,
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/not-invited',
    beforeLoad: () => { throw redirect({ href: '/signin', replace: true }) },
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/signin',
    component: () => <SignIn />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/signin/confirm',
    component: ConfirmSignIn,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/check-email',
    component: CheckEmail,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/expired',
    component: Expired,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/invite',
    component: Invite,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/auth/recovery',
    component: PublicRecovery,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/cli/approve',
    component: ApproveCLI,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/mcp/approve',
    component: () => <ApproveMCP />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/orgs/new',
    component: () => <NewOrganisation publicLayout />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/onboarding',
    component: () => <Onboarding />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/w/$slug/settings/profile',
    beforeLoad: ({ params, location }) => {
      const page = location.hash === 'agent-config' ? 'agent-config' : 'general'
      throw redirect({ href: `/w/${params.slug}/settings/profile/${page}${location.searchStr}`, replace: true })
    },
  }),
]

const routeTree = rootRoute.addChildren(routes)

export function createAppRouter(history?: RouterHistory, client = queryClient) {
  return createRouter({ routeTree, history, context: { queryClient: client }, defaultPendingComponent: LoadingState })
}

export const router = createAppRouter()

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
