import { useEffect, type ReactNode } from 'react'

import { NavLink } from '../../app/nav'
import './poster.css'
import '../auth/authPoster.css'

export const SOURCE_URL ='https://github.com/NarayanaSabari/velvet-otter-lab'

/** The page colour a public page sits on. */
export type PublicTone = 'cream' | 'ink' | 'cobalt'

/**
 * The poster shell around sign-in, setup and error pages: the page colour, an
 * optional top bar, and the page's title in the browser tab. What sits inside
 * is laid out by PublicAuthPage.
 */
export function PublicPageLayout({ children, title, tone = 'cream', bar = true }: {
  children: ReactNode
  title: string
  tone?: PublicTone
  /** Layouts that carry their own brand mark, such as the split ones, leave the bar out. */
  bar?: boolean
}) {
  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} · Velvet`
    return () => { document.title = previousTitle }
  }, [title])

  return (
    <div className={`poster auth${tone === 'cream' ? '' : ` is-${tone}`}`}>
      <a href="#main-content" className="poster-skip">Skip to content</a>
      {bar ? (
        <header className="poster-bar auth-bar">
          <span className="poster-mono-label">The work record</span>
          <PublicBrand />
          <nav aria-label="Public navigation">
            <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="poster-mono-label">[ View source ]</a>
            <NavLink to="/" className="poster-about poster-mono-label">About Velvet</NavLink>
          </nav>
        </header>
      ) : null}
      <main id="main-content" className="auth-main">{children}</main>
    </div>
  )
}

export function PublicBrand() {
  return <NavLink to="/" className="poster-brand">Velvet</NavLink>
}
