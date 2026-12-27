import {KEY, LIMIT, REVIEW_XP, LEVEL_XP, journey, serialize} from './progress.js'
import {progressStore} from './storage.js'

const $ = id => document.getElementById(id)
const hintsKey = KEY+'.thumbnailHints'
const hintModes = ['keyboard','mouse','touch']
const hintPrefs = {}
for (const mode of hintModes) {
  hintPrefs[mode] = true
  try {
    const saved = localStorage.getItem(hintsKey+'.'+mode) ?? localStorage.getItem(hintsKey)
    hintPrefs[mode] = saved!=='off'
  } catch {}
}
const hintUndoKey = hintsKey+'.undo'
let previousHints = null
try {
  const snapshot = JSON.parse(localStorage.getItem(hintUndoKey))
  // Older snapshots without a redo flag represent a pending undo.
  if (snapshot && [undefined,true,false].includes(snapshot.redo) &&
      hintModes.every(mode=>typeof snapshot[mode]==='boolean' &&
        hintPrefs[mode]===(snapshot.redo ? snapshot[mode] : true)) &&
      hintModes.some(mode=>!snapshot[mode])) previousHints = snapshot
} catch {}
function rememberHints(snapshot) {
  previousHints = snapshot
  try {
    if (snapshot) localStorage.setItem(hintUndoKey,JSON.stringify(snapshot))
    else localStorage.removeItem(hintUndoKey)
    return true
  } catch { return false }
}
const all = selector => document.querySelectorAll(selector)
const pad = n => String(n).padStart(2,'0')
const num = n => n.toLocaleString('pt-BR')
const roman = ['I','II','III','IV','V','VI','VII','VIII','IX']
const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>'
const manifest = new URL('assets/character/manifest.json',import.meta.url)
const toast = document.querySelector('.toast')
const txt = (id,value) => { $(id).textContent = value }
const duration = minutes => minutes + ' min'
const byId = id => days.find(d => d.id === id)
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let days, ranks, track, done = new Set(), state, shown, toastTimer, lastAction, lastChange = -Infinity
let store, saving = false
let syncReviews = () => {}
const load = async url => {
  const response = await fetch(url)
  if (!response.ok) throw Error()
  return response.json()
}
function warning(message) {
  $('notice').hidden = false
  txt('notice', message)
}
function inform(message, undo=false) {
  clearTimeout(toastTimer)
  txt('message',message)
  toast.hidden = false
  $('undo').hidden = !undo
  toastTimer = setTimeout(() => {
    if (!toast.matches(':focus-within')) toast.hidden = true
  }, 6000)
}
function showArt(rank) {
  const box = $('art')
  if (box.dataset.id === rank.id) return
  box.dataset.id = rank.id
  const picture = document.createElement('picture')
  const source = document.createElement('source')
  source.media = '(max-width: 760px), (max-aspect-ratio: 9/10)'
  source.srcset = new URL(rank.mobileImage,manifest).href
  const img = document.createElement('img')
  img.alt = rank.altText
  img.fetchPriority = 'high'
  picture.append(source,img)
  img.onload = () => {
    if (box.dataset.id !== rank.id) return picture.remove()
    picture.classList.add('lit')
    for (const old of box.children) {
      if (old !== picture && old.classList.contains('lit')) {
        setTimeout(() => old.remove(),700)
      }
    }
  }
  img.onerror = () => {
    if (box.dataset.id === rank.id) {
      box.replaceChildren()
      box.dataset.id = ''
      warning('A arte não carregou. Você pode estudar normalmente ou recarregar a página.')
    }
  }
  box.append(picture)
  img.src = new URL(rank.desktopImage,manifest).href
  document.body.dataset.rank = rank.rank
  document.body.dataset.palette = rank.uiPalette
}
function sceneImage(rank) {
  const compact = matchMedia('(max-width:760px),(max-aspect-ratio:9/10)').matches
  return new URL(compact?rank.mobileImage:rank.desktopImage,manifest).href
}
let rankTimer, progressFrame
function showRankScene(from, rank, mode='promotion') {
  const sequence = mode==='sequence'
  const scene = $('rank-up'), art = $('rise-art')
  if (scene.open) return
  clearTimeout(rankTimer)
  cancelAnimationFrame(progressFrame)
  dismissLevel()
  const playlist = sequence ? ranks.slice(1,ranks.indexOf(state.rank)+1) : [rank]
  const duration = 3800
  const meter = $('scene-progress')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  meter.hidden = !sequence
  const preview = $('scene-preview')
  const hints = $('scene-hints')
  const touchHints = $('touch-hints')
  const mouseHints = $('mouse-hints')
  const toggleHints = $('toggle-hints')
  mouseHints.classList.toggle('single',playlist.length===1)
  let hold, suppressClick, previewButton, keyboardPreview
  function updateHints() {
    hints.hidden = !(hintPrefs.keyboard && previewButton && keyboardPreview)
    touchHints.hidden = !(hintPrefs.touch && previewButton && hold && !hold.mouse)
    mouseHints.hidden = !(hintPrefs.mouse && previewButton && !keyboardPreview && (!hold || hold.mouse))
  }
  function renderToggle() {
    toggleHints.classList.toggle('enabled',hintModes.some(mode=>hintPrefs[mode]))
    $('hint-undo').hidden = !previousHints || !!previousHints.redo
    $('hint-redo').hidden = !previousHints?.redo
  }
  const options = $('hint-options')
  let resumeAfterOptions = false
  function setHint(mode,enabled) {
    hintPrefs[mode] = enabled
    $('hint-'+mode).checked = enabled
    try {
      localStorage.setItem(hintsKey+'.'+mode,enabled ? 'on' : 'off')
      return true
    } catch { return false }
  }
  for (const mode of hintModes) {
    const input = $('hint-'+mode)
    input.checked = hintPrefs[mode]
    input.onchange = () => {
      if (previousHints) rememberHints(null)
      const saved = setHint(mode,input.checked)
      txt('hint-feedback',saved ? '' : 'Alteração válida só nesta sessão.')
      renderToggle()
      updateHints()
    }
  }
  const confirmation = $('hint-confirm')
  function showConfirmation(open,focus=true) {
    $('hint-settings').hidden = open
    confirmation.hidden = !open
    if (focus) $(open ? 'hint-cancel' : 'hint-reset').focus()
  }
  $('hint-reset').onclick = () => showConfirmation(true)
  $('hint-cancel').onclick = () => showConfirmation(false)
  $('hint-accept').onclick = () => {
    if (options.hidden || confirmation.hidden) return
    const changed = hintModes.some(mode=>!hintPrefs[mode])
    const stored = !changed || rememberHints({...hintPrefs})
    const saved = hintModes.map(mode=>setHint(mode,true))
    renderToggle()
    updateHints()
    showConfirmation(false)
    txt('hint-feedback',!saved.every(Boolean) ? 'Dicas ativadas só nesta sessão.' :
      stored ? 'Todas as dicas estão ativas.' : 'Desfazer disponível só nesta sessão.')
  }
  function applyHintHistory(redo) {
    if (!previousHints || !!previousHints.redo!==redo || options.hidden || !confirmation.hidden) return
    const saved = hintModes.map(mode=>setHint(mode,redo || previousHints[mode]))
    const stored = rememberHints({...previousHints,redo:!redo})
    renderToggle()
    updateHints()
    $('hint-reset').focus()
    const action = redo ? 'Restauração refeita' : 'Restauração desfeita'
    txt('hint-feedback',action+(stored && saved.every(Boolean) ? '.' : ' só nesta sessão.'))
  }
  $('hint-undo').onclick = () => applyHintHistory(false)
  $('hint-redo').onclick = () => applyHintHistory(true)
  function closeOptions(restoreFocus=true) {
    if (options.hidden) return
    options.hidden = true
    showConfirmation(false,false)
    toggleHints.setAttribute('aria-expanded','false')
    if (resumeAfterOptions && scene.open) resume()
    if (restoreFocus && scene.open) toggleHints.focus({preventScroll:true})
  }
  renderToggle()
  $('hint-done').onclick = () => closeOptions()
  toggleHints.onclick = () => {
    if (!options.hidden) return closeOptions()
    cancelGesture()
    resumeAfterOptions = !scene.classList.contains('paused')
    if (resumeAfterOptions) pause.click()
    txt('hint-feedback','')
    options.style.setProperty('--anchor',toggleHints.getBoundingClientRect().right+'px')
    options.hidden = false
    toggleHints.setAttribute('aria-expanded','true')
    $('hint-keyboard').focus({preventScroll:true})
  }
  scene.onfocusin = e => {
    if (e.target!==scene && !options.contains(e.target) && e.target!==toggleHints) closeOptions(false)
  }
  function hidePreview() {
    clearTimeout(hold?.timer)
    if ((hold?.resume || keyboardPreview?.resume) && scene.open && scene.classList.contains('paused')) resume()
    keyboardPreview = null
    previewButton?.classList.remove('previewing')
    hold = previewButton = null
    updateHints()
    preview.hidden = true
  }
  function showPreview(button,r) {
    if (!scene.open || !button.isConnected || !options.hidden) return
    const mouse = !keyboardPreview && (!hold || hold.mouse)
    if (mouse && (mouseHints.hidden || mouseHints.classList.contains('pressed')!==!!hold)) {
      mouseHints.classList.toggle('pressed',!!hold)
      txt('mouse-select',hold ? 'Solte para selecionar' : 'Clique para selecionar')
    }
    if (previewButton===button) return updateHints()
    previewButton?.classList.remove('previewing')
    previewButton = button
    updateHints()
    button.classList.add('previewing')
    preview.dataset.palette = r.uiPalette
    const thumbnail = new Image()
    thumbnail.alt = ''
    thumbnail.onerror = () => { thumbnail.hidden = true }
    thumbnail.src = sceneImage(r)
    preview.querySelector('img').replaceWith(thumbnail)
    txt('preview-rank','Rank '+r.rank)
    txt('preview-title',r.title)
    const rect = button.getBoundingClientRect()
    preview.style.setProperty('--anchor','calc('+(rect.left+rect.width/2)+'px - var(--half))')
    preview.hidden = false
  }
  function previewWithKeyboard(button,r,origin) {
    if (!keyboardPreview) {
      const returnTo = origin?.matches?.('button:enabled') && scene.contains(origin) && !meter.contains(origin) ? origin : pause
      keyboardPreview = {resume: !scene.classList.contains('paused'), returnTo}
      if (keyboardPreview.resume) pause.click()
    }
    showPreview(button,r)
  }
  hidePreview()
  const segments = sequence ? playlist.map((r,i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label','Ir à cena '+(i+1)+' de '+playlist.length+' · Rank '+r.rank+' · '+r.title)
    button.onpointerenter = e => {
      if (e.pointerType==='mouse' && !hold && !keyboardPreview) showPreview(button,r)
    }
    button.onpointerleave = e => {
      if (e.pointerType==='mouse' && !hold && !keyboardPreview && previewButton===button) hidePreview()
    }
    button.onfocus = e => {
      closeOptions(false)
      if (!hold && button.matches(':focus-visible')) previewWithKeyboard(button,r,e.relatedTarget)
    }
    button.onblur = e => {
      if (keyboardPreview && meter.contains(e.relatedTarget)) return
      if (previewButton===button && !hold) hidePreview()
    }
    button.oncontextmenu = e => {
      if (hold || suppressClick===button) e.preventDefault()
    }
    button.onclick = e => {
      hidePreview()
      if (suppressClick && e.detail!==0) return
      move(i-index)
    }
    const part = document.createElement('span')
    part.setAttribute('role','progressbar')
    part.setAttribute('aria-label','Evolução para o rank '+r.rank)
    part.append(document.createElement('i'))
    button.append(part)
    return button
  }) : []
  meter.replaceChildren(...segments)
  scene.classList.remove('paused')
  const pause = $('scene-pause'), next = $('scene-next'), prev = $('scene-prev')
  let index = 0, remaining, started, touch
  const canSwipe = sequence && playlist.length>1
  scene.classList.toggle('swipeable',canSwipe)
  $('sequence-controls').hidden = !sequence
  txt('scene-exit',sequence?'Sair':'Pular')
  function fill(button, fraction) {
    const part = button.firstChild
    const percent = Math.floor(fraction*100)
    part.firstChild.style.transform = 'scaleX('+fraction+')'
    if (part.getAttribute('aria-valuenow')!==String(percent)) part.setAttribute('aria-valuenow',percent)
  }
  function drawProgress() {
    if (!sequence || !scene.open) return
    const paused = scene.classList.contains('paused')
    const left = paused ? remaining : Math.max(0,remaining-(performance.now()-started))
    const fraction = 1-left/duration
    fill(segments[index],reduced.matches ? Math.floor(fraction*4)/4 : fraction)
    if (!paused && left>0) progressFrame = requestAnimationFrame(drawProgress)
  }
  function resume() {
    scene.classList.remove('paused')
    pause.querySelector('span').textContent = 'Pausar'
    started = performance.now()
    drawProgress()
    rankTimer = setTimeout(()=>move(1),remaining)
  }
  function play() {
    touch = null
    const paused = scene.classList.contains('paused')
    drawRankScene(index ? playlist[index-1] : from,playlist[index],mode!=='promotion')
    txt('scene-count',(index+1)+' / '+playlist.length)
    if (index===0 && document.activeElement===prev) pause.focus({preventScroll:true})
    prev.disabled = index===0
    next.querySelector('span').textContent = index===playlist.length-1?'Finalizar':'Próxima'
    next.classList.toggle('finish',index===playlist.length-1)
    if (!scene.open) scene.showModal()
    // When navigating while paused, show the revealed portrait, not the black opening frame.
    const offset = paused ? duration/2 : 0
    for (const animation of scene.getAnimations({subtree:true})) animation.currentTime = offset
    remaining = duration - offset
    segments.forEach((part,i)=>{
      if (i===index) part.setAttribute('aria-current','step')
      else part.removeAttribute('aria-current')
      fill(part,i<index?1:0)
    })
    if (paused) drawProgress()
    else resume()
  }
  function move(step) {
    if (!scene.open || index+step<0) return
    clearTimeout(rankTimer)
    cancelAnimationFrame(progressFrame)
    index += step
    if (index === playlist.length) scene.close()
    else play()
  }
  prev.onclick = () => move(-1)
  next.onclick = () => move(1)
  function segmentAt(x) {
    const bounds = meter.getBoundingClientRect()
    const target = Math.floor((x-bounds.left)*segments.length/bounds.width)
    return Math.max(0,Math.min(target,segments.length-1))
  }
  function previewSegment(target) {
    clearTimeout(hold.timer)
    if (!hold.mouse) {
      touchHints.classList.toggle('single',!canSwipe)
      const release = hold.dragging ? 'Solte para selecionar' : 'Solte para fechar a prévia'
      if ($('touch-release').textContent!==release) txt('touch-release',release)
    }
    if (!hold.mouse || hold.dragging) suppressClick = hold.button
    if (!scene.classList.contains('paused')) {
      hold.resume = true
      pause.click()
    }
    showPreview(segments[target],playlist[target])
  }
  scene.onpointerdown = sequence ? e => {
    if (options.contains(e.target)) return
    if (!options.hidden && !toggleHints.contains(e.target)) {
      closeOptions()
      if (!e.target.closest('button')) return
    }
    const mouse = e.pointerType==='mouse'
    if (mouse && (e.button!==0 || hold)) return
    suppressClick = null
    if (!mouse && e.pointerType!=='touch') return
    touch = null
    if (hold) suppressClick = hold.button
    if (!mouse || keyboardPreview) hidePreview()
    if (!e.isPrimary) return
    const button = e.target.closest('#scene-progress button')
    if (button) {
      if (e.isTrusted) button.setPointerCapture(e.pointerId)
      hold = {id:e.pointerId,x:e.clientX,y:e.clientY,button,mouse}
      if (mouse) previewSegment(segments.indexOf(button))
      else hold.timer = setTimeout(()=>previewSegment(segments.indexOf(button)),420)
      return
    }
    if (mouse) return
    if (e.target.closest('button,#sequence-controls,#scene-progress')) return
    touch = {id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp,moved:false}
  } : null
  scene.onpointermove = sequence ? e => {
    if (e.pointerId===hold?.id) {
      const dx = Math.abs(e.clientX-hold.x), dy = Math.abs(e.clientY-hold.y)
      if (!hold.dragging && Math.max(dx,dy)<=(hold.mouse ? 4 : 10)) return
      if (!canSwipe || (!hold.dragging && dy>dx) || dy>60) {
        suppressClick = hold.button
        hidePreview()
        return
      }
      hold.dragging = true
      previewSegment(segmentAt(e.clientX))
      return
    }
    if (e.pointerId===touch?.id && Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>10) touch.moved = true
  } : null
  function cancelGesture() {
    touch = null
    if (hold) suppressClick = hold.button
    hidePreview()
  }
  scene.onpointercancel = cancelGesture
  meter.onlostpointercapture = e => {
    if (e.pointerId===hold?.id) cancelGesture()
  }
  window.addEventListener('blur',cancelGesture)
  scene.onpointerup = sequence ? e => {
    if (e.pointerId===hold?.id) {
      const select = hold.dragging && Math.abs(e.clientY-hold.y)<=60
      hidePreview()
      if (select) move(segmentAt(e.clientX)-index)
      return
    }
    if (!scene.open || e.pointerId!==touch?.id) return
    const {x,y,start,moved} = touch
    touch = null
    const dx = e.clientX-x, dy = e.clientY-y
    if (!moved && Math.hypot(dx,dy)<=10 && e.timeStamp-start<=350) {
      pause.click()
      return
    }
    if (!canSwipe || x<22 || x>innerWidth-22 || Math.abs(dx)<48 || Math.abs(dx)<=1.5*Math.abs(dy)) return
    // Only the explicit finish control can end the sequence manually by advancing.
    if (dx<0 && index===playlist.length-1) return
    move(dx<0 ? 1 : -1)
  } : null
  pause.onclick = () => {
    if (scene.classList.contains('paused')) return resume()
    clearTimeout(rankTimer)
    remaining = Math.max(0,remaining-(performance.now()-started))
    scene.classList.add('paused')
    cancelAnimationFrame(progressFrame)
    drawProgress()
    pause.querySelector('span').textContent = 'Continuar'
  }
  // A fresh Escape outside preview mode keeps the dialog's native close action.
  scene.onkeydown = sequence ? event => {
    if (!scene.open || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const inMeter = meter.contains(event.target)
    if (event.key.toLowerCase()==='h') {
      event.preventDefault()
      if (!event.repeat) toggleHints.click()
      return
    }
    if (!options.hidden) {
      if (event.key==='Escape') {
        event.preventDefault()
        if (event.repeat) return
        if (!confirmation.hidden) showConfirmation(false)
        else closeOptions()
      }
      return
    }
    if (event.target===toggleHints && event.key===' ') return
    if (event.key==='Escape') {
      if (event.repeat || keyboardPreview || hold) event.preventDefault()
      if (event.repeat || (!keyboardPreview && !hold)) return
      const returnTo = keyboardPreview?.returnTo ?? pause
      cancelGesture()
      returnTo.focus({preventScroll:true})
      return
    }
    if (inMeter && event.key===' ') return
    let target
    if (event.key==='Home') target = 0
    else if (event.key==='End') target = segments.length-1
    else if (event.key==='ArrowDown' && !inMeter) target = index
    else if (inMeter && (event.key==='ArrowLeft' || event.key==='ArrowRight')) {
      const step = event.key==='ArrowLeft' ? -1 : 1
      target = Math.max(0,Math.min(segments.length-1,segments.indexOf(event.target)+step))
    }
    if (target!==undefined) {
      event.preventDefault()
      if (hold) return
      segments[target].focus({preventScroll:true})
      previewWithKeyboard(segments[target],playlist[target],event.target)
      return
    }
    const control = event.key==='ArrowLeft' ? prev :
      event.key==='ArrowRight' ? next : event.key===' ' ? pause : null
    if (!control) return
    event.preventDefault()
    if (!event.repeat) control.click()
  } : null
  scene.onclose = () => {
    window.removeEventListener('blur',cancelGesture)
    if (scene.open) return
    meter.onlostpointercapture = null
    closeOptions(false)
    scene.onfocusin = null
    hidePreview()
    scene.onkeydown = null
    scene.onpointerdown = scene.onpointermove = scene.onpointerup = scene.onpointercancel = null
    scene.classList.remove('swipeable')
    clearTimeout(rankTimer)
    cancelAnimationFrame(progressFrame)
    meter.replaceChildren()
    art.replaceChildren()
    scene.classList.remove('paused')
  }
  play()
}
function drawRankScene(from, rank, replay) {
  const scene = $('rank-up'), art = $('rise-art')
  scene.dataset.palette = rank.uiPalette
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
  const portrait = r => {
    const img = new Image()
    img.alt = ''
    img.src = sceneImage(r)
    img.onerror = () => img.remove()
    return img
  }
  art.replaceChildren(portrait(from),portrait(rank))
  txt('rise-rank','Rank '+from.rank+' → '+rank.rank)
  txt('rise-title',rank.title)
  txt('rise-note',replay ? 'Reprise · '+rank.requiredProgress+'% da jornada' :
    state.count+' / 155 missões · Nível '+pad(state.level)+' · '+num(state.xp)+' XP')
  if (!reduced) {
    for (let n=0;n<32;n++) {
      const spark = document.createElement('i')
      spark.style.left = (n*37%100)+'%'
      spark.style.bottom = (n*17%70)+'%'
      spark.style.animationDelay = (0.55+n%11*.14)+'s'
      art.append(spark)
    }
  }
}
let celebrationTimer
function dismissLevel() {
  clearTimeout(celebrationTimer)
  const banner = $('level-up')
  banner.hidePopover?.()
  banner.hidden = true
}
function celebrateLevel(previousLevel) {
  if (state.level <= previousLevel) return
  dismissLevel()
  const banner = $('level-up')
  const parent = document.querySelector('dialog[open]') || document.body
  parent.append(banner)
  banner.hidden = false
  banner.showPopover?.()
  txt('new-level','Nível '+pad(state.level))
  celebrationTimer = setTimeout(dismissLevel,2600)
}
function refreshScore() {
  const previousLevel = state?.level
  const previousRank = state?.rank
  state = track.measure(done,store.reviews)
  if ($('rank-up').open && previousRank !== state.rank) $('rank-up').close()
  if (previousLevel && previousLevel !== state.level) dismissLevel()
  const {count,xp,level,reviewXp,remaining} = state
  const meter = $('xp-meter')
  const label = remaining ? 'Faltam '+num(remaining)+' XP' : 'Nível máximo'
  txt('xp-level','Nível '+pad(level))
  txt('xp-remaining',label)
  meter.setAttribute('aria-valuemax',LEVEL_XP)
  meter.setAttribute('aria-valuenow',LEVEL_XP-remaining)
  meter.setAttribute('aria-valuetext','Nível '+level+' · '+label+(remaining?' para o nível '+(level+1):''))
  meter.style.setProperty('--earned',(LEVEL_XP-remaining)*100/LEVEL_XP+'%')
  txt('level','Nível ' + pad(level))
  txt('xp',num(xp) + ' XP')
  document.querySelector('.stats').setAttribute('aria-label','Nível '+pad(level)+' '+num(xp)+' XP · Progresso e backup')
  txt('ev-heading','Nível ' + pad(level)+' · '+num(xp)+' XP')
  txt('saved',count+' de 155 missões concluídas · '+num(xp)+' XP no total')
  txt('review-saved',store.reviews.size+' de 512 revisões concluídas · '+num(reviewXp)+' XP em revisões')
  txt('review-score',num(reviewXp)+' XP em revisões')
}
function progress() {
  const {count, current, rank, percent, cycle} = state
  const active = current || days.at(-1)
  showArt(rank)
  txt('rank','Rank ' + rank.rank)
  txt('name',rank.title)
  txt('chapter','Capítulo ' + roman[active.chapter-1])
  txt('chapterName',active.chapterName)
  txt('total',count + ' / 155 missões')
  txt('percent',percent + '%')
  $('meter').setAttribute('aria-valuenow',count)
  $('meter').style.setProperty('--pct',count*100/155+'%')
  $('ticks').innerHTML = ranks.slice(1,-1).map(r => '<i class="'+(count*100 >= r.requiredProgress*155?'hit':'')+'" style="left:'+r.requiredProgress+'%"></i>').join('')
  const next = ranks[ranks.indexOf(rank)+1]
  txt('next',next ? 'Próximo rank · ' + next.rank : 'Rank máximo')
  const last = byId([...done].at(-1))
  $('last').innerHTML = last ? '<button id="revert">'+icon('back')+'Desfazer dia '+pad(last.day)+'</button>' : 'Progresso geral'
  if (last) $('revert').onclick = () => toggle(last)
  document.querySelector('.trail').hidden = false
  const title = cycle === 12 ? ' · Título conquistado — Desbravador' : ''
  txt('cycle','Ciclo inicial · '+cycle+' de 12 missões'+title)
  const unlocked = ranks.indexOf(rank)
  $('replay-hint').hidden = unlocked > 0
  $('play-all').hidden = unlocked < 1
  $('swipe-hint').hidden = unlocked < 1
  $('swipe-help').hidden = unlocked < 2
  txt('scene-total',unlocked+(unlocked===1?' cena':' cenas'))
  $('ranks').innerHTML = ranks.map((r,i) => {
    const replay = i>0 && i<=unlocked ? `<button data-replay="${r.id}" aria-haspopup="dialog" aria-label="Rever evolução para o rank ${r.rank}">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3 17 10 6 17Z"/></svg>Rever</button>` : ''
    return `<li class="${rank===r?'here':''}"><b>${r.rank}</b><span lang="en">${r.title}</span><small>${rank===r?'Atual':r.requiredProgress+'%'}</small>${replay}</li>`
  }).join('')
}
function renderSteps(d) {
  const r = d.review
  const recall = r ? `<section class="recall" aria-labelledby="recall-title">
    <div class="caption">Revisão ${r.round} de 2 · Sobre o dia ${pad(r.source)} · ${duration(r.minutes)}</div>
    <h2 id="recall-title">${escape(r.title)}</h2>
    <p><b>Responda de memória.</b> ${escape(r.question)}</p>
    <details><summary>Conferir resposta${icon('arrow')}</summary><p>${escape(r.answer)}</p></details>
  </section>` : ''
  // A revisão ocupa o início do primeiro bloco, dentro do tempo da missão.
  const steps = d.steps.map(([minutes,text],i) => {
    const remaining = i === 0 && r ? minutes - r.minutes : minutes
    return '<li><b>'+duration(remaining)+'</b><span>'+escape(text)+'</span></li>'
  }).join('')
  const links = d.links.map(({url,label,section,en},i) =>
    '<a target="_blank" rel="noopener noreferrer" href="'+escape(url)+'"><span><b>'+(i?'':'Principal · ')+escape(label)+(en?' · EN':'')+'</b>'+escape(section)+'</span>'+icon('up')+'</a>').join('')
  const pause = d.minutes >= 90 ? '<small>Se quiser, faça uma pausa antes da revisão final.</small>' : ''
  $('steps').innerHTML = recall+'<ol>'+steps+'</ol>'+pause+'<h2>Materiais de estudo</h2>'+links
  $('intro').innerHTML = '<b>Se tiver 10 min</b> '+escape(d.short)
}
function mission(d) {
  $('return-index').hidden = true
  shown = d
  const complete = done.has(d?.id)
  const preview = state.current !== d
  const final = !d
  const rest = d && !d.minutes
  const available = d?.minutes > 0
  $('steps').hidden = true
  $('guide').setAttribute('aria-expanded','false')
  $('guide').hidden = $('read').hidden = !available
  $('finish').hidden = final || rest
  $('today').hidden = !preview || final
  txt('today',state.current?'Voltar para hoje':'Voltar à conquista')
  document.querySelector('.meta').hidden = !available
  txt('title', final ? 'Jornada concluída' : d.title)
  $('title').classList.toggle('long',$('title').textContent.length>23)
  $('dayline').innerHTML = '<i></i>' + (final ? '155 missões · 100%' : 'Dia '+pad(d.day)+' <span>/ 180</span>' + (complete?' · Concluída':preview?' · Consulta':''))
  if (final || rest) {
    txt('intro',final?'Você completou os nove capítulos e alcançou o Rank Monarca. Releia qualquer missão pelo mapa.':'Uma pausa no percurso. Retome quando quiser, sem perder seu progresso.')
    return
  }
  if ($('guide-label')) txt('guide-label',d.review?'Passos e revisão':'Passos e apoio')
  txt('subject',d.subject)
  txt('time',duration(d.minutes))
  txt('intro',d.intro || d.steps[0][1])
  $('read').href = d.links[0].url
  $('read').title = d.links[0].label + ' · '+d.links[0].section
  $('en').hidden = !d.links[0].en
  $('finish').innerHTML = complete ? icon('back')+'Desfazer missão' : icon('check')+'Concluir missão'
}
function weekItems(part) {
  return part.map(d => {
    const current = d === state.current
    const complete = done.has(d.id)
    const kind = current?'current':complete?'complete':d.minutes?'':'rest'
    const status = current?'Atual':complete?'Concluída':d.minutes?duration(d.minutes):'Pausa'
    return '<li class="'+kind+'"><a href="#inicio" data-day="'+d.day+'"><i>'+(complete?icon('check'):'')+'</i><span>Dia '+pad(d.day)+'</span><strong>'+escape(d.title)+'</strong><small>'+status+'</small></a></li>'
  }).join('')
}
function atlas() {
  const box = $('weeks')
  const open = new Set([...box.querySelectorAll('details[open]')].map(el => el.id))
  const active = state.current || days.at(-1)
  box.replaceChildren()
  for (let i=0;i<26;i++) {
    const part = days.slice(i*7,i*7+7)
    const start = part[0]
    if (start.chapter !== days[i*7-1]?.chapter) {
      const h = document.createElement('h3')
      h.innerHTML = '<span>'+roman[start.chapter-1]+'</span>'+escape(start.chapterName)
      box.append(h)
    }
    const week = document.createElement('details')
    week.id = 'semana-'+(i+1)
    const count = part.filter(d => done.has(d.id)).length
    const total = part.filter(d => d.minutes).length
    week.innerHTML = '<summary><span>Semana '+pad(i+1)+'</span><b>'+escape(start.week)+'</b><small>'+count+' / '+total+'</small>'+icon('arrow')+'</summary><ol></ol>'
    const fill = () => week.lastChild.innerHTML = week.open ? weekItems(part) : ''
    week.open = part.includes(active) || open.has(week.id)
    fill()
    week.ontoggle = fill
    box.append(week)
    if (i === 1) {
      const note = document.createElement('p')
      note.textContent = $('cycle').textContent
      box.append(note)
    }
  }
}
function toTop(saveMap = false) {
  if (location.hash) {
    const method = saveMap && location.hash === '#mapa' ? 'pushState' : 'replaceState'
    history[method](null, '', location.pathname)
  }
  $('missao').focus({preventScroll:true})
  window.scrollTo({top:0,behavior:'instant'})
}
async function update(edits, replacement, reviewEdits) {
  if (saving) return false
  saving = true
  $('missao').setAttribute('aria-busy','true')
  let ok
  try {
    ok = await store.save(edits, replacement, reviewEdits)
  } finally {
    saving = false
    $('missao').removeAttribute('aria-busy')
  }
  done = store.done
  render()
  toTop()
  return ok
}
function render() {
  refreshScore()
  syncReviews()
  progress()
  mission(state.current)
  atlas()
}
async function toggle(d, action='revert') {
  const now = performance.now()
  if (saving || !d?.minutes || (action === lastAction && now - lastChange < 650)) return
  lastAction = action
  lastChange = now
  const before = state
  const undo = done.has(d.id)
  if (!await update([[d.id,!undo]])) return
  if (!undo && state.rank !== before.rank) showRankScene(before.rank,state.rank)
  else if (!undo) celebrateLevel(before.level)
  const rest = days[d.day]?.minutes === 0 ? ' · Dia '+pad(d.day+1)+' de descanso' : ''
  const promoted = state.rank !== before.rank ? ' · Rank '+state.rank.rank+' — '+state.rank.title : ''
  const first = state.cycle === 12 && before.cycle < 12 ? ' · 12/12 · Desbravador' : ''
  const without = new Set(done)
  without.delete(d.id)
  const earned = state.xp - track.measure(without,store.reviews).xp
  inform('Dia '+pad(d.day)+(undo?' desfeito':' concluído · +'+earned+' XP'+rest+promoted+first),!undo)
  if (!undo && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('fill').animate([{boxShadow:'0 0 16px 3px var(--glow)'},{boxShadow:'none'}],700)
  }
}
function transfer() {
  const dialog = $('recover')
  let pending, confirm = false, snapshot
  const prompt = () => {
    txt('load-heading',confirm?'Substituir progresso?':pending.size+' de 155 missões')
    const total = new Set([...done,...pending]).size
    txt('summary',confirm ?
      'Você vai trocar o progresso atual pelo arquivo de '+pending.size+' missões. Isso pode remover conclusões.' :
      'Você já concluiu '+done.size+'. Ao mesclar, ficará com '+total+' missões únicas.')
    $('summary').textContent += pending.reviews
      ? ' Revisões após a operação: '+(confirm ? pending.reviews.size : new Set([...store.reviews,...pending.reviews]).size)+'.'
      : ' O arquivo não contém marcações de revisão. As atuais serão preservadas.'
    txt('replace',confirm?'Confirmar substituição':'Substituir')
    $('merge').hidden = confirm
    $('original').hidden = !store.volatile || store.snapshot == null
    if (confirm) $('cancel').focus()
  }
  $('cancel').onclick = () => dialog.close()
  window.addEventListener('storage',e => {
    if (e.key !== KEY || !e.newValue || saving) return
    try {
      const previous = shown
      const browsing = previous && previous !== state.current
      const stepsOpen = !$('steps').hidden
      const valid = store.refresh()
      if (!valid || (serialize(store.done) === serialize(done) && !dialog.open)) {
        refreshScore()
        syncReviews()
        return
      }
      done = store.done
      render()
      if (browsing) mission(previous)
      if (stepsOpen && shown === previous) {
        renderSteps(shown)
        $('guide').setAttribute('aria-expanded','true')
        $('steps').hidden = false
      }
      if (dialog.open) {
        confirm = false
        prompt()
      }
      inform('Progresso atualizado em outra aba.')
    } catch {
      warning('Dados inválidos em outra aba. Seu progresso nesta página foi mantido.')
    }
  })
  function download(text, filename) {
    const a = document.createElement('a')
    a.download = filename
    a.href = URL.createObjectURL(new Blob([text],{type:'application/json'}))
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  all('[data-export]').forEach(el => el.onclick = () =>
    download(serialize(done,store.reviews),'ascension-progresso.json'))
  $('original').onclick = () => download(store.snapshot,'ascension-original.json')
  all('[data-import]').forEach(el => el.onclick = () => $('file').click())
  $('file').onchange = async e => {
    const file = e.target.files[0]
    if (!file) return
    $('file').value = ''
    $('backup').close()
    try {
      if (file.size>LIMIT) throw Error()
      pending = track.read(await file.text())
      confirm = false
      prompt()
      dialog.showModal()
    } catch {
      inform('Arquivo inválido. Seu progresso foi mantido.')
    }
  }
  const apply = async replace => {
    dialog.close()
    const ok = replace
      ? await update([], {ids:pending,snapshot,reviews:pending.reviews})
      : await update([...pending].map(id=>[id,true]),undefined,Array.from(pending.reviews || [],id=>[id,true]))
    if (!ok) return inform('Substituição cancelada. Confira o histórico e importe novamente.')
    inform('Progresso importado · '+done.size+' de 155 missões')
  }
  $('merge').onclick = () => apply(false)
  $('replace').onclick = () => {
    if (confirm) return apply(true)
    snapshot = store.snapshot
    confirm = true
    prompt()
  }
}
function reviewBody(r) {
  if (r.evidence) return '<p>'+escape(r.evidence)+'</p>'
  const q = days[r.day-1].review
  return `<p><b>${escape(q.title)}</b>\n${escape(q.question)}</p><details class="solution"><summary>Conferir resposta ${icon('arrow')}</summary><p>${escape(q.answer)}</p></details>`
}
async function saveReview(id, checked) {
  if (saving) return false
  const previousLevel = state.level
  saving = true
  try {
    await store.save([],undefined,[[id,checked]])
  } finally {
    saving = false
  }
  if (serialize(done)!==serialize(store.done)) {
    done = store.done
    render()
  } else {
    refreshScore()
    syncReviews()
  }
  if (checked) celebrateLevel(previousLevel)
  return true
}
function quickReviews(retry) {
  const panel = $('quick-panel'), toggle = $('quick-toggle'), choice = $('quick-choice')
  const finish = $('quick-done'), undo = $('quick-undo'), tabs = all('[data-queue]')
  let queues, mode, current, last, pressed, lastClick = -Infinity
  function display(entry) {
    $('quick-rate').hidden = !entry
    $('quick-task').hidden = !entry
    $('quick-empty').hidden = !!entry
    if (current === entry) return
    current = entry
    if (!entry) return
    choice.value = entry.id
    const {item,r,number} = entry
    $('quick-content').innerHTML = `<small>${escape(item.subject)} · Dia ${pad(r.day)} · ${number}ª revisão</small><h2>${escape(item.topic)}</h2>${reviewBody(r)}`
  }
  function refresh() {
    if (panel.hidden || !queues) return
    mode ??= queues.today.length || !queues.late.length ? 'today' : 'late'
    for (const tab of tabs) {
      tab.setAttribute('aria-pressed',tab.dataset.queue===mode)
      tab.querySelector('span').textContent = queues[tab.dataset.queue].length
    }
    const list = queues[mode]
    txt('quick-empty',mode==='late'?'Nenhuma revisão atrasada.':'Nenhuma revisão pendente para hoje.')
    const selected = list.includes(current) ? current : list[0]
    choice.replaceChildren(...list.map(e=>new Option('Dia '+pad(e.r.day)+' · '+e.item.topic,e.id)))
    if (selected) choice.value = selected.id
    choice.hidden = $('quick-next').hidden = list.length < 2
    display(selected)
    if (last && !store.reviews.has(last.id)) last = null
    undo.parentElement.hidden = !last
    if (last) txt('quick-feedback','+'+REVIEW_XP+' XP · '+last.number+'ª revisão do dia '+pad(last.r.day)+' concluída · '+last.item.topic)
    $('quick-warning').hidden = !store.volatile
  }
  toggle.onclick = () => {
    panel.hidden = !panel.hidden
    toggle.setAttribute('aria-expanded',!panel.hidden)
    if (panel.hidden) {
      toggle.scrollIntoView({block:'nearest'})
      return
    }
    mode = null
    if (!queues) {
      txt('quick-empty','Carregando revisões…')
      retry()
    }
    refresh()
    toggle.scrollIntoView({block:'start'})
  }
  for (const tab of tabs) tab.onclick = () => {
    lastClick = -Infinity
    mode = tab.dataset.queue
    refresh()
  }
  choice.onchange = () => display(queues[mode][choice.selectedIndex])
  $('quick-next').onclick = () => display(queues[mode][(choice.selectedIndex+1)%choice.length])
  finish.onpointerdown = () => { pressed = current }
  finish.onpointercancel = () => { pressed = null }
  finish.onkeydown = e => {
    if (e.key!=='Enter' && e.key!==' ') return
    if (e.repeat) e.preventDefault()
    else pressed = current
  }
  finish.onclick = async e => {
    const target = pressed || current
    pressed = null
    if (!target || target!==current || saving || e.detail>1 || performance.now()-lastClick<600) return
    lastClick = performance.now()
    last = target
    await saveReview(target.id,true)
    if (!current && !panel.hidden) undo.focus()
    else if (panel.getBoundingClientRect().top < 0 && !panel.hidden) toggle.scrollIntoView({block:'start'})
  }
  undo.onclick = async () => {
    if (!last || saving) return
    const target = last
    current = null
    last = null
    lastClick = -Infinity
    await saveReview(target.id,false)
    mode = queues.today.includes(target) ? 'today' : 'late'
    refresh()
    if (queues[mode].includes(target)) display(target)
    if (!panel.hidden) (current ? finish : toggle).focus()
  }
  return lists => {
    queues = lists
    refresh()
  }
}
function reviewIndex() {
  const dialog = $('reviews'), results = $('results')
  const onlyPending = $('pending'), period = $('period')
  const search = $('search'), subject = $('discipline'), group = $('group')
  const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  let items, loading, previous, searchedDay
  const shortcuts = all('[data-reviews]')
  const links = $('quick-reviews')
  const updateQuick = quickReviews(() => { loading ??= loadIndex() })
  let entries
  const compact = matchMedia('(max-width:760px),(max-aspect-ratio:9/10)')
  function placeShortcuts() {
    if (compact.matches) $('dayline').before(links)
    else $('steps').after(links)
  }
  compact.addEventListener('change',placeShortcuts)
  placeShortcuts()
  function periodOf(day) {
    const today = state.current?.day ?? days.length + 1
    return day < today ? 'late' : day === today ? 'today' : 'future'
  }
  function syncShortcuts() {
    const queues = {late:[],today:[]}
    for (const entry of entries) {
      if (!store.reviews.has(entry.id)) queues[periodOf(entry.r.day)]?.push(entry)
    }
    updateQuick(queues)
    for (const button of shortcuts) {
      const key = button.dataset.reviews
      const count = queues[key].length
      button.removeAttribute('title')
      button.querySelector('strong').textContent = count
      const label = key==='late' ? (count===1?'atrasada':'atrasadas') : 'do dia'
      if (key==='late') button.querySelector('span').textContent = label
      button.setAttribute('aria-label',count+(count===1?' revisão ':' revisões ')+label+' · Ver pendentes')
    }
  }
  function matchesPeriod(day, checked) {
    if (onlyPending.checked && checked) return false
    if (!period.value) return true
    if (searchedDay && day !== searchedDay) return false
    return periodOf(day) === period.value && !(period.value === 'late' && checked)
  }
  function syncItem(el) {
    const x = items[el.dataset.index]
    const checked = [1,2].map(n=>store.reviews.has(x.id+'-'+n))
    const complete = checked.every(Boolean)
    const visible = [x.first,x.second].map((r,i)=>matchesPeriod(r.day,checked[i]))
    el.hidden = !visible.some(Boolean)
    const dates = el.querySelector('small')
    const labels = [x.first,x.second].map((r,i)=>pad(r.day)+(checked[i]?' ✓':''))
    dates.textContent = pad(x.source)
    labels.forEach((label,i) => {
      dates.append(' → ')
      if (period.value && visible[i]) {
        const match = document.createElement('strong')
        match.textContent = label
        dates.append(match)
      } else dates.append(label)
    })
    dates.setAttribute('aria-label','Prática no dia '+x.source+checked.map((ok,i)=>', revisão '+(i+1)+' no dia '+(i?x.second.day:x.first.day)+(ok?' concluída':' pendente')).join(''))
    dates.classList.toggle('finished',complete)
    el.querySelectorAll('[data-review]').forEach((box,i) => {
      box.checked = store.reviews.has(box.dataset.review)
      box.closest('.stage').hidden = !visible[i]
      box.nextElementSibling.textContent = box.checked?'Concluída · '+REVIEW_XP+' XP':'Marcar como concluída · +'+REVIEW_XP+' XP'
    })
    return visible.filter(Boolean).length
  }
  syncReviews = () => {
    txt('reference-day',state.current?'Dia '+pad(state.current.day)+' do plano':'Plano concluído')
    $('index-warning').hidden = !store.volatile
    txt('index-warning',store.volatile?'Salvamento indisponível. Exporte o progresso antes de sair.':'')
    if (!items) return
    syncShortcuts()
    if (!results.firstElementChild) return
    let count = 0, reviews = 0
    for (const el of results.querySelectorAll('.item')) {
      reviews += syncItem(el)
      if (!el.hidden) count++
    }
    const total = period.value ? (reviews===1?'1 revisão':reviews+' revisões') : (count===1?'1 item':count+' itens')
    txt('count',total+' · '+store.reviews.size+'/512 '+(period.value?'concluídas no total':'revisões concluídas'))
    txt('no-results',period.value?'Nenhuma revisão neste período com os filtros atuais.':onlyPending.checked?'Nenhuma revisão pendente nesta seleção.':'Nenhum item encontrado. Tente outro assunto ou limpe os filtros.')
    $('no-results').hidden = count>0
  }
  syncReviews()
  function renderList() {
    if (!items) return
    const query = normalize(search.value.trim())
    const day = query.match(/^(?:dia\s*)?(\d{1,3})$/)
    searchedDay = day ? Number(day[1]) : null
    const matches = items.filter(x => {
      if (subject.value && x.subject !== subject.value) return false
      const red = x.subject === 'Redação'
      if (group.value === 'obj' ? red : group.value === 'red' ? !red : group.value && x.group !== group.value) return false
      if (day) return [x.source,x.first.day,x.second.day].includes(Number(day[1]))
      return query.split(/\s+/).every(word => x.key.includes(word))
    })
    results.innerHTML = matches.map(x =>
      `<details class="item" data-index="${x.index}"><summary>
        <span>${escape(x.code)}</span><b>${escape(x.topic)}</b>
        <small aria-label="Prática e revisões nos dias ${x.source}, ${x.first.day} e ${x.second.day}">${pad(x.source)} → ${pad(x.first.day)} → ${pad(x.second.day)}</small>
        ${icon('arrow')}</summary></details>`
    ).join('') + '<p id="no-results" hidden></p>'
    syncReviews()
    results.scrollTop = 0
  }
  // Build the evidence only when a topic is expanded.
  results.addEventListener('toggle', e => {
    const el = e.target
    if (!el.matches('.item')) return
    if (!el.open) {
      el.querySelectorAll('details').forEach(answer => answer.open = false)
      return
    }
    if (el.children.length>1) return
    const x = items[el.dataset.index]
    const visit = (label,n) => `<button data-visit="${n}">${label} · Dia ${pad(n)} ${icon('up')}</button>`
    const evidence = (r,i) => {
      const gap = r.day - (i ? x.first.day : x.source)
      const body = reviewBody(r)
      return `<div class="stage">${visit('Revisão '+(i+1),r.day)}<small>${gap} dias depois</small>${body}
        <label class="review-check"><input type="checkbox" data-review="${x.id}-${i+1}" aria-label="Marcar como concluída a revisão ${i+1} de ${escape(x.topic)} · ${REVIEW_XP} XP"><span></span></label></div>`
    }
    el.insertAdjacentHTML('beforeend',`<div class="stages"><div class="stage">${visit('Prática',x.source)}<small>${escape(x.subject)}</small><p>${escape(days[x.source-1].title)}</p></div>${[x.first,x.second].map(evidence).join('')}</div>`)
    syncItem(el)
  },true)
  results.onchange = async e => {
    const box = e.target
    if (!box.matches('[data-review]')) return
    if (saving) return syncReviews()
    const el = box.closest('.item')
    await saveReview(box.dataset.review,box.checked)
    if (onlyPending.checked || period.value === 'late') {
      let next = el
      while (next && next.hidden) next = next.nextElementSibling
      if (!next?.matches('.item')) {
        next = el.previousElementSibling
        while (next && next.hidden) next = next.previousElementSibling
      }
      const target = next?.querySelector('summary') || onlyPending
      target.focus()
    }
  }
  results.onclick = e => {
    const button = e.target.closest('[data-visit]')
    if (!button) return
    previous = button
    dialog.close()
    mission(days[Number(button.dataset.visit)-1])
    $('return-index').hidden = false
    toTop()
    $('guide').click()
  }
  search.oninput = renderList
  onlyPending.onchange = syncReviews
  period.onchange = () => {
    syncReviews()
    results.scrollTop = 0
  }
  const incompatible = () => subject.value && group.value &&
    (subject.value==='Redação') !== ['red','novo','ok'].includes(group.value)
  subject.onchange = () => {
    if (incompatible()) group.value = ''
    renderList()
  }
  group.onchange = () => {
    if (incompatible()) subject.value = ''
    renderList()
  }
  $('clear-index').onclick = () => {
    onlyPending.checked = false
    search.value = subject.value = group.value = period.value = ''
    renderList()
    search.focus()
  }
  async function loadIndex() {
    txt('count','Carregando índice…')
    try {
      const data = await load('./revisoes.json')
      items = data.map((x,index) => ({...x,index,key:normalize([x.code,x.topic,x.subject,x.topic.includes('7.3.4 —')?'caneta':''].join(' '))}))
      entries = items.flatMap(item=>[item.first,item.second].map((r,i)=>({
        item,r,number:i+1,id:item.id+'-'+(i+1)
      }))).sort((a,b)=>a.r.day-b.r.day)
      for (const name of new Set(items.map(x=>x.subject))) subject.add(new Option(name,name))
      if (dialog.open) renderList()
      else syncShortcuts()
    } catch {
      txt('quick-empty','Falha ao carregar. Feche e abra Revisar para tentar novamente.')
      for (const button of shortcuts) {
        button.querySelector('strong').textContent = '—'
        button.title = 'Contagem indisponível. Clique para tentar novamente.'
      }
      txt('count','Falha ao carregar. Feche e abra o índice para tentar novamente.')
    } finally { loading = null }
  }
  function showReviews(filter) {
    if (filter) {
      previous = null
      search.value = subject.value = group.value = ''
      period.value = filter
      onlyPending.checked = true
      dialog.scrollTop = 0
    }
    if (!items) loading ??= loadIndex()
    else if (filter || !results.firstElementChild) renderList()
    else if (previous?.isConnected) previous.focus({preventScroll:true})
  }
  for (const button of shortcuts) button.onclick = () => {
    button.focus({preventScroll:true})
    dialog.showModal()
    showReviews(button.dataset.reviews)
  }
  loading = loadIndex()
  return showReviews
}
function bind() {
  txt('review-rate',REVIEW_XP+' XP')
  txt('quick-rate','+'+REVIEW_XP+' XP')
  const showReviews = reviewIndex()
  all('[data-today]').forEach(a => a.onclick = e => {
    e.preventDefault()
    mission(state.current)
    toTop()
  })
  $('weeks').onclick = e => {
    const target = e.target.closest('[data-day]')
    if (!target) return
    e.preventDefault()
    mission(days[Number(target.dataset.day)-1])
    toTop(true)
  }
  $('guide').onclick = () => {
    const open = $('steps').hidden
    if (open) {
      toast.hidden = true
      renderSteps(shown)
    } else txt('intro',shown.steps[0][1])
    $('guide').setAttribute('aria-expanded',open)
    $('steps').hidden = !open
    if (open) $('title').scrollIntoView({block:'start'})
    else toTop()
  }
  // A different tab can advance the reused button between press and release.
  const finish = $('finish')
  let pressed
  const remember = () => {
    pressed = {day:shown, complete:done.has(shown?.id)}
  }
  finish.onpointerdown = remember
  finish.onpointercancel = () => { pressed = null }
  finish.onkeydown = e => {
    if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) remember()
  }
  finish.onclick = () => {
    const intent = pressed
    pressed = null
    if (intent && (shown !== intent.day || done.has(shown?.id) !== intent.complete)) {
      inform('O progresso mudou em outra aba. Confira a missão antes de continuar.')
      return
    }
    toggle(shown,'mission')
  }
  $('undo').onclick = () => toggle(byId([...done].at(-1)))
  toast.querySelector('.x').onclick = () => toast.hidden = true
  $('play-all').onclick = () => {
    if (ranks.indexOf(state.rank)<1) return
    $('play-all').focus({preventScroll:true})
    showRankScene(ranks[0],ranks[1],'sequence')
  }
  $('ranks').onclick = e => {
    const button = e.target.closest('[data-replay]')
    if (!button) return
    const index = ranks.findIndex(r=>r.id===button.dataset.replay)
    if (index<1 || index>ranks.indexOf(state.rank)) return
    button.focus({preventScroll:true})
    showRankScene(ranks[index-1],ranks[index],'replay')
  }
  all('[data-open]').forEach(b => b.onclick = () => {
    b.focus({preventScroll:true})
    $(b.dataset.open).showModal()
    if (b.dataset.open === 'reviews') showReviews()
  })
  all('dialog').forEach(el => {
    el.querySelector('.x').onclick = () => el.close()
    el.onclick = e => {
      if (e.target !== el) return
      const r = el.getBoundingClientRect()
      if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) el.close()
    }
  })
  transfer()
}
async function start() {
  ;[days,ranks] = await Promise.all([load('./roadmap.json'),load(manifest)])
  track = journey(days,ranks)
  store = progressStore(track.read, message => {
    $('notice').hidden = !message
    txt('notice',message)
  })
  done = store.done
  window.addEventListener('beforeunload',e => {
    if (!saving && !store.volatile) return
    e.preventDefault()
    e.returnValue = true
  })
  render()
  bind()
  if (location.hash === '#mapa') $('mapa').scrollIntoView()
}
start().catch(() => {
  txt('title','Falha ao carregar a jornada')
  document.querySelector('.meta').hidden = true
  $('intro').innerHTML = '<a href="./">Tentar novamente</a>'
})
