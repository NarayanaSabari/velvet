import { useEffect, type ReactNode } from 'react'

import { NavLink } from '../../app/nav'
import { SOURCE_URL } from './PublicPageLayout'
import './poster.css'

const BENEFITS = [
  { title: 'Agents can log first.', body: 'Log project progress, with or without a ticket.' },
  { title: 'Projects last.', body: 'Sprints set time. Milestones set goals. Issues hold the work.' },
  { title: 'GitHub proves the work.', body: 'PRs and commits are proof. You decide when work is done.' },
  { title: 'The record stays yours.', body: 'Self-hosted data. Read-only GitHub access.' },
] as const

const MODEL = [
  ['Project', 'The long-running body of work'],
  ['Sprint', 'The current time window'],
  ['Milestone', 'A goal within the sprint'],
  ['Issue', 'The concrete work to do'],
] as const

const WORKS_WITH = ['GitHub', 'Claude Code', 'Codex', 'Cursor', 'Any agent with a shell'] as const

// Every answer restates the product's own rules from the README; none is a promise
// the product does not keep.
const QUESTIONS = [
  {
    question: 'Do I have to estimate or track time?',
    answer: 'No. There is no time tracking and there are no estimates or story points. Velvet is a record of work, not a planning tool.',
    open: true,
  },
  {
    question: 'Where does my data live?',
    answer: 'On your own server. Velvet is self-hosted, so your team owns the data and the deployment.',
    open: true,
  },
  {
    question: 'What can Velvet do on GitHub?',
    answer: 'It reads. GitHub access is read-only, and pull requests attach to issues as proof of work, not as a controller of it.',
  },
  {
    question: 'How do agents log their work?',
    answer: 'With the velvet CLI, a single binary served by your Velvet server. Any agent that can run a shell command can use it, with nothing to configure in the agent.',
  },
  {
    question: 'What if there is no ticket yet?',
    answer: "Log it anyway. An entry with no ticket goes to the repository's project, and can be promoted into a ticket later.",
  },
] as const

function SignIn({ className }: { className: string }) {
  return <NavLink to="/signin" className={className}>Sign in</NavLink>
}

function SourceLink({ children }: { children: ReactNode }) {
  return <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="poster-mono-label">{children}</a>
}

function LogRow({ meta, children }: { meta: ReactNode; children: ReactNode }) {
  return (
    <li>
      <span className="poster-log-meta">{meta}</span>
      <span>{children}</span>
    </li>
  )
}

function SampleLog() {
  return (
    <section aria-labelledby="poster-log-day" className="poster-log">
      <div className="poster-log-head poster-mono-label"><span>Sample work log</span><span>velvet recap</span></div>
      <h2 id="poster-log-day" className="poster-log-day">Monday, September 21</h2>
      <p className="poster-log-group">Client</p>
      <ul>
        <LogRow meta="Note portal agent">Rebuilt the invoice export.</LogRow>
      </ul>
      <p className="poster-log-group">Lab</p>
      <ul>
        <LogRow meta={<>Ticket velvet <b>ENG-142</b></>}>Cache the workspace lookup</LogRow>
        <LogRow meta={<>PR velvet <b>#77</b></>}>acme/widgets · open</LogRow>
        <LogRow meta="Note velvet agent">Removed repeat repository lookups.</LogRow>
      </ul>
    </section>
  )
}

export function LandingPage() {
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Know what you worked on · Velvet'
    return () => { document.title = previousTitle }
  }, [])

  return (
    <div className="poster">
      <a href="#main-content" className="poster-skip">Skip to content</a>

      <header className="poster-bar">
        <span className="poster-mono-label">The work record</span>
        <NavLink to="/" className="poster-brand">Velvet</NavLink>
        <nav aria-label="Public navigation">
          <SourceLink>[ View source ]</SourceLink>
          <SignIn className="poster-signin poster-mono-label" />
        </nav>
      </header>

      <main id="main-content">
        <section className="poster-hero">
          {/* The spaces keep the heading's accessible name a sentence. */}
          <h1 className="poster-title">
            <span>Know what</span>{' '}
            <span>you worked</span>{' '}
            <span>on last</span>{' '}
            <span>week.</span>
          </h1>
          <div className="poster-intro">
            <p>Your notes, tickets, and agent progress. GitHub proof. One work record across organisations.</p>
            <SignIn className="poster-cta" />
          </div>
          <SampleLog />
        </section>

        <section className="poster-band" aria-labelledby="poster-promise">
          <p>One project. A lasting record.</p>
          <h2 id="poster-promise"><span>No estimates.</span> <span>No time tracking.</span></h2>
        </section>

        <section className="poster-works" aria-labelledby="poster-works-title">
          <p id="poster-works-title" className="poster-mono-label">Works with</p>
          <ul>{WORKS_WITH.map((name) => <li key={name}>{name}</li>)}</ul>
        </section>

        <section className="poster-panels" aria-label="How Velvet works">
          {BENEFITS.map((benefit, index) => (
            <article key={benefit.title} className="poster-panel">
              <span className="poster-panel-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h3>{benefit.title}</h3>
                <p>{benefit.body}</p>
              </div>
            </article>
          ))}
        </section>

        <section className="poster-index" aria-labelledby="poster-model">
          <h2 id="poster-model" className="poster-mono-label">One project. A lasting record. — The model</h2>
          <dl>
            {MODEL.map(([term, definition], index) => (
              <div key={term}>
                <span className="poster-index-n" aria-hidden="true">({index + 1})</span>
                <dt>{term}</dt>
                <dd>{definition}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="poster-faq" aria-labelledby="poster-faq-title">
          <h2 id="poster-faq-title">Before you <span>sign in.</span></h2>
          <div>
            {QUESTIONS.map((item) => (
              <details key={item.question} open={'open' in item ? item.open : undefined}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="poster-finale" aria-label="Get started">
          <code><span aria-hidden="true">$</span> velvet recap --days 7</code>
          <SignIn className="poster-cta" />
        </section>
      </main>

      <footer className="poster-foot poster-mono-label">
        <span>Velvet</span>
        <SourceLink>[ View source ]</SourceLink>
      </footer>
    </div>
  )
}
