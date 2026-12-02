import { Text } from '@astryxdesign/core/Text'

import { PublicAuthPage } from './PublicAuthPage'
import { EmailLinkForm } from './SignIn'
import { rememberedEmail } from './rememberedEmail'

export function Expired() {
  // The address the last link went to from this browser, so a new one is a click.
  const email = rememberedEmail()
  return (
    <PublicAuthPage
      layout="stamp"
      title="This link no longer works"
      lead="Each link works once. Ask for a fresh one below."
      art={(
        <ul className="auth-reasons" aria-label="Why a link stops working">
          <li><b>01</b>It expired. Links last 15 minutes.</li>
          <li><b>02</b>It was already used.</li>
          <li><b>03</b>It is incomplete, often cut off when copied.</li>
        </ul>
      )}
    >
      <EmailLinkForm
        initialEmail={email}
        submitLabel="Request a new sign-in link"
        note={email ? 'Filled in from your last sign-in on this browser.' : 'The new link works once and expires in 15 minutes.'}
      />
      <Text as="p" type="supporting" color="secondary" display="block" className="mt-4">
        Was it an invitation? Ask an admin of that organisation to send it again.
      </Text>
    </PublicAuthPage>
  )
}
