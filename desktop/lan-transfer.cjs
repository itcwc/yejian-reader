const http = require('node:http')
const { networkInterfaces } = require('node:os')
const { randomBytes } = require('node:crypto')

const CHUNK_BYTES = 192 * 1024
const MAX_BYTES = 64 * 1024 * 1024
const SESSION_MS = 5 * 60 * 1000

function localAddresses() {
  return [...new Set(Object.entries(networkInterfaces())
    .sort(([a], [b]) => Number(/wi-?fi|wlan/i.test(b)) - Number(/wi-?fi|wlan/i.test(a)))
    .flatMap(([, entries]) => entries ?? [])
    .filter((entry) => !entry.internal && entry.family === 'IPv4'
      && /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(entry.address))
    .map((entry) => entry.address))]
}

function createLanTransfer() {
  let active

  function stop() {
    if (!active) return
    clearTimeout(active.timer)
    active.server.close()
    active.server.closeAllConnections()
    active = undefined
  }

  async function start(direction, payload, host) {
    if (active) throw new Error('LAN_BUSY')
    if (!localAddresses().includes(host)) throw new Error('LAN_ADDRESS')
    if (direction !== 'send' && direction !== 'receive') throw new Error('LAN_DIRECTION')
    let outgoing = direction === 'send' && payload instanceof Uint8Array ? Buffer.from(payload) : null
    if (direction === 'send' && (!outgoing?.length || outgoing.length > MAX_BYTES)) throw new Error('LAN_SIZE')
    const token = randomBytes(24).toString('hex')
    const expiresAt = Date.now() + SESSION_MS
    const session = { direction, status: 'waiting', expiresAt, buffer: outgoing, received: 0 }
    const server = http.createServer({ requestTimeout: 30_000 }, (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const respond = (status, body) => { res.writeHead(status); res.end(body) }
      let url
      try { url = new URL(req.url || '/', 'http://localhost') } catch { return respond(400) }
      if (active !== session || Date.now() >= expiresAt) return respond(410)
      if (url.pathname === `/pair/${token}` && req.method === 'GET') {
        const link = `yejian://lan?host=${host}&amp;port=${server.address().port}&amp;token=${token}`
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'")
        return respond(200, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>页间 · 局域网传输</title><style>body{max-width:28rem;margin:15vh auto;padding:1.5rem;font:1rem/1.6 system-ui;background:#f7f4ea;color:#24281f}a{display:inline-block;padding:.65rem 1.1rem;border-radius:.6rem;background:#344e41;color:white;text-decoration:none}</style><h1>页间局域网传输</h1><p>在页间 Android 应用里确认这次传输。</p><a href="${link}">打开页间 · Open Yejian</a></html>`)
      }
      if (req.headers.authorization !== `Bearer ${token}`) return respond(404)
      const client = req.headers['x-yejian-client']
      if (typeof client !== 'string' || !/^[a-f0-9]{32}$/.test(client) || (session.client && client !== session.client)) return respond(409)
      if (req.method === 'GET' && url.pathname === '/state') {
        res.setHeader('Content-Type', 'application/json')
        return respond(200, JSON.stringify({ direction, status: session.status, size: outgoing?.length || 0 }))
      }
      if (direction === 'send' && session.status === 'waiting') {
        if (req.method === 'GET' && url.pathname === '/data') {
          const offset = Number(url.searchParams.get('offset'))
          if (!Number.isInteger(offset) || offset < 0 || offset >= outgoing.length) return respond(416)
          session.client = client
          return respond(200, outgoing.subarray(offset, offset + CHUNK_BYTES))
        }
        if (req.method === 'PUT' && session.client && ['/complete', '/missing'].includes(url.pathname)) {
          session.status = url.pathname.slice(1)
          session.buffer = null
          outgoing = null
          return respond(204)
        }
      }
      if (direction === 'receive' && session.status === 'waiting' && req.method === 'PUT' && url.pathname === '/data') {
        const size = Number(url.searchParams.get('size'))
        const offset = Number(url.searchParams.get('offset'))
        const length = Number(req.headers['content-length'])
        if (!Number.isInteger(size) || size < 1 || size > MAX_BYTES || offset !== session.received
          || !Number.isInteger(length) || length !== Math.min(CHUNK_BYTES, size - offset)
          || length < 1 || (session.buffer && session.buffer.length !== size)) return respond(409)
        session.client = client
        const chunks = []
        let bytes = 0
        req.on('data', (chunk) => { bytes += chunk.length; if (bytes <= length) chunks.push(chunk) })
        req.on('error', () => {})
        req.on('end', () => {
          if (active !== session || bytes !== length || session.status !== 'waiting' || session.received !== offset) return respond(409)
          session.buffer ??= Buffer.alloc(size)
          Buffer.concat(chunks, bytes).copy(session.buffer, offset)
          session.received += bytes
          if (session.received === size) session.status = 'received'
          respond(204)
        })
        return
      }
      respond(409)
    })
    session.server = server
    active = session
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, host, resolve)
      })
      const url = `http://${host}:${server.address().port}/pair/${token}`
      session.timer = setTimeout(stop, SESSION_MS)
      session.timer.unref()
      return { url, expiresAt }
    } catch (error) {
      stop()
      throw error
    }
  }

  function take() {
    if (!active || active.status !== 'received') return null
    return new Uint8Array(active.buffer)
  }

  function finish(result) {
    if (active?.status !== 'received') return
    active.buffer = null
    active.status = ['complete', 'missing'].includes(result) ? result : 'failed'
  }

  return { addresses: localAddresses, start, stop, take, finish, status: () => active?.status || 'closed' }
}

module.exports = { createLanTransfer }
