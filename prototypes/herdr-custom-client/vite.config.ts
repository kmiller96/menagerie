import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { stat } from 'node:fs/promises'
import path from 'node:path'

const hc = process.env.HC_BIN || 'hc'
const agentLabel = 'herdr-custom-client'
const validTerminalSize = (cols: unknown, rows: unknown): boolean =>
  Number.isInteger(cols) && Number.isInteger(rows) &&
  (cols as number) >= 2 && (cols as number) <= 300 &&
  (rows as number) >= 2 && (rows as number) <= 150

function frame(channel: number, kind: number, payload: Buffer) {
  const header = Buffer.alloc(9)
  header.writeUInt32LE(channel, 0)
  header.writeUInt8(kind, 4)
  header.writeUInt32LE(payload.length, 5)
  return Buffer.concat([header, payload])
}

function startObserver(id: string, dimensions: { cols: number; rows: number }, emit: (event: string, data: any) => void) {
  const child = spawn(hc, ['connect'], { stdio: ['pipe', 'pipe', 'pipe'] })
  let attachedChannel: number | undefined
  let handshakeComplete = false
  let stdout = Buffer.alloc(0)
  let stderr = ''
  let firstOutput = true
  let pendingResize: { cols: number; rows: number } | undefined
  const textDecoder = new TextDecoder()
  child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text })
  child.stdout.on('data', (chunk: Buffer) => {
    stdout = Buffer.concat([stdout, chunk])
    if (!handshakeComplete) {
      const newline = stdout.indexOf(0x0a)
      if (newline < 0) return
      let hello: any
      try {
        hello = JSON.parse(stdout.subarray(0, newline).toString('utf8'))
      } catch {
        emit('error', { message: 'Invalid hc framed handshake' })
        child.kill()
        return
      }
      if (hello.error) {
        emit('error', { message: hello.error.message || 'Unable to connect to Herdr Core' })
        child.kill()
        return
      }
      stdout = stdout.subarray(newline + 1)
      handshakeComplete = true
      child.stdin.write(frame(0, 0, Buffer.from(JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'terminal.attach',
        params: {
          terminal: id,
          observe: false,
          resize_notifications: false,
          cols: dimensions.cols,
          rows: dimensions.rows,
          history: 1000,
        },
      }))))
    }
    while (stdout.length >= 9) {
      const channel = stdout.readUInt32LE(0)
      const kind = stdout.readUInt8(4)
      const length = stdout.readUInt32LE(5)
      if (stdout.length < 9 + length) return
      const payload = stdout.subarray(9, 9 + length)
      stdout = stdout.subarray(9 + length)
      if (channel === 0 && kind === 0) {
        try {
          const message = JSON.parse(payload.toString('utf8'))
          if (message.error) {
            emit('error', { message: message.error.message || 'Unable to attach to terminal' })
            child.kill()
          } else if (message.id === 1) {
            attachedChannel = message.result.channel
            if (pendingResize) sendResize(pendingResize.cols, pendingResize.rows)
            emit('ready', {})
          }
        } catch {
          emit('error', { message: 'Invalid Herdr Core response' })
          child.kill()
        }
      } else if (channel === attachedChannel && kind === 0) {
        emit(firstOutput ? 'snapshot' : 'output', { text: textDecoder.decode(payload, { stream: true }) })
        firstOutput = false
        const credit = Buffer.alloc(4)
        credit.writeUInt32LE(payload.length)
        child.stdin.write(frame(channel, 1, credit))
      } else if (channel === attachedChannel && kind === 3 && payload.length >= 4) {
        emit('size', { cols: payload.readUInt16LE(0), rows: payload.readUInt16LE(2) })
      } else if (channel === attachedChannel && kind === 2) {
        child.stdin.end()
      }
    }
  })
  child.on('error', (error) => emit('error', { message: error.message }))
  child.on('close', (code) => {
    if (code && code !== 0) emit('error', { message: stderr.trim() || `hc connect exited ${code}` })
  })
  child.stdin.write('{"jsonrpc":"2.0","id":0,"method":"hello","params":{"framed":true}}\n')
  function sendResize(cols: number, rows: number) {
    if (attachedChannel === undefined) {
      pendingResize = { cols, rows }
      return
    }
    const payload = Buffer.alloc(4)
    payload.writeUInt16LE(cols, 0)
    payload.writeUInt16LE(rows, 2)
    child.stdin.write(frame(attachedChannel, 3, payload))
  }
  return {
    input(data: string | Buffer) {
      if (attachedChannel === undefined) return false
      child.stdin.write(frame(attachedChannel, 0, Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')))
      return true
    },
    resize: sendResize,
    close() { child.kill() },
  }
}

function loopbackAddress(address: string | undefined) {
  return address === '::1' || address === '127.0.0.1' || address?.startsWith('127.') === true ||
    address?.startsWith('::ffff:127.') === true
}

function runHc(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(hc, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) return resolve(stdout)
      try {
        const failure = JSON.parse(stdout.trim() || stderr.trim()).error
        if (failure?.message) return reject(new Error(failure.message, { cause: failure.kind }))
      } catch {}
      reject(new Error(stderr.trim() || `hc exited ${code}`))
    })
  })
}

