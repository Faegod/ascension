import {KEY, serialize} from './progress.js'

// Keep the v1 file and storage format. Only replay the user's explicit changes
// over a fresh snapshot, never an entire stale tab. The lock spans read + write.
export function progressStore(read, warn) {
  let current = new Set(), raw, warned = false
  const changes = new Map()

  function report(message) {
    warned = Boolean(message)
    warn(message)
  }
  function replay(base) {
    const next = new Set(base)
    for (const [id, add] of changes) {
      if (add) next.add(id)
      else next.delete(id)
    }
    return next
  }
  function refresh() {
    try {
      raw = localStorage.getItem(KEY)
      current = replay(raw === null ? [] : read(raw))
      if (!changes.size && warned) report('')
    } catch {
      current = replay(current)
      report('Não foi possível recuperar os dados locais. O original foi preservado. Exporte esta sessão antes de sair e recupere uma cópia em Importar progresso.')
      return false
    }
    return true
  }

  async function save(edits, replacement) {
    for (const [id, add] of edits) changes.set(id,add)
    const commit = () => {
      if (replacement) {
        // Confirmation is valid only for the snapshot the user reviewed.
        if (replacement.snapshot === undefined ||
            localStorage.getItem(KEY) !== replacement.snapshot) {
          refresh()
          return false
        }
        localStorage.setItem(KEY,serialize(replacement.ids))
        current = new Set(replacement.ids)
      } else {
        if (!refresh()) return true // volatile session, still exportable
        localStorage.setItem(KEY,serialize(current))
      }
      raw = serialize(current)
      changes.clear()
      if (warned) report('')
      return true
    }
    try {
      if (!navigator.locks) throw Error('No cross-tab lock')
      return await navigator.locks.request(KEY,commit)
    } catch {
      current = replay(current)
      report('Não foi possível salvar neste navegador. Exporte seu progresso antes de sair. O histórico anterior foi mantido.')
      return !replacement
    }
  }
  refresh()
  return {
    save, refresh,
    get done() { return current },
    get snapshot() { return raw },
    get volatile() { return warned }
  }
}
