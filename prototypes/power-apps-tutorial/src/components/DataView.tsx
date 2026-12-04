import { useEffect, useState, type ReactNode } from 'react'
import type { IOperationResult } from '@microsoft/power-apps/data'

const recordId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

export function DataView<T>({ load, id = '', title, children }: {
  load: (id: string) => Promise<IOperationResult<T>>
  id?: string
  title: string
  children: (data: T) => ReactNode
}) {
  const [result, setResult] = useState<IOperationResult<T> | 'failed' | null>(null)
  const invalidId = id !== '' && !recordId.test(id)

  useEffect(() => {
    if (invalidId) return
    let active = true

    load(id).then(
      (response) => { if (active) setResult(response) },
      () => { if (active) setResult('failed') },
    )

    return () => { active = false }
  }, [id, invalidId, load])

  const response = result === 'failed' ? null : result
  if (response?.success && response.data != null) return children(response.data)

  const error = response?.error
  const missing = invalidId || response?.success || (id && error && 'status' in error && error.status === 404)

  return (
    <>
      <h1>{title}</h1>
      {missing ? <p>This record could not be found.</p>
        : result ? <p role="alert">Could not load {title.toLowerCase()}.</p>
        : <p role="status">Loading…</p>}
    </>
  )
}
