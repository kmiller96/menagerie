import { useCallback, useRef, useState, type FormEvent } from 'react'
import '@wterm/react/css'
import './App.css'
import AgentTerminal from './AgentTerminal'
import AgentSidebar from './AgentSidebar'
import type { Agent } from './types'

const REFRESH_MS = 10_000

function App() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listError, setListError] = useState('')
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const listRequestGeneration = useRef(0)
  const selected = agents.find((agent) => agent.id === selectedId)
  const deletingRef = useRef(false)
  const deleteTargetRef = useRef<string | null>(null)

  const loadAgents = useCallback(async () => {
    const response = await fetch('/api/agents')
    if (!response.ok) throw new Error(await getErrorMessage(response))
    const payload: unknown = await response.json()
    if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { agents?: unknown }).agents)) {
      throw new Error('Unexpected response from server')
    }
    return (payload as { agents: Agent[] }).agents.filter((agent) =>
      agent && typeof agent.id === 'string' && typeof agent.name === 'string' &&
      typeof agent.status === 'string' && typeof agent.workspace === 'string',
    )
  }, [])

  const updateAgents = useCallback((next: Agent[]) => {
    setAgents(next)
    setSelectedId((current) => current && next.some((agent) => agent.id === current) ? current : next[0]?.id ?? null)
    setListState('ready')
    setListError('')
  }, [])

  const failAgentLoad = useCallback((error: unknown) => {
    setListState('error')
    setListError(error instanceof Error ? error.message : 'Unable to load agents')
  }, [])

  const refreshAgents = useCallback(() => {
    const generation = ++listRequestGeneration.current
    void loadAgents().then(
      (next) => { if (generation === listRequestGeneration.current) updateAgents(next) },
      (error) => { if (generation === listRequestGeneration.current) failAgentLoad(error) },
    )
  }, [failAgentLoad, loadAgents, updateAgents])
  const refreshLifecycleRef = useCallback((node: HTMLElement | null) => {
    if (!node) return
    refreshAgents()
    const timer = window.setInterval(refreshAgents, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [refreshAgents])

  const createSession = async (event: FormEvent<HTMLFormElement>, program: string, sessionName: string, cwd: string) => {
    event.preventDefault()
    if (creating) return
    const workingDirectory = cwd.trim()
    if (workingDirectory && !workingDirectory.startsWith('/')) {
      return
    }
    setCreating(true)
    try {
      const response = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          program,
          ...(sessionName.trim() ? { name: sessionName.trim() } : {}),
          ...(workingDirectory ? { cwd: workingDirectory } : {}),
        }),
      })
      if (!response.ok) throw new Error(await getErrorMessage(response))
      const payload = await response.json() as { agent?: Agent }
      if (!payload.agent || typeof payload.agent.id !== 'string') {
        throw new Error('Session was created, but the response did not include an agent.')
      }
      listRequestGeneration.current += 1
      setAgents((current) => [...current.filter((agent) => agent.id !== payload.agent!.id), payload.agent!])
      setSelectedId(payload.agent.id)
      setListState('ready')
      setListError('')
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Unable to create session')
    } finally {
      setCreating(false)
    }
  }

  const deleteSession = async () => {
    if (!selected || deletingRef.current) return
    const target = selected
    if (!window.confirm(`Delete “${target.name}”? This stops the program and discards its terminal history.`)) return
    deletingRef.current = true
    deleteTargetRef.current = target.id
    setDeleting(true)
    setDeleteError('')
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(target.id)}`, { method: 'DELETE' })
      if (!response.ok) throw new Error(await getErrorMessage(response))
      listRequestGeneration.current += 1
      setAgents((current) => current.filter((agent) => agent.id !== target.id))
      setSelectedId((current) => current === target.id ? agents.find((agent) => agent.id !== target.id)?.id ?? null : current)
    } catch (error) {
      if (selectedId === target.id) setDeleteError(error instanceof Error ? error.message : 'Unable to delete session')
    } finally {
      deletingRef.current = false
      deleteTargetRef.current = null
      setDeleting(false)
    }
  }

  return (
    <main className="app-shell" ref={refreshLifecycleRef}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Herdr home"><span className="brand-mark">h</span>herdr</a>
        <span className="topbar-label">Agent monitor</span>
        <button className="refresh-button" onClick={() => void refreshAgents()} type="button">Refresh list</button>
      </header>

      <div className="workspace">
        <AgentSidebar agents={agents} selectedId={selectedId} listState={listState} listError={listError} creating={creating} createError={createError} onCreateError={setCreateError} onSelect={(id) => { setSelectedId(id); setDeleteError('') }} onRefresh={refreshAgents} onCreate={createSession} />

        <section className="detail-panel" aria-label="Agent logs">
          {selected ? (
            <AgentTerminal key={selected.id} agent={selected} deleting={deleting} deleteError={deleteError} onDelete={() => void deleteSession()} />
          ) : (
            <div className="empty-detail">
              <div className="empty-symbol" aria-hidden="true">⌁</div>
              <h2>{listState === 'loading' ? 'Loading your agents' : listState === 'error' ? 'Agent list unavailable' : 'No agent selected'}</h2>
              <p>{listState === 'ready' && agents.length ? 'Choose an agent to follow its live output.' : listState === 'error' ? 'Check your connection and try refreshing the list.' : 'When an agent is available, its logs will show here.'}</p>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}

async function getErrorMessage(response: Response) {
  try {
    const payload = await response.json() as { message?: unknown }
    if (typeof payload.message === 'string') return payload.message
  } catch {
    // Use the HTTP status when the response has no readable JSON message.
  }
  return `Request failed (${response.status})`
}

export default App
