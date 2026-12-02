import { useId, type ReactNode } from 'react'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'

import { PublicBrand, PublicPageLayout, SOURCE_URL } from '../landing/PublicPageLayout'

/**
 * How a public page arranges its task. Each page picks the one that fits what
 * it asks of the visitor:
 * - `card`: the task in a card beside the landing headline (the default).
 * - `split`: the task on cream beside an orange poster half (sign in).
 * - `inbox`: a giant title, with the next steps beside it (check your email).
 * - `handshake`: this browser and Velvet joined, then one action (confirm sign-in).
 * - `stamp`: a void stamp beside the way back (expired link).
 * - `ticket`: an admission ticket on cobalt (invitation).
 * - `terminal`: an interruption, in ink, with `art` as the terminal (recovery, session errors).
 * - `cli`: the device on the left (`art`), the request on the right (CLI and desktop approval).
 * - `banner`: a title band over a wide task (new organisation; the `expanded` default).
 * - `rail`: a black rail with the title and account beside the work (onboarding).
 * - `notfound`: the number as the picture (404).
 */
export type PublicLayout = 'card' | 'split' | 'inbox' | 'handshake' | 'stamp' | 'ticket' | 'terminal' | 'cli' | 'banner' | 'rail' | 'notfound'

export function PublicAuthPage({ title, children, expanded = false, lead, account, layout, art, kicker, notice }: {
  /** A strip across the top of the `banner` layout, for something to act on first, such as a pending invitation. */
  notice?: ReactNode
  title: string
  children: ReactNode
  /** A longer task. Without a `layout`, it takes the `banner` layout. */
  expanded?: boolean
  /** One line under the title saying what to do here. */
  lead?: ReactNode
  /** Who is signed in and the ways out, on the longer task layouts. */
  account?: ReactNode
  layout?: PublicLayout
  /** The layout's picture, where it takes one: the terminal or device beside the task, or extras under the title. */
  art?: ReactNode
  /** A small label above the title. It can carry a link, such as changing the address on Check email. */
  kicker?: ReactNode
}) {
  const headingId = useId()
  const chosen: PublicLayout = layout ?? (expanded ? 'banner' : 'card')
  // The poster layouts end their title in orange, as the landing headline does.
  const accentWords = chosen === 'inbox' ? 1 : chosen === 'terminal' ? 2 : 0
  const words = title.split(' ')
  const titleText = accentWords && words.length > accentWords
    ? <>{words.slice(0, -accentWords).join(' ')}{' '}<span className="auth-title-accent">{words.slice(-accentWords).join(' ')}</span></>
    : title

  const heading = (
    <>
      {kicker ? <p className="poster-mono-label auth-kicker">{kicker}</p> : null}
      <Heading level={1} id={headingId} className="auth-title">{titleText}</Heading>
      {lead ? <Text as="p" color="secondary" display="block" className="auth-lede">{lead}</Text> : null}
    </>
  )
  const body = <div className="auth-body">{children}</div>

  switch (chosen) {
    case 'split':
      return (
        <PublicPageLayout title={title} bar={false}>
          <div className="auth-l-split">
            <div className="auth-split-task">
              <div className="auth-split-note"><PublicBrand /><a href="/" className="poster-mono-label">About Velvet</a></div>
              <section aria-labelledby={headingId}>{heading}{body}</section>
              <div className="auth-split-note poster-mono-label">
                <span>No estimates. No time tracking.</span>
                <a href={SOURCE_URL} target="_blank" rel="noreferrer">View source</a>
              </div>
            </div>
            <SamplePoster />
          </div>
        </PublicPageLayout>
      )

    case 'inbox':
      return (
        <PublicPageLayout title={title}>
          <div className="auth-l-inbox">
            <section aria-labelledby={headingId}>{heading}{art ? <div className="auth-art-row">{art}</div> : null}</section>
            <div>{children}</div>
          </div>
        </PublicPageLayout>
      )

    case 'handshake':
      return (
        <PublicPageLayout title={title}>
          <section aria-labelledby={headingId} className="auth-l-handshake">
            <DevicePair />
            {heading}
            <div className="auth-card">{children}</div>
          </section>
        </PublicPageLayout>
      )

    case 'stamp':
      return (
        <PublicPageLayout title={title}>
          <div className="auth-l-stamp">
            <div aria-hidden="true">
              <div className="auth-stamp"><em>Void</em><span>Expired</span></div>
              <p className="auth-voided">/signin/confirm#token=••••••••</p>
            </div>
            <section aria-labelledby={headingId}>{heading}{art}{body}</section>
          </div>
        </PublicPageLayout>
      )

    case 'ticket':
      return (
        <PublicPageLayout title={title} tone="cobalt">
          <div className="auth-l-ticket">
            <section aria-labelledby={headingId} className="auth-ticket">
              <div className="auth-ticket-main">{heading}{art}</div>
              <div className="auth-ticket-stub">{children}</div>
            </section>
          </div>
        </PublicPageLayout>
      )

    case 'terminal':
      return (
        <PublicPageLayout title={title} tone="ink">
          <div className="auth-l-terminal">
            <section aria-labelledby={headingId}>
              <BrokenPair />
              {heading}
              {body}
            </section>
            {art ? <Terminal>{art}</Terminal> : null}
          </div>
        </PublicPageLayout>
      )

    case 'cli':
      return (
        <PublicPageLayout title={title} bar={false}>
          <div className="auth-l-cli">
            <div className="auth-cli-device is-ink">
              <PublicBrand />
              <div>{art}</div>
            </div>
            <div className="auth-cli-task">
              {account}
              <section aria-labelledby={headingId}>{heading}{body}</section>
            </div>
          </div>
        </PublicPageLayout>
      )

    case 'rail':
      return (
        <PublicPageLayout title={title} bar={false}>
          <div className="auth-l-rail">
            <aside className="auth-rail is-ink">
              <PublicBrand />
              <section aria-labelledby={headingId}>{heading}</section>
              {art}
              <div className="auth-rail-account">{account}</div>
            </aside>
            <div className="auth-rail-work"><div>{children}</div></div>
          </div>
        </PublicPageLayout>
      )

    case 'banner':
      return (
        <PublicPageLayout title={title}>
          <section aria-labelledby={headingId} className="auth-l-banner">
            {notice ? <div className="auth-notice">{notice}</div> : null}
            <div className={`auth-banner-cols${art ? ' has-art' : ''}`}>
              <div className="auth-banner-task">{account}{heading}{body}</div>
              {art ? <aside className="auth-banner-art">{art}</aside> : null}
            </div>
          </section>
        </PublicPageLayout>
      )

    case 'notfound':
      return (
        <PublicPageLayout title={title}>
          <div className="auth-l-notfound">
            <span className="auth-404" aria-hidden="true">404</span>
            <section aria-labelledby={headingId}>{heading}{body}</section>
            {art}
          </div>
        </PublicPageLayout>
      )

    default:
      return (
        <PublicPageLayout title={title}>
          <div className="auth-l-card">
            {/* The task's own title is the page's h1, so the landing line is a paragraph here. */}
            <p className="auth-headline" aria-hidden="true">
              <span>Know what</span> <span>you worked</span> <span>on last</span> <span>week.</span>
            </p>
            <section aria-labelledby={headingId} className="auth-card">{heading}{body}</section>
          </div>
        </PublicPageLayout>
      )
  }
}

