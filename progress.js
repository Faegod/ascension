export const KEY = 'ascension.bb-tecnologia.v1'
export const LIMIT = 32768

export function journey(days, ranks) {
  const active = days.filter(d => d.minutes > 0)
  const known = new Set(active.map(d => d.id))
  const chapters = Array.from({length: 9}, (_, i) => active.filter(d => d.chapter === i + 1))
  function read(json) {
    if (typeof json !== 'string' || json.length > LIMIT) throw Error()
    const data = JSON.parse(json)
    if (data?.version !== 1 || data?.project !== 'ascension' ||
      !Array.isArray(data.completed) || !data.completed.every(id => known.has(id))) throw Error()
    return new Set(data.completed)
  }
  function measure(done) {
    const count = done.size
    const current = active.find(d => !done.has(d.id))
    const rank = ranks.filter(r => count * 100 >= r.requiredProgress * active.length).at(-1)
    const percent = Math.floor(count * 100 / active.length)
    const clear = chapters.filter(part => part.every(d => done.has(d.id))).length
    const cycle = chapters[0].filter(d => done.has(d.id)).length
    const xp = clear * 300 + active.reduce((sum,d) => sum + (done.has(d.id) ? d.xp : 0), 0)
    return { count, current, rank, percent, cycle, xp, level: 1 + Math.floor(xp / 500) }
  }
  return {read, measure}
}
export function serialize(done) {
  return JSON.stringify({ project:'ascension', version:1, completed:[...done] })
}
