import { useEffect, useRef, useState } from 'react'
import { WebSocketTransport } from '@wterm/core'
import { Terminal, useTerminal } from '@wterm/react'
import '@wterm/react/css'
import './App.css'

function App() {
  const transport = useRef<WebSocketTransport | null>(null)
  const size = useRef({ cols: 80, rows: 24 })
  const { ref: terminalRef, write } = useTerminal()
  const [terminalReady, setTerminalReady] = useState(false)
  const [status, setStatus] = useState('Connecting')

  useEffect(() => {
    if (!terminalReady) return
    const wsUrl = new URL('/terminal', window.location.href)
    wsUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const connection = new WebSocketTransport({
      url: wsUrl.toString(),
      reconnect: false,
      onData: (data) => {
        if (data === 'ready') setStatus('Connected')
        else if (data === 'failed') setStatus('Shell unavailable')
        else write(data)
      },
      onOpen: () => {
        setStatus('Starting host shell')
        const { cols, rows } = size.current
        connection.send(`\0WTRESIZE:${cols}:${rows}`)
      },
      onClose: () => setStatus((current) => (
        current === 'Shell unavailable' || current === 'Connection error' ? current : 'Disconnected'
      )),
      onError: () => setStatus('Connection error'),
    })
    transport.current = connection
    connection.connect()
    return () => {
      connection.close()
      transport.current = null
    }
  }, [terminalReady, write])

  return (
    <main className="terminal-page">
      <header className="terminal-header">
        <div>
          <h1>Host terminal</h1>
        </div>
        <span className={`connection-status ${status === 'Connected' ? 'is-connected' : ''}`}>
          <span className="status-dot" />
          {status}
        </span>
      </header>
      <section className="terminal-frame" aria-label="Local host terminal">
        <Terminal
          ref={terminalRef}
          aria-label="Host shell"
          autoResize
          onData={(data) => {
            if (status === 'Connected' && transport.current?.connected) transport.current.send(data)
          }}
          onResize={(cols, rows) => {
            size.current = { cols, rows }
            if (transport.current?.connected) transport.current.send(`\0WTRESIZE:${cols}:${rows}`)
          }}
          onReady={(instance) => {
            size.current = { cols: instance.cols, rows: instance.rows }
            setTerminalReady(true)
          }}
          onError={() => setStatus('Terminal failed to initialize')}
        />
      </section>
      <footer>Commands run directly on this machine as the user who started the bridge.</footer>
    </main>
  )
}

export default App
