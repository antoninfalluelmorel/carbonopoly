// Équipes robots : elles jouent dans le navigateur de l'animateur, avec les mêmes règles
// (chaque décision passe par applyAction, comme celles des équipes humaines).
//
// Trois niveaux :
// - facile : joue « à l'ancienne ». Accepte tous ses contrats, achète l'argile la moins chère
//   sans regarder le carbone, n'achète que des usines à gaz, joue ses cartes dès qu'il les a.
// - moyen : remplit ses usines, refuse les contrats à plafond qu'il ne peut pas tenir, choisit
//   ses fournisseurs pour tenir ses plafonds, passe à l'électrique quand il en a les moyens.
// - expert : prévoit sa capacité, compte le prix du carbone dans ses achats, remplace ses usines
//   à gaz dès que c'est rentable, enchérit plus haut sur l'argile bas carbone, joue ses cartes au
//   bon moment et vise l'équipe en tête avec ses coups bas.

import { FACTORIES, PARAMS } from './data'
import type { FactoryType } from './data'
import { roundsOf,
  EV, applyAction, cardBlocked, cardDef, clayCount, contractDrawCost, factoryPrice, hasReg, isReady,
  marketPrice, maxClayUseful, minPriceFor, phaseOf, round2, score,
} from './engine'
import type { Action, BotLevel, Contract, GameState, Offer, TeamState } from './engine'

export const BOT_LEVELS: { id: BotLevel; name: string; desc: string }[] = [
  { id: 'facile', name: 'Facile', desc: "Joue à l'ancienne : argile la moins chère, usines à gaz, ignore le carbone." },
  { id: 'moyen', name: 'Moyen', desc: 'Tient ses plafonds carbone et passe à l’électrique quand il peut.' },
  { id: 'expert', name: 'Expert', desc: 'Compte le prix du carbone, anticipe et cible l’équipe en tête.' },
]
export const BOT_NAMES = ['Argilator', 'Brique-o-Tron', 'Four Automatique', 'Terracyborg', 'Robobrique', 'Kiln 3000']
export const botLevelName = (l: BotLevel) => BOT_LEVELS.find(x => x.id === l)?.name ?? l

type Rnd = () => number

// ---------- estimations ----------

const factoryCo2 = (types: FactoryType[]) => types.reduce((a, f) => a + FACTORIES[f].co2, 0)
const types = (t: TeamState) => t.factories.map(f => f.type)
const roundsLeft = (s: GameState) => roundsOf(s) - s.round + 1 // année en cours comprise
const capPerFactory = (s: GameState) => (s.event === 'canicule' ? EV.caniculeCap(s) : PARAMS.factoryCapacity)

/** Ratio carbone attendu (t/brique) avec ces usines, n argiles transformées dont le carbone total est clayT. */
const ratioOf = (fCo2: number, n: number, clayT: number) => (n > 0 ? (fCo2 + clayT) / n : Infinity)

const open = (t: TeamState) => t.contracts.filter(c => c.status !== 'delivered')
const committed = (t: TeamState) => open(t).filter(c => c.status === 'accepted').reduce((a, c) => a + c.bricks, 0)
/** Plafond le plus strict des contrats acceptés (null : aucun). */
function tightestCap(t: TeamState) {
  const caps = open(t).filter(c => c.status !== 'pending' && c.cap != null).map(c => c.cap!)
  return caps.length ? Math.min(...caps) : null
}

/** Argiles bas carbone que l'on peut espérer obtenir (t moyen), selon le niveau. */
function hopedClayT(level: BotLevel) {
  if (level === 'facile') return 4
  // Plutôt Carrière locale (1,5 t) ; l'expert sait que ReTerre ou Argile Verte existent.
  return level === 'expert' ? 1.25 : 1.75
}

// ---------- usines ----------

interface FactoryPlan { buyGaz: number; buyElec: number; sell: string[] }

