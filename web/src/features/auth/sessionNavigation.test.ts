import { expect, it } from 'vitest'
import { canonicalUuid, cliReturnTo, consentReturnTo, mcpReturnTo, safeOAuthRedirect, safeSignInNext } from './sessionNavigation'

const REQUEST_ID = '123e4567-e89b-12d3-a456-426614174000'

it('canonicalizes only a bounded CLI consent code', () => {
  expect(cliReturnTo('/cli/approve?code=abcd-efgh')).toBe('/cli/approve?code=ABCD-EFGH')
})

it.each([
  undefined, '', 'https://evil.example/cli/approve?code=ABCD-EFGH',
  '//evil.example/cli/approve?code=ABCD-EFGH', '/\\evil.example',
  '/cli/approve?code=ABCD-EFGH&next=https://evil.example',
  '/cli/approve?code=ABCD-EFGH#extra', '/cli/approve?code=AAAA-0000',
  '/cli/approve?code=ABCD%2DEFGH', '/onboarding',
])('rejects non-consent email context %s', (value) => {
  expect(cliReturnTo(value)).toBeUndefined()
})

it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\n/evil.example', '/\t/evil.example', 'javascript:alert(1)'])('blocks unsafe post-sign-in destination %s', (value) => {
  expect(safeSignInNext(value)).toBe('/')
})

it.each(['/onboarding', '/w/lab', '/cli/approve?code=ABCD-EFGH'])('preserves internal destination %s', (value) => {
  expect(safeSignInNext(value)).toBe(value)
})

it('allows only a canonical UUID MCP consent request in email return context', () => {
  const route = `/mcp/approve?request=${REQUEST_ID}`
  expect(canonicalUuid(REQUEST_ID)).toBe(REQUEST_ID)
  expect(mcpReturnTo(route)).toBe(route)
  expect(consentReturnTo(route)).toBe(route)
  expect(consentReturnTo('/cli/approve?code=abcd-efgh')).toBe('/cli/approve?code=ABCD-EFGH')
})

it.each([
  undefined, '', 'https://evil.example/mcp/approve?request=' + REQUEST_ID,
  '//evil.example/mcp/approve?request=' + REQUEST_ID, '/\\evil.example',
  '/mcp/approve', '/mcp/approve?request=',
  '/mcp/approve?request=' + REQUEST_ID.toUpperCase(),
  '/mcp/approve?request=not-a-uuid',
  '/mcp/approve?request=' + REQUEST_ID + '&next=https://evil.example',
  '/mcp/approve?request=' + REQUEST_ID + '#extra',
  '/mcp/approve/?request=' + REQUEST_ID,
  '/mcp/approve?request=' + REQUEST_ID.replace('-', '%2D'),
  '/onboarding',
])('rejects non-consent MCP email context %s', (value) => {
  expect(mcpReturnTo(value)).toBeUndefined()
  expect(consentReturnTo(value)).toBeUndefined()
  expect(canonicalUuid(value)).toBeUndefined()
})

it.each([
  'https://claude.ai/oauth/callback?code=abc&state=xyz',
  'http://localhost:33418/callback?code=abc',
  'http://127.0.0.1:33418/callback?code=abc',
])('accepts a safe OAuth redirect %s', (value) => {
  expect(safeOAuthRedirect(value)).toBe(value)
})

it.each([
  undefined, '', 'javascript:alert(1)', 'data:text/html,hi', 'file:///tmp/callback',
  '//evil.example/callback', '/relative/callback', 'not a url',
  'https://user:pass@evil.example/callback', 'https://evil.example\\@good.example',
  'vbscript:msgbox(1)', 'http://claude.ai/callback', 'http://evil.example/callback',
])('rejects an unsafe OAuth redirect %s', (value) => {
  expect(safeOAuthRedirect(value)).toBeNull()
})
