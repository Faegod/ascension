import {KEY, serialize} from './progress.js'

// Keep the v1 file and storage format. Only replay the user's explicit changes
// over a fresh snapshot, never an entire stale tab. The lock spans read + write.
export function progressStore(read, warn) {
  let current = new Set(), reviews = new Set(), raw, warned = false
  const changes = new Map(), reviewChanges = new Map()

  function report(message) {
    warned = Boolean(message)
    warn(message)
  }
  function replay(base, pending) {
    const next = new Set(base)
    for (const [id, add] of pending) {
      if (add) next.add(id)
      else next.delete(id)
    }
    return next
  }
  function refresh() {
    try {
      raw = localStorage.getItem(KEY)
      const saved = raw === null ? new Set() : read(raw)
      current = replay(saved, changes)
      reviews = replay(saved.reviews, reviewChanges)
      if (!changes.size && !reviewChanges.size && warned) report('')
    } catch {
      current = replay(current, changes)
      reviews = replay(reviews, reviewChanges)
      report('Não foi possível recuperar os dados locais. O original foi preservado. Exporte esta sessão antes de sair e recupere uma cópia em Importar progresso.')
      return false
    }
    return true
  }

  async function save(edits, replacement, reviewEdits = []) {
    for (const [id, add] of edits) changes.set(id,add)
    for (const [id, add] of reviewEdits) reviewChanges.set(id,add)
    const commit = () => {
      if (replacement) {
        // Confirmation is valid only for the snapshot the user reviewed.
        if (replacement.snapshot === undefined ||
            localStorage.getItem(KEY) !== replacement.snapshot) {
          refresh()
          return false
        }
      } else if (!refresh()) return true // volatile session, still exportable
      const next = replacement ? new Set(replacement.ids) : current
      // Legacy files replace only missions. An explicit [] clears reviews.
      const nextReviews = replacement ? new Set(replacement.reviews ?? reviews) : reviews
      const json = serialize(next, nextReviews)
      localStorage.setItem(KEY,json)
      current = next
      reviews = nextReviews
      raw = json
      changes.clear()
      reviewChanges.clear()
      if (warned) report('')
      return true
    }
    try {
      if (!navigator.locks) throw Error('No cross-tab lock')
      return await navigator.locks.request(KEY,commit)
    } catch {
      current = replay(current, changes)
      reviews = replay(reviews, reviewChanges)
      report('Não foi possível salvar neste navegador. Exporte seu progresso antes de sair. O histórico anterior foi mantido.')
      return !replacement
    }
  }
  refresh()
  return {
    save, refresh,
    get done() { return current },
    get reviews() { return reviews },
    get snapshot() { return raw },
    get volatile() { return warned }
  }
}