function planFactories(s: GameState, t: TeamState, level: BotLevel): FactoryPlan {
  const plan: FactoryPlan = { buyGaz: 0, buyElec: 0, sell: [] }
  const cap = capPerFactory(s)
  const need = committed(t) - t.bricks
  const elec = factoryPrice(s, t, 'elec')
  const gaz = FACTORIES.gaz.price
  const left = roundsLeft(s)
  const n = t.factories.length

  if (level === 'facile') {
    if (need > n * cap && n < MAX_FACTORIES.facile && left >= 2 && extraFactory(s, t, level, t.cash)) plan.buyGaz = 1
    return plan
  }

  // Réserve pour acheter l'argile de l'année et payer le fonctionnement.
  const reserve = Math.max(need, n * cap) * 4 + 6
  const capped = tightestCap(t)
  if (level === 'moyen') {
    const wantMore = need > n * cap && n < MAX_FACTORIES.moyen
    const wantGreen = capped != null && ratioOf(factoryCo2(types(t)), n * cap, n * cap * 1.5) > capped
    if ((wantMore || wantGreen) && left >= 2 && extraFactory(s, t, level, t.cash)) plan.buyElec = 1
    return plan
  }

  // Expert : remplace le gaz par l'électrique tant que c'est rentable sur les années restantes.
  const gazIds = t.factories.filter(f => f.type === 'gaz').map(f => f.id)
  let cash = t.cash
  let count = n
  const worth = left >= 3 || (left >= 2 && (capped != null || hasReg(s, 'quotas')))
  while (worth && plan.buyElec < 2 && gazIds.length > plan.sell.length) {
    const resale = gaz / 2
    if (cash - elec + resale < reserve) break
    plan.buyElec++; plan.sell.push(gazIds[plan.sell.length]); cash += resale - elec
  }
  // Plus de capacité si les contrats le demandent et qu'il reste assez d'années.
  if (need > count * cap && left >= 2 && count < MAX_FACTORIES.expert) {
    if (extraFactory(s, t, level, cash)) { plan.buyElec++; cash -= elec; count++ }
  }
  // Une usine de trop (capacité inutilisée deux fois de suite) : on revend une usine à gaz.
  const last = t.history[t.history.length - 1]
  const spare = gazIds.filter(id => !plan.sell.includes(id))
  if (last && spare.length && count - plan.sell.length > 1 && (last.bricks ?? 0) <= (count - 1) * cap - 2 && need <= (count - 1) * cap) {
    plan.sell.push(spare[0])
  }
  return plan
}

/**
 * Usines sur lesquelles le robot peut compter cette année, pour choisir ses contrats avant la
 * phase Usines : celles qu'il a (après le plan de l'expert), plus une usine de plus s'il peut se
 * l'offrir et qu'il reste assez d'années pour l'amortir.
 */
function expectedFactories(s: GameState, t: TeamState, level: BotLevel): FactoryType[] {
  let f: FactoryType[] = types(t)
  let cash = t.cash
  if (level === 'expert') {
    const p = planFactories(s, t, level)
    f = [...t.factories.filter(x => !p.sell.includes(x.id)).map(x => x.type), ...Array(p.buyGaz).fill('gaz'), ...Array(p.buyElec).fill('elec')]
    cash -= p.buyGaz * FACTORIES.gaz.price + p.buyElec * factoryPrice(s, t, 'elec') - p.sell.length * FACTORIES.gaz.price / 2
  }
  return f.length < MAX_FACTORIES[level] && roundsLeft(s) >= 2 && extraFactory(s, t, level, cash) ? [...f, extraFactory(s, t, level, cash)!] : f
}

const MAX_FACTORIES: Record<BotLevel, number> = { facile: 2, moyen: 3, expert: 4 }
/** Usine que le robot achèterait pour gagner en capacité (null : il ne peut pas). */
function extraFactory(s: GameState, t: TeamState, level: BotLevel, cash: number): FactoryType | null {
  const reserve = (t.factories.length + 1) * capPerFactory(s) * 3 + 6
  // Le robot moyen ou expert n'ajoute plus que de l'électrique ; le facile reste au gaz.
  if (level !== 'facile') return cash - factoryPrice(s, t, 'elec') >= reserve ? 'elec' : null
  return cash - FACTORIES.gaz.price >= reserve ? 'gaz' : null
}

// ---------- contrats ----------

/** Marge de sécurité sur les plafonds carbone (une Panne ou une argile manquée fait vite déraper). */
const SAFETY: Record<BotLevel, number> = { facile: 0, moyen: 0.3, expert: 0.3 }

function contractOk(s: GameState, t: TeamState, c: Contract, level: BotLevel, room: number, rnd: Rnd): boolean {
  if (c.bricks > room + (level === 'facile' ? 1 : 0)) return false
  if (c.cap == null) return true
  // Le robot facile ne calcule pas son ratio : il refuse les clients les plus exigeants et tente sa chance avec les autres.
  if (level === 'facile') return c.cap >= 4 && rnd() < 0.5
  const f = expectedFactories(s, t, level)
  const n = Math.max(1, Math.min(f.length * capPerFactory(s), committed(t) + c.bricks + 2))
  return ratioOf(factoryCo2(f), n, n * hopedClayT(level)) <= c.cap - SAFETY[level] + 1e-9
}

