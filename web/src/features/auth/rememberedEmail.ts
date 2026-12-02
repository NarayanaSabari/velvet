// The last address a sign-in link was sent to from this browser, so asking for
// a new link after one expires only takes a click. It holds the address alone,
// never a token.
const KEY = 'velvet.signin.email'

export function rememberEmail(email: string) {
  try { window.localStorage.setItem(KEY, email) } catch { /* storage can be unavailable */ }
}

export function rememberedEmail(): string {
  try { return window.localStorage.getItem(KEY) ?? '' } catch { return '' }
}
