import { useCallback, useRef, useState } from 'react'
import { Terminal, useTerminal } from '@wterm/react'
import type { Agent } from './types'

type StreamState = 'connecting' | 'live' | 'reconnecting' | 'error'

export default function AgentTerminal({ agent, onDelete, deleting, deleteError }: {
  agent: Agent
  onDelete: () => void
  deleting: boolean
  deleteError: string
}) {
  const [streamState, setStreamState] = useState<StreamState>('connecting')
  const [streamError, setStreamError] = useState('')
  const [gridSize, setGridSize] = useState('')
  const { ref: terminalRef, write: writeTerminal } = useTerminal()
  const socketRef = useRef<WebSocket | null>(null)
  const connectionCleanup = useRef<(() => void) | null>(null)
  const muteCoreResponse = useRef(false)
  const mounted = useRef(false)
  const desiredGrid = useRef<{ cols: number; rows: number } | null>(null)
  const sendInput = useCallback((text: string) => {
    const socket = socketRef.current
    if (!muteCoreResponse.current && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', text }))
  }, [])
  const sendBinary = useCallback((data: Uint8Array) => {
    const socket = socketRef.current
    if (!muteCoreResponse.current && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'binary', data: Array.from(data) }))
  }, [])
  const sendGridSize = useCallback((cols: number, rows: number) => {
    desiredGrid.current = { cols, rows }
    setGridSize(`${cols} × ${rows}`)
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'resize', cols, rows }))
  }, [])
  const connectTerminal = useCallback(() => {
    if (!mounted.current || socketRef.current || connectionCleanup.current) return
    let disposed = false
    let retryTimer = 0
    let retryCount = 0
    let socket: WebSocket | null = null
    const connect = () => {
      if (disposed) return
      setStreamState(retryCount ? 'reconnecting' : 'connecting')
      const url = new URL(`/api/agents/${encodeURIComponent(agent.id)}/terminal`, window.location.href)
      url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      if (desiredGrid.current) {
        url.searchParams.set('cols', String(desiredGrid.current.cols))
        url.searchParams.set('rows', String(desiredGrid.current.rows))
      }
      socket = new WebSocket(url)
      socketRef.current = socket
      socket.onopen = () => {
        if (disposed) return socket?.close()
        retryCount = 0
        setStreamState('live')
        setStreamError('')
        if (desiredGrid.current) socket?.send(JSON.stringify({ type: 'resize', ...desiredGrid.current }))
      }
      socket.onmessage = (event) => {
        if (disposed) return
        try {
          const payload = JSON.parse(String(event.data)) as { type?: string; text?: string; message?: string }
          if (payload.type === 'snapshot' || payload.type === 'output') {
            if (typeof payload.text !== 'string') throw new Error('Received unreadable terminal output')
            muteCoreResponse.current = true
            try {
              if (payload.type === 'snapshot') writeTerminal('\u001bc')
              writeTerminal(payload.text)
            } finally { muteCoreResponse.current = false }
          } else if (payload.type === 'error') {
            setStreamError(payload.message || 'Terminal connection reported an error')
            setStreamState('error')
          }
        } catch (error) {
          setStreamError(error instanceof Error ? error.message : 'Received an invalid terminal event')
          setStreamState('error')
        }
      }
      socket.onerror = () => socket?.close()
      socket.onclose = () => {
        if (socketRef.current === socket) socketRef.current = null
        if (disposed) return
        setStreamState('reconnecting')
        retryCount += 1
        retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** Math.min(retryCount - 1, 5), 30_000))
      }
    }
    connect()
    return () => {
      disposed = true
      window.clearTimeout(retryTimer)
      if (socketRef.current === socket) socketRef.current = null
      socket?.close()
    }
  }, [agent.id, writeTerminal])
  const lifecycleRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    mounted.current = true
    return () => {
      mounted.current = false
      connectionCleanup.current?.()
      connectionCleanup.current = null
    }
  }, [])
  return <>
    <header className="detail-header">
      <div><p className="breadcrumb">{agent.workspace} <span>/</span> Agent</p><h2>{agent.name}</h2></div>
      <span className={`stream-status stream-${streamState}`} role="status"><span className="status-mark" aria-hidden="true" />{streamState === 'live' ? 'Live' : streamState === 'connecting' ? 'Connecting' : streamState === 'reconnecting' ? 'Reconnecting' : 'Stream issue'}</span>
      <button className="text-button" type="button" disabled={deleting} onClick={onDelete}>{deleting ? 'Deleting…' : 'Delete session'}</button>
    </header>
    {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
    {streamError && <p className="stream-error" role="alert">{streamError}</p>}
    <div className="log-toolbar"><span>Terminal output <span className="terminal-tag">Interactive</span></span><span className="log-hint">{gridSize || 'Fitting to pane'} · 1,000-line scrollback</span></div>
    <div className="terminal-viewport" aria-label="Terminal output viewport" ref={lifecycleRef}>
      <Terminal ref={terminalRef} className="agent-terminal" cols={80} rows={24} autoResize scrollbackLines={1000}
        onData={sendInput} onBinary={sendBinary} onResize={sendGridSize}
        onReady={(instance) => { if (mounted.current) { sendGridSize(instance.cols, instance.rows); connectionCleanup.current = connectTerminal() ?? null } }}
        onError={() => { if (mounted.current) { setStreamState('error'); setStreamError('Terminal emulator could not initialize') } }}
        aria-label={`${agent.name} terminal`} tabIndex={0} style={{ width: '100%', height: '100%' }} />
    </div>
  </>
}