function doContracts(s: GameState, id: string, level: BotLevel, rnd: Rnd): GameState {
  const capacity = () => {
    const t = s.teams[id]
    return expectedFactories(s, t, level).length * capPerFactory(s) + t.bricks
  }
  const decidePending = () => {
    for (const c of s.teams[id].contracts.filter(x => x.status === 'pending')) {
      const t = s.teams[id]
      const ok = contractOk(s, t, c, level, capacity() - committed(t), rnd)
      s = act(s, id, { type: 'contract', choice: ok ? 'accept' : 'refuse', uid: c.uid })
    }
  }
  decidePending()
  if (level === 'facile') {
    // Il pioche parfois un contrat de plus, sans trop compter.
    if (rnd() < 0.3 && contractDrawCost(s.teams[id]) <= 1) { s = act(s, id, { type: 'contract', choice: 'draw' }); decidePending() }
    return s
  }
  const maxCost = level === 'expert' ? 2 : 1
  for (let guard = 0; guard < PARAMS.maxContractDraws; guard++) {
    const t = s.teams[id]
    const room = capacity() - committed(t)
    if (room < (level === 'expert' ? 2 : 3)) break
    const cost = contractDrawCost(t)
    if (cost > maxCost || t.plan.draws >= PARAMS.maxContractDraws || t.cash < cost + 20) break
    const before = t.contracts.length
    s = act(s, id, { type: 'contract', choice: 'draw' })
    if (s.teams[id].contracts.length === before) break
    decidePending()
  }
  // Toujours au moins un contrat : sinon on garde le plus petit sans plafond… ou on pioche.
  return s
}

// ---------- enchères ----------

function planBids(s: GameState, t: TeamState, level: BotLevel, rnd: Rnd): Offer[] {
  const capacity = maxClayUseful(s, t)
  const held = clayCount(t)
  const need = Math.max(0, committed(t) - t.bricks)
  const target = Math.max(0, Math.max(need, capacity) - held)
  if (!target) return []
  const co2 = s.co2Price / 1000
  const tight = level === 'facile' ? null : tightestCap(t)
  const cap = tight == null ? null : tight - SAFETY[level]
  const sups = s.suppliers.filter(x => x.qty > 0).map(x => {
    const min = minPriceFor(x, t)
    let premium: number
    if (level === 'facile') premium = Math.round(rnd() * 2) / 4
    else if (level === 'moyen') premium = 0.5
    else premium = 0.75 + (x.t <= 1.5 ? 0.5 : 0)
    const price = round2(min + premium)
    // Coût réel vu par le robot : l'expert compte le carbone et le reporting.
    const t2 = x.t
    const real = price + x.surcharge + (level === 'expert' ? t2 * co2 * roundsLeft(s) * 0.5 + (!x.data && hasReg(s, 'reporting') ? 0.6 : 0) : 0)
    return { sup: x, price, real, t: t2 }
  })
  const byCost = [...sups].sort((a, b) => a.real - b.real || a.t - b.t)
  const pick = new Map<string, number>()
  let left = target
  for (const x of byCost) {
    const q = Math.min(x.sup.qty, left)
    if (q > 0) { pick.set(x.sup.id, q); left -= q }
    if (!left) break
  }
  // Tenir le plafond carbone : remplacer l'argile la plus émettrice par une plus propre.
  if (cap != null) {
    const fCo2 = factoryCo2(types(t))
    const heldT = t.clay.reduce((a, l) => a + l.qty * l.t, 0)
    const ratio = () => {
      let n = held, ct = heldT
      for (const [sid, q] of pick) { n += q; ct += q * sups.find(x => x.sup.id === sid)!.t }
      return ratioOf(fCo2, Math.min(n, capacity), ct)
    }
    const clean = [...sups].sort((a, b) => a.t - b.t)
    for (let guard = 0; guard < 30 && ratio() > cap; guard++) {
      const dirty = [...pick.keys()].map(sid => sups.find(x => x.sup.id === sid)!).sort((a, b) => b.t - a.t)[0]
      const better = clean.find(x => x.t < dirty.t && (pick.get(x.sup.id) ?? 0) < x.sup.qty)
      if (!better) break
      pick.set(dirty.sup.id, pick.get(dirty.sup.id)! - 1)
      if (!pick.get(dirty.sup.id)) pick.delete(dirty.sup.id)
      pick.set(better.sup.id, (pick.get(better.sup.id) ?? 0) + 1)
    }
  }
  // L'expert se couvre : une argile de plus chez le fournisseur propre suivant, au cas où il serait servi en second.
  if (level === 'expert') {
    const extra = [...sups].sort((a, b) => a.t - b.t || a.price - b.price).find(x => (pick.get(x.sup.id) ?? 0) < x.sup.qty && x.sup.data)
    if (extra) pick.set(extra.sup.id, (pick.get(extra.sup.id) ?? 0) + 1)
  }
  // Ne pas dépasser la trésorerie (moins une réserve pour le fonctionnement de l'an prochain).
  const keep = level === 'facile' ? 0 : t.factories.length * 4
  let budget = Math.max(0, t.cash - keep)
  const offers: Offer[] = []
  for (const x of [...sups].sort((a, b) => a.t - b.t)) {
    const q0 = pick.get(x.sup.id) ?? 0
    const unit = x.price + x.sup.surcharge
    const q = Math.min(q0, Math.floor((budget + 1e-9) / unit))
    if (q > 0) { offers.push({ supplier: x.sup.id, price: x.price, qty: q }); budget -= q * unit }
  }
  return offers
}

