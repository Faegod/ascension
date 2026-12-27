export const KEY = 'ascension.bb-tecnologia.v1'
export const LIMIT = 32768
export const REVIEW_XP = 10
export const LEVEL_XP = 500
const REVIEW_TOPICS = 256

// v1 uses the stable topic ID in revisoes.json and the review number.
function validReview(id) {
  if (typeof id !== 'string' || !/^r\d{3}-[12]$/.test(id)) return false
  const topic = Number(id.slice(1,4))
  return topic >= 1 && topic <= REVIEW_TOPICS
}

export function journey(days, ranks) {
  const active = days.filter(d => d.minutes > 0)
  const known = new Set(active.map(d => d.id))
  const chapters = Array.from({length: 9}, (_, i) => active.filter(d => d.chapter === i + 1))
  const maxXp = active.reduce((sum,d)=>sum+d.xp,0) + chapters.length*300 + REVIEW_TOPICS*2*REVIEW_XP
  function read(json) {
    if (typeof json !== 'string' || json.length > LIMIT) throw Error()
    const data = JSON.parse(json)
    if (data?.version !== 1 || data?.project !== 'ascension' ||
      !Array.isArray(data.completed) || !data.completed.every(id => known.has(id))) throw Error()
    const done = new Set(data.completed)
    if (data.reviews !== undefined) {
      if (!Array.isArray(data.reviews) || !data.reviews.every(validReview)) throw Error()
      done.reviews = new Set(data.reviews)
    }
    return done
  }
  function measure(done, reviews = done.reviews) {
    const count = done.size
    const current = active.find(d => !done.has(d.id))
    const rank = ranks.filter(r => count * 100 >= r.requiredProgress * active.length).at(-1)
    const percent = Math.floor(count * 100 / active.length)
    const clear = chapters.filter(part => part.every(d => done.has(d.id))).length
    const cycle = chapters[0].filter(d => done.has(d.id)).length
    // Derive XP from the validated sets, never from events or a saved balance.
    const reviewXp = (reviews?.size ?? 0) * REVIEW_XP
    const xp = reviewXp + clear * 300 + active.reduce((sum,d) => sum + (done.has(d.id) ? d.xp : 0), 0)
    const level = 1 + Math.floor(xp / LEVEL_XP)
    const remaining = level * LEVEL_XP > maxXp ? 0 : level * LEVEL_XP - xp
    return { count, current, rank, percent, cycle, reviewXp, xp, level, remaining }
  }
  return {read, measure}
}
export function serialize(done, reviews = done.reviews) {
  const data = { project:'ascension', version:1, completed:[...done] }
  if (reviews) {
    const ids = [...reviews]
    if (ids.length) data.reviews = ids
  }
  return JSON.stringify(data)
}
