import { LoadingState } from '../../ui/QueryState'
import { ErrorNote } from '../../ui/ErrorNote'
import { Text } from '@astryxdesign/core/Text'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { Button } from '../../ui/Button'
import { PublicAuthPage } from './PublicAuthPage'
import { navigateTo, consentReturnTo } from './sessionNavigation'
import { TextField } from '../../ui/fields'
import { rememberEmail } from './rememberedEmail'

/**
 * Asks for an email and sends a sign-in link to it. Sign-in and the expired
 * link page share it, so asking for a new link works the same in both places.
 * After an error the address stays in the field, so a retry is one click.
 */
export function EmailLinkForm({ initialEmail = '', submitLabel = 'Send sign-in link', returnTo, navigate = navigateTo, note }: {
  initialEmail?: string
  submitLabel?: string
  returnTo?: string
  navigate?: (to: string) => void
  /** The line under the button while nothing has gone wrong. */
  note?: string
}) {
  const [email, setEmail] = useState(initialEmail)
  const returnToPath = consentReturnTo(returnTo)
  const request = useMutation({
    mutationFn: () => api.post('/auth/email', { email: email.trim(), ...(returnToPath ? { return_to: returnToPath } : {}) }),
    onSuccess: () => {
      rememberEmail(email.trim())
      navigate('/check-email')
    },
  })
  return (
    <form aria-busy={request.isPending} className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      if (!request.isPending && email.trim()) request.mutate()
    }}>
      <TextField
        label="Email"
        name="email"
        size="lg"
        type="email"
        inputMode="email"
        autoComplete="email"
        literal
        placeholder="you@example.com"
        required
        disabled={request.isPending}
        value={email}
        onChange={setEmail}
      />
      {/* Live from the start, so it never reads as broken. An empty field is
          caught by the browser's own required-field check on submit. */}
      <Button className="min-h-12 w-full px-4" variant="primary" type="submit" disabled={request.isPending}>
        {request.isPending ? 'Sending…' : submitLabel}
      </Button>
      {request.isPending ? <LoadingState className="">Sending your sign-in link…</LoadingState> : null}
      {request.error
        ? <ErrorNote>{request.error.message}</ErrorNote>
        : <Text as="p" type="supporting" color="secondary" display="block">{note ?? 'The link works once and expires in 15 minutes.'}</Text>}
    </form>
  )
}

export function SignIn({ message, returnTo, navigate = navigateTo }: { message?: string; returnTo?: string; navigate?: (to: string) => void }) {
  return (
    <PublicAuthPage
      layout="split"
      title="Sign in to Velvet"
      // One line that says the whole deal, in place of three scattered hints.
      lead={message ?? 'Enter your email and we’ll send you a sign-in link. No password needed.'}
    >
      <EmailLinkForm
        returnTo={returnTo}
        navigate={navigate}
        note="The link works once and expires in 15 minutes. New to Velvet? The same link creates your account."
      />
    </PublicAuthPage>
  )
}