// ---------- finance ----------

/** Emprunts : à 10 % par an, les robots remboursent dès qu'ils peuvent. */
function doFinance(s: GameState, id: string, level: BotLevel): GameState {
  const t = s.teams[id]
  const debt = t.debt ?? 0
  if (debt <= 0) return s
  const reserve = t.factories.length * capPerFactory(s) * (level === 'expert' ? 3 : 4) + 8
  const n = Math.min(Math.round(debt / PARAMS.loanStep), Math.floor((t.cash - reserve) / PARAMS.loanStep))
  return n > 0 ? act(s, id, { type: 'loan', tranches: -n }) : s
}

// ---------- livraison ----------

function doDelivery(s: GameState, id: string, level: BotLevel): GameState {
  const t0 = s.teams[id]
  const pass = (c: Contract) => c.cap == null || (t0.ratio != null && t0.ratio <= c.cap)
  // Contrats qui échoueront de toute façon d'abord (ils ne prennent pas de briques), puis les plus chers.
  const order = open(t0).sort((a, b) => Number(pass(a)) - Number(pass(b)) || (b.price + b.missing) - (a.price + a.missing))
  for (const c of order) s = act(s, id, { type: 'deliver', uid: c.uid })
  const t = s.teams[id]
  let sell = t.bricks
  if (level === 'expert' && s.round < roundsOf(s) && marketPrice(s) < 7) sell = Math.max(0, t.bricks - 2)
  return act(s, id, { type: 'sell', qty: sell })
}

// ---------- cartes ----------

function pickTarget(s: GameState, t: TeamState, level: BotLevel, rnd: Rnd): string | undefined {
  const others = s.teamIds.filter(x => x !== t.id && !s.teams[x].flags.coupRecu)
  if (!others.length) return undefined
  if (level === 'expert') return others.sort((a, b) => score(s, s.teams[b]).total - score(s, s.teams[a]).total)[0]
  return others[Math.floor(rnd() * others.length)]
}

