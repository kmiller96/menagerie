import { useState, type FormEvent } from 'react'
import type { Agent } from './types'

type Props = {
  agents: Agent[]
  selectedId: string | null
  listState: 'loading' | 'ready' | 'error'
  listError: string
  creating: boolean
  createError: string
  onCreateError: (error: string) => void
  onSelect: (id: string) => void
  onRefresh: () => void
  onCreate: (event: FormEvent<HTMLFormElement>, program: string, name: string, cwd: string) => void
}

export default function AgentSidebar({ agents, selectedId, listState, listError, creating, createError, onCreateError, onSelect, onRefresh, onCreate }: Props) {
  const [showNewSession, setShowNewSession] = useState(false)
  return <aside className="agent-panel" aria-label="Agents">
    <div className="panel-heading">
      <div><h1>Agents</h1><p>Across all workspaces</p></div>
      <button className="new-session-button" onClick={() => { setShowNewSession((show) => !show); onCreateError('') }} type="button" aria-expanded={showNewSession} aria-controls="new-session-form">{showNewSession ? 'Cancel' : '+ New session'}</button>
    </div>
    {showNewSession && <NewSessionForm creating={creating} error={createError} onError={onCreateError} onSubmit={onCreate} />}
    {listState === 'loading' && <p className="panel-message" role="status">Loading agents…</p>}
    {listState === 'error' && <div className="panel-message error-message" role="alert"><p>Couldn’t load agents.</p><p className="muted">{listError}</p><button className="text-button" onClick={onRefresh} type="button">Try again</button></div>}
    {listState === 'ready' && agents.length === 0 && <div className="panel-message"><p>No agents yet</p><p className="muted">Agents managed by Herdr will appear here.</p></div>}
    <ul className="agent-list">{agents.map((agent) => <li key={agent.id}><button className={`agent-item${agent.id === selectedId ? ' selected' : ''}`} onClick={() => onSelect(agent.id)} type="button" aria-current={agent.id === selectedId ? 'true' : undefined}><span className="agent-item-top"><span className="agent-name">{agent.name}</span><span className={`status status-${agent.status.toLowerCase()}`}>{agent.status}</span></span><span className="workspace-name">{agent.workspace}</span></button></li>)}</ul>
    <p className="refresh-note">List refreshes every 10 seconds</p>
  </aside>
}

function NewSessionForm({ creating, error, onError, onSubmit }: { creating: boolean; error: string; onError: (error: string) => void; onSubmit: Props['onCreate'] }) {
  const [program, setProgram] = useState('shell')
  const [name, setName] = useState('')
  const [cwd, setCwd] = useState('')
  return <form className="new-session-form" id="new-session-form" onSubmit={(event) => {
    event.preventDefault()
    if (cwd.trim() && !cwd.trim().startsWith('/')) { onError('Working directory must be an absolute path.'); return }
    onSubmit(event, program, name, cwd)
  }}>
    <label htmlFor="session-program">Program</label>
    <select id="session-program" value={program} onChange={(event) => setProgram(event.target.value)}>
      <option value="shell">Shell</option>
      <option value="opencode">OpenCode</option>
      <option value="claude">Claude Code</option>
      <option value="codex">Codex</option>
    </select>
    <label htmlFor="session-name">Name <span>(optional)</span></label><input id="session-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Session name" />
    <label htmlFor="session-cwd">Working directory <span>(optional)</span></label><input id="session-cwd" value={cwd} onChange={(event) => setCwd(event.target.value)} placeholder="/absolute/path" />
    <p className="form-hint">Leave blank to use the folder Vite started in.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="submit-button" type="submit" disabled={creating}>{creating ? 'Starting…' : 'Start session'}</button>
  </form>
}
