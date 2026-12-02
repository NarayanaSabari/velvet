import { Button } from '@astryxdesign/core/Button'
import { Text } from '@astryxdesign/core/Text'

import { PublicAuthPage } from './PublicAuthPage'
import { rememberedEmail } from './rememberedEmail'

const STEPS = [
  ['Open the email', 'Its subject is “Your sign-in link”.'],
  ['Choose Sign in', 'The link works once and expires in 15 minutes.'],
  ['Nothing yet?', 'After a minute, look in your spam folder.'],
] as const

export function CheckEmail() {
  const email = rememberedEmail()
  return (
    <PublicAuthPage
      layout="inbox"
      title="Check your email"
      // The address sits with a way to fix it, so a typo is caught before anyone waits.
      kicker={email ? <>Link sent to {email}<a href="/signin" className="auth-kicker-change" aria-label="Use a different email">Change</a></> : undefined}
      lead={email
        ? 'Open it and choose Sign in.'
        : 'If that address can sign in, a link is on its way. Open it and choose Sign in.'}
      art={<>
        <Button href="https://mail.google.com" target="_blank" rel="noreferrer" size="lg" label="Open Gmail ↗" />
        <Button href="https://outlook.live.com/mail/" target="_blank" rel="noreferrer" size="lg" label="Open Outlook ↗" />
      </>}
    >
      <ol className="auth-steps">
        {STEPS.map(([title, body], index) => (
          <li key={title}>
            <span aria-hidden="true">{index + 1}</span>
            <div>
              <p className="auth-step-title">{title}</p>
              <Text as="p" color="secondary" display="block">{body}</Text>
            </div>
          </li>
        ))}
      </ol>
      {/* Asking again is the fallback, not the next step, so it is a quiet line
          rather than a second primary button competing with the inbox. */}
      <p className="auth-resend">
        {email ? 'Nothing arrived?' : 'Nothing arrived, or wrong address?'} <a href="/signin">Request another link</a>
      </p>
    </PublicAuthPage>
  )
}