/** Faut-il jouer cette carte maintenant ? (null : la garder) */
function cardMove(s: GameState, t: TeamState, cardId: string, level: BotLevel, rnd: Rnd): Partial<Action> | null {
  const ph = phaseOf(s).id
  const def = cardDef(cardId)
  if (level === 'facile') {
    // Le robot facile joue ses cartes dès qu'il peut, une fois sur deux.
    if (rnd() < 0.5) return null
    if (cardId === 'cadre' && (ph !== 'livraison' || t.bricks < 3)) return null
    if (cardId === 'blueon') return { qty: t.cash >= 7 ? 2 : 0 }
    return {}
  }
  const smart = level === 'expert'
  switch (cardId) {
    case 'veille': return {}
    case 'rd': return roundsLeft(s) >= 3 && t.cash >= (smart ? 30 : 40) ? {} : null
    case 'audit': return ph === 'usines' ? {} : null
    case 'aide': return ph === 'usines' && planFactories(s, t, level).buyElec > 0 ? {} : null
    case 'ecosource': case 'negociation': return ph === 'encheres' ? {} : null
    case 'donnee': return ph === 'encheres' && s.suppliers.some(x => !x.data) && !(smart && tightestCap(t) != null && hasReg(s, 'donnees')) ? {} : null
    case 'reemploi': return ph === 'encheres' ? {} : null
    case 'blueon': {
      if (ph !== 'encheres') return null
      const room = maxClayUseful(s, t) - clayCount(t)
      const q = Math.min(2, room, Math.floor((t.cash - 15) / 3.5))
      return q > 0 ? { qty: q } : null
    }
    case 'acv': return ph === 'production' && clayCount(t) >= 3 ? {} : null
    case 'fidele': return ph === 'livraison' && open(t).some(c => c.cap != null && t.ratio != null && t.ratio <= c.cap) ? {} : null
    case 'cadre': {
      if (ph !== 'livraison') return null
      const needed = open(t).filter(c => c.cap == null || (t.ratio != null && t.ratio <= c.cap)).reduce((a, c) => a + c.bricks, 0)
      return t.bricks - needed >= 3 ? {} : null
    }
    case 'panne': case 'rupture': return ph === 'production' ? {} : null
    // Fait monter les prix de tout le monde : intéressant quand on a déjà son argile.
    case 'flambee': return ph === 'usines' && clayCount(t) >= (smart ? maxClayUseful(s, t) / 2 : 1) ? {} : null
    case 'denonciation': case 'enjolivee': return ph === 'livraison' || (!smart && ph === 'encheres') ? {} : null
  }
  return def.until && ph === def.until ? {} : null
}

function playCards(s: GameState, id: string, level: BotLevel, rnd: Rnd): GameState {
  for (const card of [...s.teams[id].hand]) {
    const t = s.teams[id]
    if (!t.hand.some(c => c.uid === card.uid) || cardBlocked(s, t, card.id)) continue
    const move = cardMove(s, t, card.id, level, rnd)
    if (!move) continue
    const a: Action = { type: 'play_card', card: card.uid, qty: (move as { qty?: number }).qty }
    if (cardDef(card.id).needsTarget) {
      a.target = pickTarget(s, t, level, rnd)
      if (!a.target) continue
    }
    s = act(s, id, a)
  }
  return s
}

// ---------- tour d'un robot ----------

function act(s: GameState, id: string, a: Action): GameState {
  const r = applyAction(s, id, a)
  return r.ok ? r.state : s
}

const stamp = (s: GameState) => `${s.round}:${s.phase}`

/** Le robot a-t-il encore quelque chose à faire dans cette phase ? */
export function botPending(s: GameState, id: string): boolean {
  const t = s.teams[id]
  return !!t?.bot && !s.finished && t.botPhase !== stamp(s)
}

/** Fait jouer un robot pour la phase en cours (une fois par phase). */
export function playBot(prev: GameState, id: string, rnd: Rnd = Math.random): GameState {
  if (!botPending(prev, id)) return prev
  const level = prev.teams[id].bot!
  let s = prev
  const ph = phaseOf(s).id
  if (ph === 'pioche') {
    const t = s.teams[id]
    const buy = level === 'expert' ? t.cash >= 25 : level === 'moyen' ? t.cash >= 40 && rnd() < 0.5 : rnd() < 0.5
    if (buy) s = act(s, id, { type: 'extra_card' })
  }
  // Cartes à jouer avant la décision de la phase (Audit avant les usines, EcoSource avant les offres…).
  s = playCards(s, id, level, rnd)
  const t = s.teams[id]
  if (!isReady(s, t) || ph === 'contrats' || ph === 'finance') {
    switch (ph) {
      case 'finance': s = act(doFinance(s, id, level), id, { type: 'finance_done' }); break
      case 'contrats': s = doContracts(s, id, level, rnd); break
      case 'usines': s = act(s, id, { type: 'factories', ...planFactories(s, t, level) }); break
      case 'encheres': s = act(s, id, { type: 'bids', offers: planBids(s, t, level, rnd) }); break
      case 'production': s = act(s, id, { type: 'production', clay: clayCount(t) }); break
      case 'livraison': s = doDelivery(s, id, level); break
    }
  }
  if (s === prev) s = structuredClone(prev)
  s.teams[id].botPhase = stamp(s)
  return s
}

/** Fait jouer tous les robots qui n'ont pas encore joué cette phase. */
export function playBots(s: GameState, rnd: Rnd = Math.random): GameState {
  for (const id of s.order) s = playBot(s, id, rnd)
  return s
}

export const botIds = (s: GameState) => s.teamIds.filter(id => s.teams[id].bot)
