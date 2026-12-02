import { ErrorNote } from '../../ui/ErrorNote'
import { useRouter } from '@tanstack/react-router'
import { Button as LinkButton } from '@astryxdesign/core/Button'
import { Text } from '@astryxdesign/core/Text'

import { Button } from '../../ui/Button'
import { PublicAuthPage } from './PublicAuthPage'

export function PublicSessionPending() {
  return (
    <PublicAuthPage title="Opening Velvet">
      <div className="space-y-4">
        <Text as="p" display="block" role="status">Checking your session…</Text>
        <LinkButton href="/signin" label="Sign in" />
      </div>
    </PublicAuthPage>
  )
}

export function PublicSessionError() {
  const router = useRouter()

  return (
    <PublicAuthPage title="Unable to open Velvet">
      <div className="space-y-4">
        <ErrorNote>We could not check your session. Try again, or go to sign in.</ErrorNote>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void router.invalidate()}>Try again</Button>
          <LinkButton href="/signin" label="Sign in" />
        </div>
      </div>
    </PublicAuthPage>
  )
}

export function PublicRecovery() {
  return (
    <PublicAuthPage
      layout="terminal"
      title="GitHub was not connected"
      lead="Something interrupted the connection, most often a session that expired along the way."
      art={(
        <ol className="space-y-3" aria-label="What to do">
          <li><span className="is-prompt">1 →</span> Sign in again if you were signed out.</li>
          <li><span className="is-prompt">2 →</span> Start a new connection from your profile or organisation settings. <span className="is-quiet">The old link will not work.</span></li>
        </ol>
      )}
    >
      <div className="flex flex-wrap gap-2">
        <LinkButton variant="primary" size="lg" href="/" label="Return to Velvet" />
        <LinkButton size="lg" href="/signin" label="Sign in" />
      </div>
    </PublicAuthPage>
  )
}
