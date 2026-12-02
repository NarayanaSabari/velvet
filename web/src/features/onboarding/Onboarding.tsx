import { LoadingState } from '../../ui/QueryState'
import { ErrorNote } from '../../ui/ErrorNote'
import { useId, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Card } from '@astryxdesign/core/Card'
import { Heading } from '../../ui/Heading'
import { Button as LinkButton } from '@astryxdesign/core/Button'
import { List, ListItem } from '@astryxdesign/core/List'
import { Step, Stepper } from '@astryxdesign/core/Stepper'
import { Text } from '@astryxdesign/core/Text'

import { api, ApiError } from '../../lib/api'
import type { Invitation, Membership } from '../../lib/types'
import { Button } from '../../ui/Button'
import { AccountBar } from '../auth/AccountBar'
import { PublicAuthPage } from '../auth/PublicAuthPage'
import { SignIn } from '../auth/SignIn'
import { navigateTo } from '../auth/sessionNavigation'
import { useSession } from '../auth/useSession'
import { LinkedRepositories } from './AgentSetup'
import { onboardingQuery, type OnboardingPayload } from './onboardingQuery'
import { RepoSetup } from './RepoSetup'
import { NavLink } from '../../app/nav'
import { OrganisationPreview } from '../orgs/OrganisationPreview'
import { TextField } from '../../ui/fields'

const STEPS = ['Organisation', 'Connect agent'] as const

/**
 * Takes a newly signed-in person from nothing to an agent that writes to their
 * work log: an organisation named after them, one API key shown once, and a
 * ready-to-paste config for their agent. Progress lives on the server, so a
 * refresh or a return visit resumes at the right step.
 */
export function Onboarding({ navigate = navigateTo }: { navigate?: (to: string) => void }) {
  const session = useSession()
  const client = useQueryClient()
  const onboarding = useQuery({ ...onboardingQuery, enabled: session.isSignedIn })
  // The organisation the agent will write to: the one just created, or the
  // person's first when they return after creating it.
  const [created, setCreated] = useState<Membership | null>(null)
  const workspace = created ?? session.memberships[0] ?? null

  const layout = (children: ReactNode, steps?: ReactNode) => (
    <PublicAuthPage
      title="Set up Velvet"
      expanded
      layout="rail"
      lead="Two steps to let your coding agent keep your work log."
      account={session.isSignedIn ? <AccountBar user={session.user} /> : undefined}
      art={steps}
    >
      <div className="space-y-6">{children}</div>
    </PublicAuthPage>
  )

  if (session.isLoading) return layout(<LoadingState className="">Loading…</LoadingState>)
  if (!session.isSignedIn) return <SignIn />
  if (onboarding.isPending) return layout(<LoadingState className="">Loading…</LoadingState>)
  if (onboarding.error || !onboarding.data) {
    return layout(<div className="space-y-3">
      <ErrorNote>Could not load your setup. Try again.</ErrorNote>
      <Button className="min-h-12" onClick={() => void onboarding.refetch()}>Try again</Button>
    </div>)
  }

  const { suggestion, base_url: baseUrl } = onboarding.data
  const step = !workspace ? 0 : 1

  // Progress sits in the rail beside the work, so the step being done leads the page.
  const steps = (
    <div data-testid="onboarding-steps" className="auth-rail-steps">
      <Stepper activeStep={step} label="Setup progress" orientation="vertical">
        {STEPS.map((label, index) => (
          <Step key={label} step={index} label={label} indicator="number" />
        ))}
      </Stepper>
    </div>
  )

  return layout(<>
    {step === 0 ? (
      <OrganisationStep
        suggestion={suggestion}
        onCreated={async (membership) => {
          setCreated(membership)
          await client.invalidateQueries({ queryKey: ['session'] })
          await client.invalidateQueries({ queryKey: onboardingQuery.queryKey })
        }}
        onAccepted={(membership) => navigate(`/w/${membership.workspace_slug}`)}
      />
    ) : null}

    {step === 1 && workspace ? <ConnectStep baseUrl={baseUrl} workspace={workspace} /> : null}

    {workspace ? (
      // Skipping ahead is a real choice, so it gets a button rather than a footnote link.
      <div className="onboarding-skip">
        <LinkButton href={`/w/${workspace.workspace_slug}`} size="lg" label="Go to your dashboard" />
        <div className="onboarding-skip-note">
          <Text as="p" type="supporting" color="secondary" display="block">Skip for now. You can connect more repositories later from Profile, under Agent config.</Text>
          {step === 1 ? (
            <Text as="p" type="supporting" color="secondary" display="block">
              Manage projects on the <NavLink to={`/w/${workspace.workspace_slug}/projects`} className="underline">Projects</NavLink> page.
            </Text>
          ) : null}
        </div>
      </div>
    ) : null}
  </>, steps)
}

