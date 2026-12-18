# auth

## Overview
Public sign-in, magic-link confirmation, invitation acceptance, CLI and MCP approval, recovery, and session state.

## Interface
- Pages: `SignIn`, `ConfirmSignIn`, `CheckEmail`, `Expired`, `Invite`, `ApproveCLI`, `ApproveMCP`, `PublicAuthPage`, `PublicSessionPending`, `PublicSessionError`, `PublicRecovery`, `SignOutButton`.
- `PublicAuthPage({ title, lead, layout, art, account, kicker, expanded })` lays each public page out in the poster look (`authPoster.css`). `layout` is one of `card`, `split` (sign in), `inbox` (check email), `handshake` (confirm), `stamp` (expired), `ticket` (invite), `terminal` (GitHub recovery), `cli` (CLI and desktop approval), `banner` (new organisation, the `expanded` default), `rail` (onboarding) or `notfound` (404).
- `EmailLinkForm` (`SignIn.tsx`) sends a sign-in link; sign-in and the expired page share it.
- `rememberEmail` / `rememberedEmail` (`rememberedEmail.ts`) keep the last address a link was sent to in this browser's local storage, so the expired page can fill it in. It holds the address only.
- `useSession(slug?)`, `Session`, `sessionQueryOptions(client)`, `landingWorkspace(session)` (`useSession.ts`).
- `navigateTo`, `cliReturnTo`, `canonicalUuid`, `mcpReturnTo`, `consentReturnTo`, `safeOAuthRedirect`, `safeSignInNext`, `clearPrivateQueries`, `refreshPrivateQueries`, `fragmentToken`, `clearFragment` (`sessionNavigation.ts`).

## Invariants
- Session query key is `['session']`.
- `safeSignInNext` sanitizes post-sign-in redirects. Redirect targets must pass through it.
- Tokens arrive in the URL fragment (`fragmentToken`) and are cleared with `clearFragment`.
- `SignIn`, `ConfirmSignIn`, and `Invite` accept injectable `navigate` props defaulting to `navigateTo` (`window.location.assign`). This is not a universal page interface: `ApproveCLI`, `CheckEmail`, `Expired`, and public recovery components expose no such prop.
- CLI consent distinguishes `login`, `manage`, and `desktop` (approval sends no workspace/project scope) from legacy `init` or absent flow (fetches projects and submits workspace/project selection). Users can deny requests. A deadline-driven timer disables approval on expiration (`ApproveCLI.tsx`).
- MCP consent accepts only `/mcp/approve?request=<lowercase UUID>` from sign-in email links (`consentReturnTo`). Signed-in users review the workspace, project and client from `/mcp/approvals/{id}`, then POST `{ allow }` and load the returned `redirect_url` only through `safeOAuthRedirect` (HTTPS, or loopback HTTP, no credentials) (`ApproveMCP.tsx`).
- `ApproveMCP` accepts an optional injectable `navigate` prop defaulting to `navigateTo`. Its invalid-request state does not fetch.
- Session reads use a 60-second stale time and no retries. Only HTTP 401 becomes signed-out state; other failures propagate. When a previously cached user identity changes or signs out, the session query cancels and removes non-session queries and clears mutation state (`useSession.ts`).

## Side Effects
- `api.post` for sign-in, confirm, invite accept, CLI and MCP approval, and sign-out.
- `api.get` for MCP approval details; invalid MCP requests skip the fetch.
- Full-page navigation via `window.location`.
- `clearPrivateQueries` / `refreshPrivateQueries` reset the query cache on session change.

## Verification
- Run: `cd web && pnpm exec vitest run src/features/auth`
