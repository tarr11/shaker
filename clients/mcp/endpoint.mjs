// The operator selects one render host at startup. Tool input cannot change it.
export function endpoint(value) {
  const u = new URL(value)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
  if (
    (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw Error(
      'Use a trusted HTTPS origin or a loopback HTTP origin, without credentials, path or query',
    )
  return u.origin
}
