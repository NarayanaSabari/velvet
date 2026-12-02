# landing

## Overview
Public marketing landing page and the shared public page layout.

## Interface
- `LandingPage()` (`LandingPage.tsx`): the public poster page at `/`, with its own header, FAQ and footer.
- `PublicPageLayout({ children, signingIn, title, expanded })` (`PublicPageLayout.tsx`): the split layout the sign-in pages use. Exports `SOURCE_URL`.
- `poster.css`: the landing page's styles. Its cream, orange and cobalt palette and condensed display type are scoped to `.poster` and used nowhere else.
- `landing.css`: the sign-in pages' styles.

## Invariants
- None

## Side Effects
- `LandingPage` sets `document.title` to `Know what you worked on · Velvet` and restores it on cleanup.
- `PublicPageLayout` sets `document.title` to `${title} · Velvet` and restores the previous title on cleanup. Links to `/signin`.

## Verification
- Run: `cd web && pnpm run test`
