// Pretend Google sign-ins for tests. A made-up key signs them; only the test Worker is told to trust it.
// The real Worker only ever trusts Google's own keys.
import { createSign, generateKeyPairSync } from 'node:crypto'

export const CLIENT_ID = 'test-web-client.apps.googleusercontent.com'
const made = () => generateKeyPairSync('rsa', { modulusLength: 2048 })
const { privateKey, publicKey } = made()
/** A different key, for checking a forged sign-in is refused. */
export const OTHER_KEY = made().privateKey
export const JWKS = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' }] }

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')

/** A Google ID token, as Google's sign-in button or the Android account picker would give the app. */
export function googleToken({ sub, email, name, aud = CLIENT_ID, iss = 'https://accounts.google.com', exp = Math.floor(Date.now() / 1000) + 3600, verified = true, key = privateKey, kid = 'test-key', alg = 'RS256' }) {
  const head = b64({ alg, kid, typ: 'JWT' })
  const body = b64({ iss, aud, sub, email, email_verified: verified, name, iat: Math.floor(Date.now() / 1000), exp })
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key).toString('base64url')
  return `${head}.${body}.${sig}`
}

/** Made-up people. */
export const PEOPLE = {
  alex: { sub: 'g-alex', email: 'alex@example.com', name: 'Alex' },
  riley: { sub: 'g-riley', email: 'riley@example.com', name: 'Riley' },
  drew: { sub: 'g-drew', email: 'drew@example.com', name: 'Drew' },
  eve: { sub: 'g-eve', email: 'eve@example.com', name: 'Eve' },
}