function OrganisationStep({
  suggestion,
  onCreated,
  onAccepted,
}: {
  suggestion: OnboardingPayload['suggestion']
  onCreated: (membership: Membership) => void | Promise<void>
  onAccepted: (membership: Membership) => void
}) {
  const nameId = useId()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(suggestion.name)
  const [slug, setSlug] = useState(suggestion.slug)
  const [prefix, setPrefix] = useState(suggestion.issue_prefix)
  const invites = useQuery({
    queryKey: ['my-invites'],
    queryFn: () => api.get<{ invites: Invitation[] }>('/me/invites'),
  })
  const create = useMutation({
    mutationFn: () => api.post<Membership>('/me/onboarding/organisation', editing
      ? { name: name.trim(), slug: slug.trim(), issue_prefix: prefix.trim() }
      : {}),
    onSuccess: onCreated,
  })
  const accept = useMutation({
    mutationFn: (id: string) => api.post<Membership>(`/me/invites/${id}/accept`),
    onSuccess: onAccepted,
    onError: (error) => { if (error instanceof ApiError && error.status === 410) navigateTo('/expired') },
  })
  const pending = invites.data?.invites ?? []

  return (
    <section aria-labelledby={`${nameId}-heading`} className="space-y-4">
      <div>
        <Heading level={3} accessibilityLevel={2} id={`${nameId}-heading`}>Create your organisation</Heading>
        <Text as="p" color="secondary" display="block" className="mt-1">
          Your tickets and work log live here. It starts with your name, and you can rename it any time.
        </Text>
      </div>

      {pending.length > 0 ? (
        <Card padding={5}>
          <Heading level={4} accessibilityLevel={3}>You have been invited</Heading>
          <div className="mt-2">
            <List hasDividers density="balanced" edge="flush" aria-label="Invitations">
              {pending.map((invite) => (
                <ListItem
                  key={invite.id}
                  itemKey={invite.id}
                  label={(
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {invite.workspace_name} <Text color="secondary">({invite.role})</Text>
                    </span>
                  )}
                  endContent={(
                    <Button
                      className="shrink-0"
                      disabled={accept.isPending}
                      aria-label={`Accept ${invite.workspace_name} invitation`}
                      onClick={() => accept.mutate(invite.id)}
                    >
                      {accept.isPending && accept.variables === invite.id ? 'Accepting…' : 'Accept'}
                    </Button>
                  )}
                />
              ))}
            </List>
          </div>
          {accept.error ? <ErrorNote className="mt-2">{accept.error.message}</ErrorNote> : null}
          <Text as="p" type="supporting" color="secondary" display="block" className="mt-3">Or create your own organisation below.</Text>
        </Card>
      ) : null}

      {/* The same form-and-preview pair as the New organisation page. */}
      <form
        className="auth-org-grid"
        onSubmit={(event) => {
          event.preventDefault()
          if (!create.isPending) create.mutate()
        }}
      >
        <div className="auth-org-form space-y-5">
        {!editing ? (
          <div>
            <p className="poster-mono-label">Suggested from your name</p>
            <Text as="p" color="secondary" display="block" className="mt-2">Keep these, or change any of them first. The preview shows what you will get.</Text>
          </div>
        ) : (
          <div className="space-y-4">
            <TextField label="Organisation name" size="lg" required maxLength={80} value={name} onChange={setName} />
            <TextField
              label="Address"
              description="3 to 40 lowercase letters, digits or hyphens."
              // The same fixed start as on New organisation, so it reads as the full address.
              prefix="/w/"
              size="lg"
              mono
              required
              minLength={3}
              maxLength={40}
              pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
              value={slug}
              onChange={(value) => setSlug(value.toLowerCase())}
            />
            <TextField
              // Sized for 2 to 6 letters, as on New organisation; the hint keeps the full width.
              className="[&_.astryx-text-input]:max-w-[12rem]"
              label="Ticket prefix"
              description={`2 to 6 letters, used in ticket keys such as ${prefix || 'ACME'}-1.`}
              size="lg"
              mono
              required
              minLength={2}
              maxLength={6}
              pattern="[A-Z]{2,6}"
              value={prefix}
              onChange={(value) => setPrefix(value.toUpperCase())}
            />
          </div>
        )}

        {/* The choice in one row: create as shown, or change the values first. */}
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-12 px-4" variant="primary" type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create organisation'}
          </Button>
          {!editing ? <Button onClick={() => setEditing(true)}>Change these</Button> : null}
        </div>
        {create.error ? <ErrorNote>{create.error.message}</ErrorNote> : null}
        </div>
        <div data-testid={editing ? undefined : 'onboarding-org-preview'}>
          <OrganisationPreview
            name={editing ? name : suggestion.name}
            slug={editing ? slug : suggestion.slug}
            prefix={editing ? prefix : suggestion.issue_prefix}
            decorative={editing}
          />
        </div>
      </form>
    </section>
  )
}

function ConnectStep({ baseUrl, workspace }: { baseUrl: string; workspace: Membership }) {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div>
        <Heading level={3} accessibilityLevel={2} id={headingId}>Connect your coding agent</Heading>
        <p className="mt-1 text-grey-500 [overflow-wrap:anywhere]">
          {/* One line: the steps below carry the detail. */}
          <span className="font-medium text-ink">{workspace.workspace_name}</span> is ready. Link a repository so your agent can log its work. Its key never leaves your machine.
        </p>
      </div>
      {/* The connection status comes first, so progress shows without
          scrolling past the steps to find it. */}
      <LinkedRepositories slug={workspace.workspace_slug} workspaceName={workspace.workspace_name} />
      {/* This step's own heading already says what it is, so the setup does not repeat it. */}
      {/* The Projects pointer lives in the closing row here, beside the way out. */}
      <RepoSetup workspace={workspace} baseUrl={baseUrl} hasHeading={false} showProjectsLink={false} />
    </section>
  )
}
