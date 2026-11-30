import { chmodSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { spawn } from 'node-pty'
import { WebSocketServer } from 'ws'

if (process.platform === 'darwin') {
  // The node-pty prebuilt helper can be installed without its executable bit.
  const helper = new URL(`../prebuilds/darwin-${process.arch}/spawn-helper`, import.meta.resolve('node-pty'))
  const mode = statSync(helper, { throwIfNoEntry: false })?.mode
  if (mode !== undefined && !(mode & 0o100)) chmodSync(helper, (mode & 0o777) | 0o100)
}

const host = '127.0.0.1'
const port = 3001
const origins = new Set(['http://127.0.0.1:5173', 'http://localhost:5173'])
const server = createServer()
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })

server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/terminal') {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  if (!origins.has(request.headers.origin)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws))
})

sockets.on('connection', (ws) => {
  let shell
  ws.on('error', () => ws.terminate())
  try {
    shell = spawn(process.env.SHELL || '/bin/sh', ['-l'], {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: homedir(),
    })
  } catch (error) {
    console.error('Could not start host shell:', error)
    ws.send(Buffer.from('\r\nCould not start the host shell. Check the bridge logs.\r\n'))
    ws.send('failed')
    ws.close(1011, 'shell startup failed')
    return
  }

  shell.onData((data) => {
    if (ws.readyState === ws.OPEN) ws.send(Buffer.from(data))
  })
  let exited = false
  shell.onExit(() => {
    exited = true
    if (ws.readyState === ws.OPEN) ws.close(1000, 'shell exited')
  })
  ws.on('message', (data) => {
    const message = data.toString()
    const resize = /^\0WTRESIZE:(\d{1,4}):(\d{1,4})$/.exec(message)
    if (resize) {
      const cols = Number(resize[1])
      const rows = Number(resize[2])
      if (cols >= 2 && cols <= 500 && rows >= 2 && rows <= 300) shell.resize(cols, rows)
      return
    }
    shell.write(message)
  })
  ws.on('close', () => {
    if (!exited) shell.kill()
  })
  ws.send('ready')
})

server.listen(port, host, () => {
  console.log(`Terminal bridge listening on http://${host}:${port}`)
})

function shutdown() {
  sockets.clients.forEach((client) => client.terminate())
  sockets.close()
  server.close()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