async function listAgents() {
  const [listingOutput, taggedOutput] = await Promise.all([
    runHc(['--json', 'ls']),
    runHc(['--json', 'ls', '--label', `${agentLabel}=agent`]),
  ])
  const listing = JSON.parse(listingOutput)
  const taggedListing = JSON.parse(taggedOutput)
  const taggedIds = new Set((taggedListing.terminals || []).map((terminal: any) => terminal.address))
  const terminals = (listing.terminals || []).map((terminal: any) => {
    if (terminal.state !== 'live') return null
    if (!(terminal.status || taggedIds.has(terminal.address))) return null
    return {
      id: terminal.address,
      name: terminal.name || terminal.address,
      status: terminal.status || 'unknown',
      workspace: terminal.cwd || '',
    }
  })
  return terminals.filter(Boolean)
}

function readJson(req: any, limit: number): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      body += chunk
      if (Buffer.byteLength(body) > limit) {
        reject(new Error('Request body too large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(body))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function json(res: any, status: number, value: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(value))
}

function herdrApi() {
  const require = createRequire(import.meta.url)
  let webSocketServer: any
  return {
    name: 'herdr-readonly-api',
    configureServer(server: {
      middlewares: { use: (handler: (req: any, res: any, next: () => void) => void) => void }
      httpServer?: {
        on: (event: string, handler: (req: any, socket: any, head: Buffer) => void) => void
        off: (event: string, handler: (req: any, socket: any, head: Buffer) => void) => void
      }
    }) {
      const upgradeHandler = async (req: any, socket: any, head: Buffer) => {
        const requestUrl = new URL(req.url || '/', 'http://localhost')
        const match = requestUrl.pathname.match(/^\/api\/agents\/([^/]+)\/terminal$/)
        if (!match) return
        const origin = req.headers.origin
        const host = req.headers.host?.split(':')[0]
        const validOrigin = origin === `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`
        if (!origin || !validOrigin || !['localhost', '127.0.0.1', '::1'].includes(host || '') ||
          !loopbackAddress(req.socket.remoteAddress)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
          socket.destroy()
          return
        }
        let id: string
        try {
          id = decodeURIComponent(match[1])
          if (!/^[\w./-]+$/.test(id) || id.includes('..')) throw new Error()
          if (!(await listAgents()).some((agent: any) => agent.id === id)) throw new Error()
        } catch {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n')
          socket.destroy()
          return
        }
        try {
          const terminal = JSON.parse(await runHc(['--json', 'get', id]))
          const cols = requestUrl.searchParams.get('cols')
          const rows = requestUrl.searchParams.get('rows')
          if ((cols === null) !== (rows === null)) throw new Error('cols and rows must be provided together')
          const dimensions = cols === null
            ? { cols: terminal.cols, rows: terminal.rows }
            : { cols: Number(cols), rows: Number(rows) }
          if (!validTerminalSize(dimensions.cols, dimensions.rows)) throw new Error('Terminal size must be 2–300 columns by 2–150 rows')
          webSocketServer.handleUpgrade(req, socket, head, (ws: any) => {
            webSocketServer.emit('connection', ws, id, dimensions)
          })
        } catch (error) {
          socket.write(`HTTP/1.1 503 Service Unavailable\r\n\r\n${error instanceof Error ? error.message : 'Core unavailable'}`)
          socket.destroy()
        }
      }
      server.httpServer?.on('upgrade', upgradeHandler)
      const { WebSocketServer } = require('ws')
      webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 })
      webSocketServer.on('connection', (ws: any, id: string, dimensions: { cols: number; rows: number }) => {
        ws.send(JSON.stringify({ type: 'size', ...dimensions }))
        const terminal = startObserver(id, dimensions, (type, data) => {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, ...data }))
        })
        ws.on('message', (data: Buffer, isBinary: boolean) => {
          if (isBinary || data.length > 16 * 1024) {
            ws.close(1003, 'Text input frames only')
            return
          }
          try {
            const message = JSON.parse(data.toString('utf8'))
            if (message?.type === 'binary') {
              if (!Array.isArray(message.data) || message.data.length > 4096 ||
                message.data.some((byte: unknown) => !Number.isInteger(byte) || (byte as number) < 0 || (byte as number) > 255)) {
                ws.close(1008, 'Invalid binary input')
                return
              }
              if (!terminal.input(Buffer.from(message.data))) {
                ws.close(1011, 'Terminal stream is not ready')
              }
              return
            }
            if (message?.type === 'resize') {
              if (!validTerminalSize(message.cols, message.rows)) {
                ws.close(1008, 'Invalid terminal size')
                return
              }
              terminal.resize(message.cols, message.rows)
              ws.send(JSON.stringify({ type: 'size', cols: message.cols, rows: message.rows }))
              return
            }
            if (message?.type !== 'input' || typeof message.text !== 'string' || Buffer.byteLength(message.text) > 16 * 1024) {
              ws.close(1008, 'Invalid terminal input')
              return
            }
            if (!terminal.input(message.text)) {
              ws.close(1011, 'Terminal stream is not ready')
            }
          } catch {
            ws.close(1008, 'Invalid terminal input')
          }
        })
        ws.on('close', () => terminal.close())
      })
      server.httpServer?.on('close', () => {
        server.httpServer?.off('upgrade', upgradeHandler)
        for (const client of webSocketServer.clients) client.close(1001, 'Server shutting down')
        webSocketServer.close()
      })
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost')
        if (!url.pathname.startsWith('/api/')) return next()
        const origin = req.headers.origin
        const host = req.headers.host?.split(':')[0]
        const loopbackHost = ['localhost', '127.0.0.1', '::1'].includes(host || '')
        const loopbackPeer = loopbackAddress(req.socket.remoteAddress)
        const sameOrigin = origin === `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`
        if (!loopbackHost || !loopbackPeer || (origin && !sameOrigin)) {
          if (req.method === 'POST' || req.method === 'DELETE') json(res, 403, { message: 'Forbidden' })
          else {
            res.statusCode = 403
            res.end('Forbidden')
          }
          return
        }
        res.setHeader('Cache-Control', 'no-store')
        const creating = req.method === 'POST'
        const deleting = req.method === 'DELETE'
        if ((creating || deleting) && !sameOrigin) {
          json(res, 403, { message: 'Same-origin request required' })
          return
        }
        if (creating && req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          json(res, 403, { message: 'Same-origin application/json required' })
          return
        }
        if (creating && Number(req.headers['content-length'] || 0) > 32 * 1024) {
          json(res, 413, { message: 'Request body too large' })
          return
        }
        if (creating && url.pathname === '/api/agents') {
          try {
            const body = await readJson(req, 32 * 1024)
            if (!body || !['shell', 'opencode', 'claude', 'codex'].includes(body.program)) {
              json(res, 400, { message: 'Unsupported program' })
              return
            }
            if (body.name !== undefined && (typeof body.name !== 'string' || !/^[a-z0-9._-]{1,32}$/.test(body.name))) {
              json(res, 400, { message: 'Invalid agent name' })
              return
            }
            const cwd = body.cwd === undefined ? process.cwd() : body.cwd
            if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || cwd.includes('\0')) {
              json(res, 400, { message: 'cwd must be an absolute directory path' })
              return
            }
            try {
              if (!(await stat(cwd)).isDirectory()) throw new Error()
            } catch {
              json(res, 400, { message: 'cwd must be an existing directory' })
              return
            }
            const args = ['--json', 'run', '--bg', '--no-parent', '--label', `${agentLabel}=agent`, '--cwd', cwd]
            if (body.name) args.push('--name', body.name)
            if (body.program !== 'shell') args.push(body.program)
            const started = JSON.parse(await runHc(args))
            const agent = {
              id: started.address,
              name: started.name || body.name || started.address,
              status: typeof started.status === 'string' ? started.status : 'unknown',
              workspace: started.cwd || cwd,
            }
            json(res, 201, { agent })
          } catch (error) {
            json(res, 503, { message: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        const deleteMatch = deleting && url.pathname.match(/^\/api\/agents\/([^/]+)$/)
        if (deleteMatch) {
          let id: string
          try {
            id = decodeURIComponent(deleteMatch[1])
          } catch {
            json(res, 400, { message: 'Invalid session address' })
            return
          }
          try {
            if (!(await listAgents()).some((agent: { id: string }) => agent.id === id)) {
              json(res, 404, { message: 'Active agent session not found' })
              return
            }
            try {
              await runHc(['--json', 'kill', '--', id])
            } catch (error) {
              if (!(error instanceof Error) || error.cause !== 'not_found') throw error
            }
            try {
              await runHc(['--json', 'rm', '--', id])
            } catch (error) {
              // Core may already have removed a terminal launched with --rm.
              if (!(error instanceof Error) || error.cause !== 'not_found') {
                const message = error instanceof Error ? error.message : String(error)
                throw new Error(`Session stopped, but Core couldn't remove its history: ${message}`)
              }
            }
            res.statusCode = 204
            res.end()
          } catch (error) {
            json(res, 503, { message: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        if (req.method !== 'GET') {
          res.statusCode = 405
          res.setHeader('Allow', 'GET')
          res.end()
          return
        }
        if (url.pathname === '/api/agents') {
          try {
            json(res, 200, { agents: await listAgents() })
          } catch (error) {
            json(res, 503, { message: error instanceof Error ? error.message : String(error) })
          }
          return
        }
        return next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    herdrApi(),
  ],
  server: { host: '127.0.0.1' },
})
