import type { ReactNode } from 'react'


/**
 * What an organisation will look like while it is being named: its name, its
 * address and its ticket keys, so the slug and prefix are chosen by sight.
 * Onboarding's first step and the New organisation page both show it.
 */
export function OrganisationPreview({ name, slug, prefix, decorative = false, children }: {
  name: string
  slug: string
  prefix: string
  /** True where the form beside it already says the same thing to a screen reader. */
  decorative?: boolean
  /** An action under the preview, such as changing the suggested values. */
  children?: ReactNode
}) {
  // Until something is typed, it previews the same example the empty fields show.
  const key = prefix || 'ACME'
  const label = name.trim() || 'Acme Research'
  return (
    <div className="auth-org-preview" aria-hidden={decorative || undefined}>
      <p className="poster-mono-label">Preview</p>
      <p className="auth-org-name">{label}</p>
      <p className="auth-preview-url">{`/w/${slug || 'acme-research'}`}</p>
      {/* Sample rows, so the prefix is seen the way tickets will show it. */}
      <div className="auth-preview-tickets" aria-hidden="true">
        <p className="poster-mono-label">Issues</p>
        <div className="auth-preview-ticket"><b><span>{key}</span>-1</b><span>Your first ticket</span><i>Todo</i></div>
        <div className="auth-preview-ticket"><b><span>{key}</span>-2</b><span>The next one</span><i>Backlog</i></div>
      </div>
      <p className="auth-preview-key" aria-hidden="true"><span>{key}</span>-1</p>
      {children}
    </div>
  )
}
