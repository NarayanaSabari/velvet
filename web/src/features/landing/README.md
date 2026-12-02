# landing

## Overview
Public marketing landing page and the shared public page layout.

## Interface
- `LandingPage()` (`LandingPage.tsx`): the public poster page at `/`, with its own header, FAQ and footer.
- `PublicPageLayout({ children, title, tone, bar })` (`PublicPageLayout.tsx`): the poster shell around the sign-in, setup and 404 pages: page colour (`cream`, `ink` or `cobalt`) and an optional top bar. `PublicAuthPage` in `features/auth` lays out what goes inside. Exports `SOURCE_URL` and `PublicBrand`.
- `poster.css`: the landing page's styles and the poster tokens. The cream, orange and cobalt palette and condensed display type are scoped to `.poster`, so the product's monochrome theme is untouched.

## Invariants
- None

## Side Effects
- `LandingPage` sets `document.title` to `Know what you worked on · Velvet` and restores it on cleanup.
- `PublicPageLayout` sets `document.title` to `${title} · Velvet` and restores the previous title on cleanup.

## Verification
- Run: `cd web && pnpm run test`