/** The orange half of the sign-in page: the landing line and a sample work log. */
function SamplePoster() {
  return (
    <div className="auth-split-poster" aria-hidden="true">
      <p className="auth-headline"><span>Know what</span> <span>you worked</span> <span>on last</span> <span>week.</span></p>
      <div className="auth-split-log">
        <div className="poster-log-head poster-mono-label"><span>Sample work log</span><span>velvet recap</span></div>
        <h2>Monday, September 21</h2>
        <p className="poster-log-group">Lab</p>
        <ul>
          <li><span>Ticket velvet <b>ENG-142</b></span><span>Cache the workspace lookup</span></li>
          <li><span>PR velvet <b>#77</b></span><span>acme/widgets · open</span></li>
          <li><span>Note velvet agent</span><span>Removed repeat repository lookups.</span></li>
        </ul>
      </div>
    </div>
  )
}

function ScreenMark() {
  return (
    <span className="auth-mark">
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="2.5" y="4" width="19" height="13" rx="1" /><path d="M8 21h8M12 17v4" />
      </svg>
    </span>
  )
}

/** This browser and Velvet, joined: the picture for finishing a sign-in. */
function DevicePair() {
  return (
    <div className="auth-pair" aria-hidden="true">
      <ScreenMark />
      <span className="auth-link-line"><i>✓</i></span>
      <span className="auth-mark is-velvet">V</span>
    </div>
  )
}

/** Velvet and GitHub, with the connection broken. */
function BrokenPair() {
  return (
    <div className="auth-pair" aria-hidden="true">
      <span className="auth-mark is-velvet">V</span>
      <span className="auth-link-line is-broken" />
      <span className="auth-mark">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.18 1.84 1.18 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" /></svg>
      </span>
    </div>
  )
}

/** A terminal window around a page's own words. */
export function Terminal({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="auth-terminal">
      <div className="auth-terminal-head" aria-hidden="true"><i /><i /><i />{label ? <span>{label}</span> : null}</div>
      <div className="auth-terminal-body">{children}</div>
    </div>
  )
}
