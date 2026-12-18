import { useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Card } from '@astryxdesign/core/Card'
import { Text } from '@astryxdesign/core/Text'

import { api, ApiError } from '../../lib/api'
import { Button } from '../../ui/Button'
import { ErrorNote } from '../../ui/ErrorNote'
import { PanelHeading } from '../../ui/PageHeader'
import { LoadingState } from '../../ui/QueryState'
import { PublicAuthPage } from './PublicAuthPage'
import { AccountBar } from './AccountBar'
import { SignIn } from './SignIn'
import { canonicalUuid, navigateTo, safeOAuthRedirect } from './sessionNavigation'
import { useSession } from './useSession'

interface McpApproval {
  workspace_name: string
  project_name: string
  project_key: string
  client_name: string
}

interface McpApprovalDecision {
  redirect_url?: unknown
}

function requestFromURL() {
  return canonicalUuid(new URLSearchParams(window.location.search).get('request'))
}

export function ApproveMCP({ navigate = navigateTo }: { navigate?: (to: string) => void } = {}) {
  const requestId = requestFromURL()
  if (!requestId) {
    return (
      <PublicAuthPage
        title="Request not recognised"
        lead="This connection link is missing or malformed. Start the connection again from your AI client."
      >
        {null}
      </PublicAuthPage>
    )
  }
  return <McpApprovalConsent requestId={requestId} navigate={navigate} />
}

function McpApprovalConsent({ requestId, navigate }: { requestId: string; navigate: (to: string) => void }) {
  const session = useSession()
  const [redirectError, setRedirectError] = useState<string | null>(null)
  const approval = useQuery({
    queryKey: ['mcp-approval', requestId],
    queryFn: () => api.get<McpApproval>(`/mcp/approvals/${encodeURIComponent(requestId)}`),
    enabled: session.isSignedIn,
    retry: false,
  })
  const decide = useMutation({
    mutationFn: (allow: boolean) => api.post<McpApprovalDecision>(`/mcp/approvals/${encodeURIComponent(requestId)}`, { allow }),
    onMutate: () => setRedirectError(null),
    onSuccess: (decision) => {
      const target = safeOAuthRedirect(decision?.redirect_url)
      if (!target) {
        setRedirectError('Velvet received an unsafe return address. Close this tab and start the connection again from your client.')
        return
      }
      navigate(target)
    },
  })

  const layout = (title: string, body: ReactNode, lead?: string) => (
    <PublicAuthPage
      title={title}
      expanded
      lead={lead}
      account={session.user ? <AccountBar user={session.user} /> : undefined}
    >
      <div className="max-w-[34rem] space-y-6">{body}</div>
    </PublicAuthPage>
  )

  if (session.isLoading) {
    return layout('Connect an AI agent', <LoadingState className="">Loading…</LoadingState>)
  }
  if (session.error) {
    return layout(
      'Connect an AI agent',
      <div className="space-y-4">
        <ErrorNote title="Could not load your session">{session.error.message}</ErrorNote>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>,
    )
  }
  if (!session.isSignedIn) {
    return (
      <SignIn
        returnTo={`/mcp/approve?request=${requestId}`}
        message="Sign in to review this connection request. Signing in does not approve it."
      />
    )
  }

  if (approval.isPending) {
    return layout('Connect an AI agent', <LoadingState className="">Checking the request…</LoadingState>)
  }
  if (approval.error) {
    const unavailable = approval.error instanceof ApiError && [404, 410].includes(approval.error.status)
    if (unavailable) {
      return layout(
        'Request no longer available',
        <ErrorNote title="This request is no longer available">
          It may have expired or already been used. Start the connection again from your AI client.
        </ErrorNote>,
      )
    }
    return layout(
      'Connect an AI agent',
      <div className="space-y-4">
        <ErrorNote title="Could not load this request">
          {approval.error.message} Try again, or start the connection again from your AI client.
        </ErrorNote>
        <Button onClick={() => void approval.refetch()}>Try again</Button>
      </div>,
    )
  }

  const data = approval.data
  if (decide.isSuccess) {
    if (redirectError) {
      return layout(
        'Could not return to your client',
        <ErrorNote title="Could not open your AI client">{redirectError}</ErrorNote>,
      )
    }
    const allowed = decide.variables === true
    return layout(
      allowed ? 'Connection allowed' : 'Request refused',
      <div role="status" className="space-y-3">
        <Text as="p" display="block">
          {allowed ? 'Access allowed.' : 'Request refused.'} Returning to {data.client_name}…
        </Text>
        <Text as="p" type="supporting" color="secondary" display="block">
          If your client does not open, return to it and try again.
        </Text>
      </div>,
    )
  }

  return layout(
    'Connect an AI agent',
    <div className="space-y-8">
      <section aria-labelledby="mcp-check-heading">
        <PanelHeading id="mcp-check-heading">1. Check the request</PanelHeading>
        <Card variant="muted" padding={5}>
          <Text as="p" weight="semibold" display="block">{data.client_name}</Text>
          <Text as="p" color="secondary" display="block" className="mt-1 [overflow-wrap:anywhere]">
            is asking to connect to {data.project_name} ({data.project_key}) in {data.workspace_name}.
          </Text>
        </Card>
        <Text as="p" weight="semibold" display="block" className="mt-3">
          Allow only if you started this connection in {data.client_name}.
        </Text>
      </section>

      <section aria-labelledby="mcp-allows-heading">
        <PanelHeading id="mcp-allows-heading">2. What allowing gives access to</PanelHeading>
        <ul className="list-disc space-y-1 pl-5">
          <li>Read and write tickets and work log entries in {data.project_name} only.</li>
          <li>Act as you, limited by your current role in {data.workspace_name}.</li>
        </ul>
        <ul className="mt-3 space-y-1">
          <li>
            <Text type="supporting" color="secondary">
              It cannot reach other projects or organisations. Revoke it later under Profile &gt; Agent config.
            </Text>
          </li>
        </ul>
      </section>

      <div className="space-y-3">
        {decide.error ? <ErrorNote>{decide.error.message}</ErrorNote> : null}
        <form
          className="flex flex-wrap gap-3"
          aria-label="Review MCP connection"
          onSubmit={(event) => {
            event.preventDefault()
            if (!decide.isPending) decide.mutate(true)
          }}
        >
          <Button className="min-h-12 px-5" variant="primary" type="submit" disabled={decide.isPending}>
            {decide.isPending && decide.variables === true ? 'Allowing…' : 'Allow access'}
          </Button>
          <Button
            className="min-h-12"
            type="button"
            disabled={decide.isPending}
            onClick={() => decide.mutate(false)}
          >
            {decide.isPending && decide.variables === false ? 'Refusing…' : 'Refuse'}
          </Button>
        </form>
        <Text as="p" type="supporting" color="secondary" display="block">
          Refusing returns to {data.client_name} without granting access.
        </Text>
      </div>
    </div>,
    'A client is asking for access to one project in Velvet. Check it is yours before allowing.',
  )
}
