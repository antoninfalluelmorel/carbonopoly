// Moteur de règles de Carbonopoly (Script de jeu v2).
// L'état de la partie est une simple donnée ; chaque fonction renvoie un nouvel état.
// Il tourne dans le navigateur de l'animateur, qui fait autorité.

import {
  BILAN_QUESTIONS, BONUS_SUPPLIER, CLIENTS, CONTRACT_DECKS, EVENTS, FACTORIES, LAUNCH_EVENT, PARAMS,
  PHASES, PIOCHE, REGULATIONS, SUPPLIERS,
} from './data'
import type { ClientKind, FactoryType, PhaseId, SupplierDef } from './data'

export interface Factory { id: string; type: FactoryType }
export interface ClayLot { supplier: string; name: string; qty: number; t: number }
export interface Contract {
  uid: string; kind: ClientKind; name: string; bricks: number; price: number
  cap: number | null; missing: number; extra?: boolean
  status?: 'pending' | 'accepted' | 'delivered'
}
export interface Card { uid: string; id: string }
export interface Offer { supplier: string; price: number; qty: number }
export interface Delivery {
  contract: string; name: string; status: 'livré' | 'incomplet' | 'plafond dépassé'
  delivered: number; income: number; penalty: number; bonus: number
}
export interface RoundRecord {
  round: number; cash: number; co2Round: number; co2Total: number; bricks: number
  ratio: number | null; income: number; penalties: number; market: number
  // Ajoutés après la première version : absents des parties plus anciennes.
  flows?: Flows; co2By?: Co2By; clay?: number; bricksStock?: number; gaz?: number; elec?: number
  share?: number // cours de bourse (public)
  clayIn?: number; soldContract?: number; soldMarket?: number // briques et argile de l'année
}
/** Mouvements de trésorerie de l'année, par poste (k€, signés : + recette, − dépense). */
export const FLOW_KEYS = ['ventes', 'marche', 'argile', 'usines', 'fonctionnement', 'cartes', 'penalites', 'emprunts', 'interets', 'autres'] as const
export type FlowKey = typeof FLOW_KEYS[number]
export type Flows = Record<FlowKey, number>
/** CO2 de l'année par origine (t). */
export const CO2_KEYS = ['usines', 'argile', 'cartes', 'autres'] as const
export type Co2Key = typeof CO2_KEYS[number]
export type Co2By = Record<Co2Key, number>
export const emptyFlows = (): Flows => ({ ventes: 0, marche: 0, argile: 0, usines: 0, fonctionnement: 0, cartes: 0, penalites: 0, emprunts: 0, interets: 0, autres: 0 })
export const emptyCo2 = (): Co2By => ({ usines: 0, argile: 0, cartes: 0, autres: 0 })
/** Niveau d'une équipe robot (jouée par le navigateur de l'animateur). */
export type BotLevel = 'facile' | 'moyen' | 'expert'
export interface TeamState {
  id: string; name: string; color: string; seat: number; players: string[]
  bot?: BotLevel
  botPhase?: string // « année:phase » où le robot a déjà joué
  cash: number; factories: Factory[]; clay: ClayLot[]; bricks: number
  co2Round: number; co2Total: number; co2Extra: number
  contracts: Contract[]; hand: Card[]
  flags: {
    acv: boolean; rd: boolean; fidele: boolean; ecosource: boolean; panne: boolean
    denonce: boolean; coupRecu: boolean; extraDraw: boolean; boughtNoData: boolean
    elecDiscount: number
    audit?: boolean; nego?: boolean; donnee?: boolean
  }
  bids: Offer[]
  plan: {
    draws: number; financeDone?: boolean; factoriesDone: boolean
    bidsDone: boolean; bidSeq: number; clay: number | null; sold: number | null
  }
  produced: number; ratio: number | null
  deliveries: Delivery[]
  debt?: number // emprunts en cours (k€)
  sentiment?: number // part d'aléatoire du cours de bourse
  year?: { flows: Flows; co2: Co2By; clayIn?: number }
  peek: string | null
  history: RoundRecord[]
  messages: { at: number; text: string; tone: 'info' | 'ok' | 'err' }[]
}
export interface SupplierOffer extends SupplierDef { surcharge: number }
export interface AuctionLine { team: string; supplier: string; price: number; asked: number; served: number }
export interface LogEntry { at: number; round: number; text: string }
export interface GameState {
  round: number
  phase: number // index dans PHASES
  phaseStartedAt: number
  started: boolean
  finished: boolean
  co2Price: number
  firstSeat: number
  order: string[] // ordre des équipes ce tour
  teamIds: string[] // ordre des sièges
  rounds?: number // nombre d'années de la partie
  clayHike?: number // cartes « Flambée des cours de l'argile » jouées cette année
  plays?: { round: number; team: string; card: string; target?: string }[] // cartes jouées (public, comme sur une table)
  regulations: string[]
  regDrawn: string | null
  event: string
  decks: { contracts: Contract[][]; reg: string[]; event: string[]; pioche: Card[]; discard: Card[] }
  suppliers: SupplierOffer[]
  auction: AuctionLine[] | null
  teams: Record<string, TeamState>
  log: LogEntry[]
  seq: number
}

// ---------- utilitaires ----------

export const round2 = (n: number) => Math.round(n * 100) / 100
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

function shuffle<T>(a: T[], rnd: () => number): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

const uid = (s: GameState, p: string) => `${p}${++s.seq}`

export const phaseOf = (s: GameState) => PHASES[s.phase]
export const yearOf = (round: number) => PARAMS.firstYear + round - 1
export const hasReg = (s: GameState, id: string) => s.regulations.includes(id)
export const regDef = (id: string) => REGULATIONS.find(r => r.id === id)!
export const eventDef = (id: string) => (id === LAUNCH_EVENT.id ? LAUNCH_EVENT : EVENTS.find(e => e.id === id)!)
export const cardDef = (id: string) => PIOCHE.find(c => c.id === id)!

function log(s: GameState, text: string) {
  s.log.push({ at: Date.now(), round: s.round, text })
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300)
}
function gotClay(t: TeamState, q: number) {
  if (t.year) t.year.clayIn = (t.year.clayIn ?? 0) + q
}

/** Briques de l'année : coût de revient (argile + fonctionnement des usines), prix moyen, marge. */
export function brickStats(r: { flows?: Flows; bricks: number; soldContract?: number; soldMarket?: number }) {
  const f = r.flows ?? emptyFlows()
  const sold = (r.soldContract ?? 0) + (r.soldMarket ?? 0)
  const cost = -(f.argile + f.fonctionnement)
  const unitCost = r.bricks > 0 ? cost / r.bricks : null
  const unitPrice = sold > 0 ? (f.ventes + f.marche) / sold : null
  const margin = unitCost != null && unitPrice != null ? unitPrice - unitCost : null
  const rate = margin != null && unitPrice ? margin / unitPrice : null
  return { sold, cost, unitCost, unitPrice, margin, rate }
}
/** Les mêmes chiffres cumulés sur toute la partie. */
export function brickTotals(h: RoundRecord[]) {
  const flows = emptyFlows()
  for (const r of h) if (r.flows) for (const k of FLOW_KEYS) flows[k] += r.flows[k]
  const tot = {
    flows, bricks: h.reduce((a, r) => a + r.bricks, 0), clayIn: h.reduce((a, r) => a + (r.clayIn ?? 0), 0),
    soldContract: h.reduce((a, r) => a + (r.soldContract ?? 0), 0), soldMarket: h.reduce((a, r) => a + (r.soldMarket ?? 0), 0),
  }
  return { ...tot, ...brickStats(tot) }
}

function tell(t: TeamState, text: string, tone: 'info' | 'ok' | 'err' = 'info') {
  t.messages.push({ at: Date.now(), text, tone })
  if (t.messages.length > 150) t.messages.splice(0, t.messages.length - 150)
}
const k = (n: number) => `${round2(n).toLocaleString('fr-FR')} k€`

// ---------- règles dérivées ----------

/** Nombre d'années de la partie (réglé à la création, 6 par défaut). */
export const roundsOf = (s: { rounds?: number }) => s.rounds ?? PARAMS.rounds
/**
 * Où en est la partie, ramené à une partie de 6 ans (1 à 6, avec décimales) : les paquets de contrats,
 * la force des événements, l'offre d'argile et les questions du bilan suivent cette progression,
 * quel que soit le nombre d'années choisi.
 */
export const progress = (s: { round: number; rounds?: number }) => {
  const n = roundsOf(s)
  return n <= 1 ? 6 : 1 + ((s.round - 1) * 5) / (n - 1)
}
export const stageOf = (s: { round: number; rounds?: number }) => Math.round(progress(s))
type RoundCtx = { round: number; rounds?: number }
/** Les événements se durcissent (ou s'améliorent) au fil des années : 1 (début), 2 (milieu), 3 (dernière année). */
export const eventLevel = (c: RoundCtx) => (c.round >= roundsOf(c) ? 3 : stageOf(c) <= 3 ? 1 : 2)
export const EV = {
  gazMult: (c: RoundCtx) => [2, 2.5, 3][eventLevel(c) - 1],
  subvention: (c: RoundCtx) => [10, 15, 20][eventLevel(c) - 1],
  caniculeCap: (c: RoundCtx) => [3, 3, 2][eventLevel(c) - 1],
  penurie: (c: RoundCtx) => [1, 2, 3][eventLevel(c) - 1],
  secheresse: (c: RoundCtx) => [2, 1, 0][eventLevel(c) - 1],
  verte: (c: RoundCtx) => [3, 4, 5][eventLevel(c) - 1],
  demande: (_c: RoundCtx) => 7, // « Demande en hausse » : 7 k€ la brique (équilibrage du 17/12)
  salon: (c: RoundCtx) => [1, 1, 2][eventLevel(c) - 1],
  bce: (c: RoundCtx) => [0.15, 0.2, 0.25][eventLevel(c) - 1],
}
/** Effet d'un événement l'année donnée (texte affiché aux joueurs). */
export function eventText(id: string, round: RoundCtx): string {
  const hard = eventLevel(round) >= 2
  switch (id) {
    case 'gaz': return `Le fonctionnement des usines à gaz est multiplié par ${String(EV.gazMult(round)).replace('.', ',')} cette année.`
    case 'tension': return hard ? 'Terra Import ne livre pas cette année, et Argiles du Centre propose moitié moins.' : 'Terra Import ne livre pas cette année.'
    case 'penurie': return `Chaque fournisseur offre ${EV.penurie(round)} argile${EV.penurie(round) > 1 ? 's' : ''} de moins.`
    case 'canicule': return `Chaque usine transforme ${EV.caniculeCap(round)} argiles au plus cette année.`
    case 'secheresse': return EV.secheresse(round) ? `La carrière locale n'offre que ${EV.secheresse(round)} argile${EV.secheresse(round) > 1 ? 's' : ''}${hard ? ', et ReTerre 2 au plus' : ''}.` : "La carrière locale n'offre rien, et ReTerre 2 argiles au plus."
    case 'nouveau': return `Argile Verte s'installe : ${EV.verte(round)} argiles à 1 t, prix minimum ${String(BONUS_SUPPLIER.min).replace('.', ',')} k€.`
    case 'salon': return `Chaque équipe pioche ${EV.salon(round)} carte${EV.salon(round) > 1 ? 's' : ''} gratuite${EV.salon(round) > 1 ? 's' : ''} de plus.`
    case 'subvention': return `Une usine électrique achetée cette année coûte ${EV.subvention(round)} k€ de moins.`
    case 'demande': return `Le marché achète les briques ${EV.demande(round)} k€ au lieu de ${PARAMS.marketPrice} k€.`
    case 'bce': return `Les intérêts des emprunts passent à ${Math.round(EV.bce(round) * 100)} % cette année (au lieu de ${Math.round(PARAMS.loanRate * 100)} %).`
    case 'baisse': return `Le marché achète les briques ${PARAMS.marketPriceLow} k€ au lieu de ${PARAMS.marketPrice} k€.`
    default: return eventDef(id)?.effect ?? ''
  }
}

export function gasRunCost(s: GameState) {
  let c = FACTORIES.gaz.run + (hasReg(s, 'quotas') ? 2 : 0)
  if (s.event === 'gaz') c *= EV.gazMult(s)
  return c
}
export function runCost(s: GameState, type: FactoryType) {
  return type === 'gaz' ? gasRunCost(s) : FACTORIES.elec.run
}
export function factoryPrice(s: GameState, t: TeamState, type: FactoryType) {
  if (type === 'gaz') return FACTORIES.gaz.price
  let p = FACTORIES.elec.price
  if (s.event === 'subvention') p -= EV.subvention(s)
  p -= t.flags.elecDiscount
  return Math.max(0, p)
}
/** Argiles que chaque usine peut transformer, et si elle produit 1 brique de plus (ACV, R&D). */
export function factoryCaps(s: GameState, t: TeamState): { cap: number; bonus: boolean }[] {
  const base = s.event === 'canicule' ? EV.caniculeCap(s) : PARAMS.factoryCapacity
  const caps = t.factories.map(() => ({ cap: base, bonus: t.flags.rd }))
  if (t.flags.panne && caps.length) caps[caps.length - 1].cap = Math.min(caps[caps.length - 1].cap, 2)
  if (t.flags.acv && !t.flags.rd) {
    const i = caps.findIndex(c => c.cap >= 3)
    if (i >= 0) caps[i].bonus = true
  }
  return caps
}
/** Une usine « bonus » qui transforme au moins 3 argiles produit 1 brique de plus. */
export const BONUS_MIN = 3
/** Briques produites et argiles consommées pour `clay` argiles disponibles. */
export function produce(s: GameState, t: TeamState, clay: number) {
  let left = clay, bricks = 0
  const caps = factoryCaps(s, t).sort((a, b) => Number(b.bonus) - Number(a.bonus) || b.cap - a.cap)
  for (const c of caps) {
    if (left <= 0) break
    const n = Math.min(c.cap, left)
    bricks += n + (c.bonus && n >= BONUS_MIN ? 1 : 0); left -= n
  }
  return { bricks, used: clay - left }
}
/** Capacité normale et ce qui la réduit cette année (événement, coup bas), pour l'infobulle. */
export function capacityMods(s: GameState, t: TeamState): { base: number; mods: { label: string; delta: number }[] } {
  const n = t.factories.length
  const base = n * PARAMS.factoryCapacity
  const mods: { label: string; delta: number }[] = []
  let per = PARAMS.factoryCapacity
  if (s.event === 'canicule' && n) {
    per = EV.caniculeCap(s)
    mods.push({ label: `Canicule : ${per} argiles max par usine`, delta: (per - PARAMS.factoryCapacity) * n })
  }
  if (t.flags.panne && n && per > 2) mods.push({ label: "Panne d'usine : une usine limitée à 2 argiles", delta: 2 - per })
  return { base, mods }
}
export function maxClayUseful(s: GameState, t: TeamState) {
  return factoryCaps(s, t).reduce((a, c) => a + c.cap, 0)
}
export const clayCount = (t: TeamState) => t.clay.reduce((a, l) => a + l.qty, 0)
export const factoryValue = (t: TeamState) => t.factories.reduce((a, f) => a + FACTORIES[f.type].price, 0)
export function score(s: GameState, t: TeamState) {
  const carbon = (t.co2Total * s.co2Price) / 1000
  const debt = t.debt ?? 0
  return { cash: t.cash, factories: factoryValue(t) / 2, carbon, debt, total: round2(t.cash + factoryValue(t) / 2 - carbon - debt) }
}

function currentSuppliers(s: GameState): SupplierOffer[] {
  const n = s.teamIds.length
  // Quantités prévues pour 4 équipes, ramenées au nombre d'équipes ; moins de fournisseurs à 2 équipes.
  // L'offre grandit chaque année, comme la demande des clients.
  const grow = 1 + PARAMS.supplyGrowth * (progress(s) - 1)
  const scale = (q: number) => Math.max(1, Math.ceil((q * n * grow) / 4))
  let list: SupplierOffer[] = SUPPLIERS.filter(d => n >= (d.minTeams ?? 0)).map(d => ({ ...d, qty: scale(d.qty), surcharge: 0 }))
  if (s.event === 'nouveau') list.push({ ...BONUS_SUPPLIER, qty: Math.max(1, Math.ceil((EV.verte(s) * n) / 4)), surcharge: 0 })
  if (s.event === 'tension') list = list.filter(x => x.id !== 'terra').map(x => (eventLevel(s) >= 2 && x.id === 'centre' ? { ...x, qty: Math.ceil(x.qty / 2) } : x))
  if (s.event === 'penurie') list = list.map(x => ({ ...x, qty: Math.max(0, x.qty - EV.penurie(s)) }))
  if (s.event === 'secheresse') list = list.map(x => (x.id === 'carriere' ? { ...x, qty: Math.min(EV.secheresse(s), x.qty) } : eventLevel(s) >= 2 && x.id === 'reterre' ? { ...x, qty: Math.min(2, x.qty) } : x))
  list = list.filter(x => x.qty > 0)
  const hike = s.clayHike ? PARAMS.clayHike * s.clayHike : 0
  list = list.map(x => {
    let t = x.t, surcharge = 0
    if (!x.data && hasReg(s, 'donnees')) t = 6
    if (x.id === 'terra' && hasReg(s, 'macf')) surcharge = 1
    return { ...x, t, surcharge, min: x.min + hike }
  })
  return list
}
export function minPriceFor(sup: SupplierOffer, t: TeamState) {
  return round2(sup.min - (t.flags.ecosource && sup.data ? 0.5 : 0))
}

// ---------- création ----------

export interface TeamSeed { id: string; name: string; color: string; seat: number; players: string[]; bot?: BotLevel }

export function newGame(teams: TeamSeed[], rnd: () => number = Math.random, opts: { rounds?: number } = {}): GameState {
  const sorted = [...teams].sort((a, b) => a.seat - b.seat)
  const n = sorted.length
  const s: GameState = {
    round: 1, phase: 0, phaseStartedAt: Date.now(), started: true, finished: false,
    co2Price: PARAMS.co2PriceStart, firstSeat: Math.floor(rnd() * n), order: [],
    teamIds: sorted.map(t => t.id), regulations: [], regDrawn: null, event: LAUNCH_EVENT.id,
    decks: { contracts: [], reg: [], event: [], pioche: [], discard: [] },
    suppliers: [], auction: null, teams: {}, log: [], seq: 0,
    rounds: Math.max(PARAMS.minRounds, Math.min(PARAMS.maxRounds, Math.round(opts.rounds ?? PARAMS.rounds))),
  }
  // Un paquet de contrats par année, pris dans le paquet de 6 ans qui correspond à ce moment de la partie.
  s.decks.contracts = Array.from({ length: roundsOf(s) }, (_, i) => CONTRACT_DECKS[stageOf({ round: i + 1, rounds: s.rounds }) - 1]).map(deck =>
    shuffle(deck.filter(c => n >= 4 || !c.star).map(c => {
      const def = CLIENTS[c.kind]
      return { uid: uid(s, 'c'), kind: c.kind, name: def.name, bricks: c.bricks, price: def.price, cap: def.cap, missing: def.missing }
    }), rnd))
  s.decks.reg = shuffle(REGULATIONS.map(r => r.id), rnd)
  s.decks.event = shuffle(EVENTS.map(e => e.id), rnd)
  s.decks.pioche = shuffle(PIOCHE.flatMap(c => Array.from({ length: c.count }, () => ({ uid: uid(s, 'k'), id: c.id }))), rnd)
  for (const t of sorted) {
    s.teams[t.id] = {
      id: t.id, name: t.name, color: t.color, seat: t.seat, players: t.players,
      ...(t.bot ? { bot: t.bot } : {}),
      cash: PARAMS.startCash, factories: [{ id: uid(s, 'f'), type: 'gaz' }], clay: [], bricks: 0,
      co2Round: 0, co2Total: 0, co2Extra: 0, contracts: [], hand: [],
      flags: { acv: false, rd: false, fidele: false, ecosource: false, panne: false, denonce: false, coupRecu: false, extraDraw: false, boughtNoData: false, elecDiscount: 0, audit: false, nego: false, donnee: false },
      bids: [], plan: { draws: 0, financeDone: false, factoriesDone: false, bidsDone: false, bidSeq: 0, clay: null, sold: null }, produced: 0, ratio: null,
      deliveries: [], peek: null, history: [], messages: [],
    }
  }
  startRound(s)
  log(s, `Début de la partie, ${n} briqueteries. ${s.teams[s.order[0]].name} commence.`)
  enterPhase(s)
  return s
}

function startRound(s: GameState) {
  const n = s.teamIds.length
  s.order = Array.from({ length: n }, (_, i) => s.teamIds[(s.firstSeat + i) % n])
  s.auction = null
  s.regDrawn = null
  s.clayHike = 0
  for (const t of Object.values(s.teams)) {
    t.flags = { ...t.flags, acv: false, fidele: false, ecosource: false, panne: false, denonce: false, coupRecu: false, extraDraw: false, boughtNoData: false, audit: false, nego: false, donnee: false }
    t.year = { flows: emptyFlows(), co2: emptyCo2() }
    t.co2Round = 0; t.contracts = []; t.bids = []; t.produced = 0; t.ratio = null; t.deliveries = []
    t.plan = { draws: 0, financeDone: false, factoriesDone: false, bidsDone: false, bidSeq: 0, clay: null, sold: null }
  }
}

/** Mouvement de trésorerie, comptabilisé par poste pour le tableau de bord. */
function book(t: TeamState, key: FlowKey, delta: number) {
  t.cash = round2(t.cash + delta)
  t.year ??= { flows: emptyFlows(), co2: emptyCo2() }
  t.year.flows[key] = round2(t.year.flows[key] + delta)
}
/** Émission de CO2 de l'année, comptabilisée par origine. */
function emit(t: TeamState, key: Co2Key, tonnes: number, extra = false) {
  if (extra) t.co2Extra = round2(t.co2Extra + tonnes); else t.co2Round = round2(t.co2Round + tonnes)
  t.year ??= { flows: emptyFlows(), co2: emptyCo2() }
  t.year.co2[key] = round2(t.year.co2[key] + tonnes)
}

// ---------- phases ----------

function enterPhase(s: GameState) {
  s.phaseStartedAt = Date.now()
  const id = phaseOf(s).id
  if (id === 'reglementation') {
    if (s.round >= 2 && s.decks.reg.length) {
      const r = s.decks.reg.shift()!
      s.regulations.push(r); s.regDrawn = r
      if (r === 'prixco2') s.co2Price += 40
      log(s, `Réglementation : ${regDef(r).name}.`)
      for (const t of Object.values(s.teams)) if (t.peek === r) t.peek = null
    }
  }
  if (id === 'evenement') {
    s.event = s.round === 1 ? LAUNCH_EVENT.id : (s.decks.event.shift() ?? 'calme')
    log(s, `Événement : ${eventDef(s.event).name}.`)
  }
  if (id === 'contrats') {
    for (const tid of s.order) {
      const c = drawContract(s)
      s.teams[tid].contracts.push(c)
      s.teams[tid].plan.draws = 1
      log(s, `${s.teams[tid].name} tire : ${c.name}, ${c.bricks} briques à ${k(c.price)}${c.cap ? `, plafond ${c.cap} t/brique` : ''}.`)
    }
  }
  if (id === 'pioche') {
    for (const tid of s.order) {
      const n = s.event === 'salon' ? 1 + EV.salon(s) : 1
      for (let i = 0; i < n; i++) draw(s, s.teams[tid])
    }
  }
  if (id === 'encheres') {
    s.suppliers = currentSuppliers(s)
  }
  if (id === 'finance') {
    for (const tid of s.order) {
      const t = s.teams[tid]
      const debt = t.debt ?? 0
      if (debt > 0) {
        const i = round2(debt * loanRateOf(s))
        book(t, 'interets', -i)
        tell(t, `Intérêts de vos emprunts (${k(debt)} à ${Math.round(loanRateOf(s) * 100)} %) : −${k(i)}.`, 'err')
        autoLoan(s, t)
      }
    }
  }
  if (id === 'bilan') closeYear(s)
}

/** Tire un contrat dans le paquet de l'année ; paquet vide (repioche) : un contrat au hasard parmi ceux de l'année. */
function drawContract(s: GameState): Contract {
  const deck = s.decks.contracts[s.round - 1] ?? []
  let c = deck.shift()
  if (!c) {
    const pool = CONTRACT_DECKS[Math.min(stageOf(s), CONTRACT_DECKS.length) - 1]
    const tpl = pool[Math.floor(Math.random() * pool.length)]
    const def = CLIENTS[tpl.kind]
    c = { uid: uid(s, 'c'), kind: tpl.kind, name: def.name, bricks: tpl.bricks, price: def.price, cap: def.cap, missing: def.missing }
  }
  if (c.kind === 'standard' && hasReg(s, 'criteres')) {
    const d = CLIENTS.bas
    c = { ...c, kind: 'bas', name: d.name, price: d.price, cap: d.cap, missing: d.missing }
  }
  return { ...c, uid: c.uid || uid(s, 'c'), status: 'pending' }
}

function draw(s: GameState, t: TeamState) {
  if (!s.decks.pioche.length) {
    s.decks.pioche = shuffle(s.decks.discard, Math.random); s.decks.discard = []
  }
  const c = s.decks.pioche.shift()
  if (!c) return
  t.hand.push(c)
  tell(t, `Vous piochez : ${cardDef(c.id).name}.`)
}

function exitPhase(s: GameState) {
  const id = phaseOf(s).id
  if (id === 'usines') {
    for (const tid of s.order) {
      const t = s.teams[tid]
      let cost = t.factories.reduce((a, f) => a + runCost(s, f.type), 0)
      const co2 = t.factories.reduce((a, f) => a + FACTORIES[f.type].co2, 0)
      if (t.flags.audit) cost = Math.max(0, cost - 2)
      book(t, 'fonctionnement', -cost)
      autoLoan(s, t)
      emit(t, 'usines', co2)
      tell(t, `Fonctionnement des usines : −${k(cost)}, +${co2} t de CO2.`)
    }
    log(s, 'Fonctionnement et CO2 des usines comptés.')
  }
  if (id === 'contrats') {
    for (const t of Object.values(s.teams)) {
      for (const c of t.contracts) if (c.status === 'pending') c.status = 'accepted'
    }
  }
  if (id === 'encheres') resolveAuction(s)
  if (id === 'production') {
    for (const t of Object.values(s.teams)) {
      const avail = clayCount(t)
      const want = Math.min(t.plan.clay ?? avail, avail, maxClayUseful(s, t))
      const { bricks, used } = produce(s, t, want)
      consumeClay(t, used)
      t.produced = bricks
      t.bricks += bricks
      t.ratio = bricks > 0 ? round2(t.co2Round / bricks) : null
      tell(t, `Production : ${used} argiles → ${bricks} briques. Ratio carbone du tour : ${t.ratio ?? '—'} t/brique.`)
    }
    log(s, 'Production terminée.')
  }
  if (id === 'livraison') deliver(s)
}

function consumeClay(t: TeamState, n: number) {
  let left = n
  for (const l of t.clay) {
    const u = Math.min(l.qty, left); l.qty -= u; left -= u
  }
  t.clay = t.clay.filter(l => l.qty > 0)
}

function resolveAuction(s: GameState) {
  const lines: AuctionLine[] = []
  const rank = (tid: string) => s.order.indexOf(tid)
  for (const sup of s.suppliers) {
    let stock = sup.qty
    const offers = s.order.flatMap(tid => {
      const t = s.teams[tid]
      const o = t.bids.find(b => b.supplier === sup.id)
      return o && o.qty > 0 ? [{ tid, o }] : []
    }).sort((a, b) =>
      b.o.price - a.o.price ||
      Number(s.teams[b.tid].flags.ecosource && sup.data) - Number(s.teams[a.tid].flags.ecosource && sup.data) ||
      // À prix égal, la première équipe qui a validé ses offres est servie en premier.
      s.teams[a.tid].plan.bidSeq - s.teams[b.tid].plan.bidSeq ||
      rank(a.tid) - rank(b.tid))
    for (const { tid, o } of offers) {
      const t = s.teams[tid]
      if (o.price < minPriceFor(sup, t)) { lines.push({ team: tid, supplier: sup.id, price: o.price, asked: o.qty, served: 0 }); continue }
      const unit = o.price + sup.surcharge
      const served = Math.max(0, Math.min(o.qty, stock, Math.floor((t.cash + 1e-9) / unit)))
      stock -= served
      lines.push({ team: tid, supplier: sup.id, price: o.price, asked: o.qty, served })
      if (!served) continue
      gotClay(t, served)
      const paid = served * (unit - (t.flags.nego ? 0.5 : 0))
      book(t, 'argile', -paid)
      // « Donnée fournisseur obtenue » : l'argile sans donnée compte sa vraie valeur pour cette équipe.
      const real = !sup.data && t.flags.donnee ? ([...SUPPLIERS, BONUS_SUPPLIER].find(d => d.id === sup.id)?.realT ?? sup.t) : sup.t
      t.clay.push({ supplier: sup.id, name: sup.name, qty: served, t: real })
      emit(t, 'argile', served * real)
      if (!sup.data && !t.flags.donnee) t.flags.boughtNoData = true
      tell(t, `${sup.name} : ${served} argile(s), −${k(paid)}, +${round2(served * real)} t.`, 'ok')
    }
  }
  s.auction = lines
  log(s, 'Enchères résolues.')
}

/** Taux d'intérêt de l'année (événement « La BCE relève ses taux »). */
export const loanRateOf = (s: GameState) => (s.event === 'bce' ? EV.bce(s) : PARAMS.loanRate)
export const marketPrice = (s: GameState) => (s.event === 'demande' ? EV.demande(s) : s.event === 'baisse' ? PARAMS.marketPriceLow : PARAMS.marketPrice)

/** Livre un contrat accepté avec les briques en stock (contrat à plafond : il faut tenir le ratio de l'année). */
function deliverContract(t: TeamState, c: Contract) {
  c.status = 'delivered'
  // Plafond carbone dépassé : les briques sont livrées mais payées au rabais.
  const over = c.cap != null && (t.ratio == null || t.ratio > c.cap)
  const d = Math.min(c.bricks, t.bricks)
  t.bricks -= d
  if (over) {
    const income = d * PARAMS.capOverPrice
    const pen = (c.bricks - d) * c.missing
    book(t, 'ventes', income)
    if (pen) book(t, 'penalites', -pen)
    t.deliveries.push({ contract: c.uid, name: c.name, status: 'plafond dépassé', delivered: d, income, penalty: pen, bonus: 0 })
    tell(t, `${c.name} : plafond carbone dépassé (ratio ${t.ratio ?? '—'} > ${c.cap}). ${d} brique(s) payée(s) ${k(PARAMS.capOverPrice)} au lieu de ${k(c.price)}${pen ? `, pénalité ${k(pen)}` : ''}.`, 'err')
    return
  }
  const income = d * c.price
  const bonus = c.cap != null && t.flags.fidele && !t.flags.denonce ? d : 0
  const pen = (c.bricks - d) * c.missing
  book(t, 'ventes', income + bonus)
  if (pen) book(t, 'penalites', -pen)
  t.deliveries.push({ contract: c.uid, name: c.name, status: d === c.bricks ? 'livré' : 'incomplet', delivered: d, income, penalty: pen, bonus })
  tell(t, `${c.name} : ${d}/${c.bricks} briques livrées, +${k(income + bonus)}${pen ? `, pénalité ${k(pen)}` : ''}.`, pen ? 'err' : 'ok')
}

/** Fin de la livraison : les contrats oubliés sont livrés d'office (plafonds carbone d'abord). */
function deliver(s: GameState) {
  for (const tid of s.order) {
    const t = s.teams[tid]
    const left = t.contracts.filter(c => c.status !== 'delivered').sort((a, b) => Number(b.cap != null) - Number(a.cap != null))
    for (const c of left) deliverContract(t, c)
    autoLoan(s, t)
  }
  log(s, 'Livraisons réglées.')
}

/**
 * Cours de bourse affiché à tous au bilan : la valeur de l'entreprise (score) corrigée de ses émissions
 * de l'année projetées sur les années restantes, plus une part d'humeur du marché qui se prolonge
 * d'une année sur l'autre. Le calcul n'est pas montré aux joueurs.
 */
function shareValue(s: GameState, t: TeamState) {
  const left = roundsOf(s) - s.round
  const fund = score(s, t).total - 0.5 * left * (t.co2Round + t.co2Extra) * (s.co2Price / 1000)
  const base = PARAMS.startCash + FACTORIES.gaz.price / 2
  t.sentiment = round2(0.5 * (t.sentiment ?? 0) + (Math.random() - 0.5) * 0.24)
  return round2(Math.max(5, (100 * fund / base) * (1 + t.sentiment)))
}

function closeYear(s: GameState) {
  for (const tid of s.order) {
    const t = s.teams[tid]
    if (hasReg(s, 'reporting') && t.flags.boughtNoData) {
      book(t, 'penalites', -2); tell(t, 'Reporting de durabilité : vérification de la donnée, −2 k€.', 'err')
    }
    if (hasReg(s, 'seuil') && t.co2Round > 30) {
      book(t, 'penalites', -5); tell(t, 'Seuil carbone dépassé (plus de 30 t ce tour) : −5 k€.', 'err')
    }
    autoLoan(s, t)
    t.co2Total = round2(t.co2Total + t.co2Round + t.co2Extra)
    t.history.push({
      round: s.round, cash: t.cash, co2Round: round2(t.co2Round + t.co2Extra), co2Total: t.co2Total, bricks: t.produced, ratio: t.ratio,
      income: t.deliveries.reduce((a, d) => a + d.income + d.bonus, 0),
      penalties: t.deliveries.reduce((a, d) => a + d.penalty, 0), market: t.year?.flows.marche ?? 0,
      flows: t.year?.flows ?? emptyFlows(), co2By: t.year?.co2 ?? emptyCo2(),
      clay: clayCount(t), bricksStock: t.bricks,
      gaz: t.factories.filter(f => f.type === 'gaz').length, elec: t.factories.filter(f => f.type === 'elec').length,
      share: shareValue(s, t),
      clayIn: t.year?.clayIn ?? 0, soldContract: t.deliveries.reduce((a, d) => a + d.delivered, 0), soldMarket: t.plan.sold ?? 0,
    })
    t.co2Extra = 0
  }
  log(s, `Bilan de l'année ${yearOf(s.round)}.`)
}

/** Une équipe à découvert emprunte d'office, par tranches de 10 k€. */
function autoLoan(s: GameState, t: TeamState) {
  let n = 0
  while (t.cash < -1e-9) { borrow(t); n++ }
  if (n) {
    tell(t, `Trésorerie négative : emprunt automatique de ${k(n * PARAMS.loanStep)}.`, 'err')
    log(s, `${t.name} emprunte ${k(n * PARAMS.loanStep)} d'office.`)
  }
}
function borrow(t: TeamState) {
  t.debt = round2((t.debt ?? 0) + PARAMS.loanStep)
  book(t, 'emprunts', PARAMS.loanStep)
}

/** L'animateur passe à la phase suivante. */
export function nextPhase(prev: GameState): GameState {
  const s = clone(prev)
  if (s.finished) return s
  exitPhase(s)
  if (s.phase < PHASES.length - 1) {
    s.phase++
  } else if (s.round >= roundsOf(s)) {
    s.finished = true
    log(s, 'Fin de la partie : la briqueterie passe à la quatrième génération.')
    return s
  } else {
    s.round++; s.phase = 0
    s.firstSeat = (s.firstSeat + 1) % s.teamIds.length
    startRound(s)
    log(s, `Année ${yearOf(s.round)} : ${s.teams[s.order[0]].name} commence.`)
  }
  enterPhase(s)
  return s
}

// ---------- décisions des équipes ----------

export type Action =
  | { type: 'contract'; choice: 'accept' | 'refuse' | 'draw' | 'redraw' | 'none'; uid?: string }
  | { type: 'loan'; tranches: number }
  | { type: 'finance_done' }
  | { type: 'adjust'; team: string; cash: number; co2: number; note: string }
  | { type: 'factories'; buyGaz: number; buyElec: number; sell: string[] }
  | { type: 'extra_card' }
  | { type: 'play_card'; card: string; target?: string; qty?: number }
  | { type: 'bids'; offers: Offer[] }
  | { type: 'production'; clay: number }
  | { type: 'deliver'; uid: string }
  | { type: 'sell'; qty: number }

export type ActionResult = { ok: true; state: GameState; msg: string } | { ok: false; msg: string }

const fail = (msg: string): ActionResult => ({ ok: false, msg })
const num = (x: unknown, min = 0, max = 1e6) => {
  const n = Number(x)
  return Number.isFinite(n) && n >= min && n <= max ? n : NaN
}

/** Prix du prochain contrat pioché : le premier est offert, puis 1 k€, 2 k€… */
export const contractDrawCost = (t: TeamState) => Math.max(0, t.plan.draws) * PARAMS.contractDrawStep

/** Pourquoi une carte ne peut pas être jouée maintenant (null si elle peut l'être). */
export function cardBlocked(s: GameState, t: TeamState, id: string): string | null {
  if (s.finished) return 'La partie est terminée.'
  const def = cardDef(id)
  const now = s.phase
  if (def.until && now > PHASES.findIndex(p => p.id === def.until)) return `À jouer avant la fin de la phase ${PHASES.find(p => p.id === def.until)!.name}.`
  if (id === 'rd' && t.flags.rd) return 'Votre équipe R&D est déjà en place.'
  if (id === 'rd' && t.cash < 10) return 'Il faut 10 k€.'
  if (id === 'veille' && !s.decks.reg.length) return 'Plus aucune réglementation à venir.'
  if (id === 'blueon' && t.cash < 3.5) return 'Il faut au moins 3,5 k€.'
  if (def.kind === 'outil' && id !== 'blueon' && id !== 'reemploi' && id !== 'cadre' && id !== 'aide' && id !== 'veille' && id !== 'rd') {
    const flag = { ecosource: 'ecosource', negociation: 'nego', donnee: 'donnee', audit: 'audit', acv: 'acv', fidele: 'fidele' }[id] as keyof TeamState['flags'] | undefined
    if (flag && t.flags[flag]) return 'Déjà active cette année.'
  }
  return null
}

export function applyAction(prev: GameState, teamId: string, a: Action): ActionResult {
  if (!prev.teams[teamId]) return fail('Équipe inconnue')
  if (prev.finished) return fail('La partie est terminée')
  const s = clone(prev)
  const t = s.teams[teamId]
  const phase: PhaseId = phaseOf(s).id
  const need = (p: PhaseId) => (phase === p ? null : fail(`Cette décision se prend pendant la phase ${PHASES.find(x => x.id === p)!.name}.`))

  switch (a?.type) {
    case 'contract': {
      const e = need('contrats'); if (e) return e
      if (a.choice === 'draw' || a.choice === 'redraw') {
        const cost = contractDrawCost(t)
        if (t.plan.draws >= PARAMS.maxContractDraws) return fail(`${PARAMS.maxContractDraws} contrats piochés au plus par an.`)
        if (t.cash < cost) return fail('Trésorerie insuffisante.')
        if (cost) book(t, 'cartes', -cost)
        t.plan.draws++
        const n = drawContract(s)
        t.contracts.push(n)
        tell(t, `Nouveau contrat : ${n.name}, ${n.bricks} briques${cost ? ` (−${k(cost)})` : ''}.`, 'ok')
        log(s, `${t.name} pioche un contrat de plus : ${n.name}, ${n.bricks} briques.`)
        return { ok: true, state: s, msg: 'Contrat pioché' }
      }
      if (a.choice === 'none') {
        const n = t.contracts.filter(x => x.status === 'pending').length
        t.contracts = t.contracts.filter(x => x.status !== 'pending')
        tell(t, n ? `${n} contrat(s) refusé(s).` : 'Pas de nouveau contrat.', 'ok')
        if (n) log(s, `${t.name} refuse ${n} contrat(s).`)
        return { ok: true, state: s, msg: 'Contrats refusés' }
      }
      const c = t.contracts.find(x => x.uid === a.uid) ?? (a.uid ? undefined : t.contracts.find(x => x.status === 'pending'))
      if (!c) return fail('Contrat introuvable.')
      if (c.status !== 'pending') return fail('Ce contrat est déjà décidé.')
      if (a.choice === 'accept') {
        c.status = 'accepted'
        tell(t, `Contrat accepté : ${c.name}, ${c.bricks} briques.`, 'ok')
        return { ok: true, state: s, msg: 'Contrat accepté' }
      }
      if (a.choice === 'refuse') {
        t.contracts = t.contracts.filter(x => x.uid !== c.uid)
        tell(t, `Contrat refusé : ${c.name}.`, 'ok')
        log(s, `${t.name} refuse un contrat (${c.name}).`)
        return { ok: true, state: s, msg: 'Contrat refusé' }
      }
      return fail('Choix invalide')
    }
    case 'factories': {
      const e = need('usines'); if (e) return e
      if (t.plan.factoriesDone) return fail('Vos usines sont déjà validées pour cette année.')
      const g = num(a.buyGaz, 0, 4), el = num(a.buyElec, 0, 4)
      if (Number.isNaN(g) || Number.isNaN(el) || !Number.isInteger(g) || !Number.isInteger(el)) return fail('Quantité invalide')
      const sell = Array.isArray(a.sell) ? a.sell.filter(id => t.factories.some(f => f.id === id)) : []
      let cash = t.cash
      for (const id of sell) cash += FACTORIES[t.factories.find(f => f.id === id)!.type].price / 2
      const elecUnit = factoryPrice(s, t, 'elec')
      // La réduction « Aide à la décarbonation » ne vaut que pour une usine.
      const elecCost = el > 0 ? elecUnit + (el - 1) * (factoryPrice(s, { ...t, flags: { ...t.flags, elecDiscount: 0 } }, 'elec')) : 0
      const cost = g * FACTORIES.gaz.price + elecCost
      const remaining = t.factories.length - sell.length + g + el
      const run = (t.factories.filter(f => !sell.includes(f.id)).reduce((x, f) => x + runCost(s, f.type), 0)) + g * runCost(s, 'gaz') + el * runCost(s, 'elec')
      if (cost > cash + 1e-9) return fail(`Trésorerie insuffisante : il faut ${k(cost)}, vous aurez ${k(cash)}.`)
      if (remaining > 6) return fail('6 usines au plus.')
      for (const id of sell) {
        const f = t.factories.find(x => x.id === id)!
        t.factories = t.factories.filter(x => x.id !== id)
        book(t, 'usines', FACTORIES[f.type].price / 2)
      }
      for (let i = 0; i < g; i++) t.factories.push({ id: uid(s, 'f'), type: 'gaz' })
      for (let i = 0; i < el; i++) t.factories.push({ id: uid(s, 'f'), type: 'elec' })
      if (el > 0) t.flags.elecDiscount = 0
      book(t, 'usines', -cost)
      t.plan.factoriesDone = true
      const parts = [g && `${g} usine(s) à gaz achetée(s)`, el && `${el} usine(s) électrique(s) achetée(s)`, sell.length && `${sell.length} usine(s) revendue(s)`].filter(Boolean)
      const msg = parts.length ? parts.join(', ') : 'Usines inchangées'
      tell(t, `${msg}. Fonctionnement à payer en fin de phase : ${k(run)}.`, 'ok')
      if (parts.length) log(s, `${t.name} : ${msg}.`)
      return { ok: true, state: s, msg }
    }
    case 'extra_card': {
      const e = need('pioche'); if (e) return e
      if (t.flags.extraDraw) return fail('Vous avez déjà pioché votre carte payante.')
      if (t.cash < PARAMS.extraCardCost) return fail('Trésorerie insuffisante.')
      book(t, 'cartes', -PARAMS.extraCardCost); t.flags.extraDraw = true
      draw(s, t)
      return { ok: true, state: s, msg: 'Carte piochée' }
    }
    case 'play_card': {
      const i = t.hand.findIndex(c => c.uid === a.card)
      if (i < 0) return fail('Carte introuvable.')
      const card = t.hand[i], def = cardDef(card.id)
      const why = cardBlocked(s, t, card.id)
      if (why) return fail(why)
      let target: TeamState | undefined
      if (def.needsTarget) {
        target = a.target ? s.teams[a.target] : undefined
        if (!target || target.id === t.id) return fail('Choisissez une équipe cible.')
        if (target.flags.coupRecu) return fail(`${target.name} a déjà subi un coup bas ce tour.`)
      }
      switch (card.id) {
        case 'blueon': {
          const q = num(a.qty ?? 2, 0, 2)
          if (!Number.isInteger(q)) return fail('Quantité invalide')
          if (q * 3.5 > t.cash + 1e-9) return fail('Trésorerie insuffisante.')
          if (q > 0) { gotClay(t, q); book(t, 'argile', -q * 3.5); t.clay.push({ supplier: 'blueon', name: 'BlueOn', qty: q, t: 1 }); emit(t, 'argile', q) }
          break
        }
        case 'ecosource': t.flags.ecosource = true; break
        case 'negociation': t.flags.nego = true; break
        case 'donnee': t.flags.donnee = true; break
        case 'audit': t.flags.audit = true; break
        case 'acv': t.flags.acv = true; break
        case 'rd':
          if (t.flags.rd) return fail('Votre équipe R&D est déjà en place.')
          if (t.cash < 10) return fail('Trésorerie insuffisante (10 k€).')
          book(t, 'cartes', -10); t.flags.rd = true; break
        case 'reemploi': t.clay.push({ supplier: 'reemploi', name: 'Réemploi', qty: 2, t: 0.5 }); emit(t, 'argile', 1); gotClay(t, 2); break
        case 'cadre': t.contracts.push({ uid: uid(s, 'c'), kind: 'standard', name: 'Contrat-cadre', bricks: 3, price: 8, cap: null, missing: PARAMS.missingPenalty, extra: true, status: 'accepted' }); break
        case 'aide': t.flags.elecDiscount += 15; break
        case 'veille': t.peek = s.decks.reg[0] ?? null; break
        case 'flambee': s.clayHike = (s.clayHike ?? 0) + 1; for (const o of Object.values(s.teams)) if (o.id !== t.id) tell(o, `${t.name} joue « ${def.name} » : ${def.effect}`, 'err'); break
        case 'fidele': t.flags.fidele = true; break
        case 'denonciation': book(target!, 'penalites', -3); target!.flags.denonce = true; autoLoan(s, target!); break
        case 'enjolivee': emit(target!, 'cartes', 5, true); break
        case 'panne': target!.flags.panne = true; break
        case 'rupture': {
          const have = Math.min(2, clayCount(target!))
          consumeClay(target!, have)
          if (have < 2) { book(target!, 'penalites', -2 * (2 - have)); autoLoan(s, target!) }
          break
        }
      }
      if (target) {
        target.flags.coupRecu = true
        tell(target, `${t.name} vous joue « ${def.name} » : ${def.effect}`, 'err')
        log(s, `${t.name} joue « ${def.name} » contre ${target.name}.`)
      } else {
        log(s, `${t.name} joue « ${def.name} ».`)
      }
      t.hand.splice(i, 1)
      if (card.id !== 'rd') s.decks.discard.push(card)
      s.plays = [...(s.plays ?? []), { round: s.round, team: t.id, card: card.id, target: target?.id }].slice(-200)
      const msg = `« ${def.name} » jouée`
      tell(t, card.id === 'veille' && t.peek ? `Prochaine réglementation : ${regDef(t.peek).name}. Gardez-la pour vous !` : `${msg}.`, 'ok')
      return { ok: true, state: s, msg }
    }
    case 'bids': {
      const e = need('encheres'); if (e) return e
      if (t.plan.bidsDone) return fail('Vos offres sont déjà validées : elles sont définitives.')
      if (!Array.isArray(a.offers)) return fail('Offres invalides')
      const offers: Offer[] = []
      let total = 0
      for (const o of a.offers) {
        const sup = s.suppliers.find(x => x.id === o?.supplier)
        if (!sup) continue
        const price = num(o.price, 0, 100), qty = num(o.qty, 0, 20)
        if (Number.isNaN(price) || Number.isNaN(qty) || !Number.isInteger(qty)) return fail(`Offre invalide pour ${sup.name}`)
        if (qty === 0) continue
        if (qty > sup.qty) return fail(`${sup.name} n'offre que ${sup.qty} argiles.`)
        if (price < minPriceFor(sup, t)) return fail(`${sup.name} : prix minimum ${k(minPriceFor(sup, t))}.`)
        offers.push({ supplier: sup.id, price: round2(price), qty })
        total += qty * (price + sup.surcharge)
      }
      if (total > t.cash + 1e-9) return fail(`Vos offres totalisent ${k(total)}, plus que votre trésorerie (${k(t.cash)}).`)
      t.bids = offers
      t.plan.bidsDone = true
      t.plan.bidSeq = ++s.seq
      tell(t, offers.length ? `Offres enregistrées (${k(total)} au maximum).` : 'Aucune offre ce tour.', 'ok')
      return { ok: true, state: s, msg: 'Offres enregistrées' }
    }
    case 'production': {
      const e = need('production'); if (e) return e
      if (t.plan.clay != null) return fail('Votre production est déjà validée.')
      const n = num(a.clay, 0, 100)
      if (!Number.isInteger(n)) return fail('Quantité invalide')
      t.plan.clay = Math.min(n, clayCount(t), maxClayUseful(s, t))
      const p = produce(s, t, t.plan.clay)
      tell(t, `Plan de production : ${p.used} argiles → ${p.bricks} briques.`, 'ok')
      return { ok: true, state: s, msg: 'Plan enregistré' }
    }
    case 'finance_done': {
      const e = need('finance'); if (e) return e
      t.plan.financeDone = true
      return { ok: true, state: s, msg: 'Finances validées' }
    }
    case 'loan': {
      const e = need('finance'); if (e) return e
      if (t.plan.financeDone) return fail('Vos finances sont déjà validées.')
      const n = num(a.tranches, -20, 20)
      if (!Number.isInteger(n) || n === 0) return fail('Montant invalide')
      if (n > 0) {
        for (let i = 0; i < n; i++) borrow(t)
        tell(t, `Emprunt de ${k(n * PARAMS.loanStep)}. Dette : ${k(t.debt ?? 0)}.`, 'ok')
        log(s, `${t.name} emprunte ${k(n * PARAMS.loanStep)}.`)
        return { ok: true, state: s, msg: 'Emprunt fait' }
      }
      const r = -n * PARAMS.loanStep
      if (r > (t.debt ?? 0) + 1e-9) return fail('Vous ne devez pas autant.')
      if (r > t.cash + 1e-9) return fail('Trésorerie insuffisante.')
      t.debt = round2((t.debt ?? 0) - r)
      book(t, 'emprunts', -r)
      tell(t, `Remboursement de ${k(r)}. Dette : ${k(t.debt)}.`, 'ok')
      log(s, `${t.name} rembourse ${k(r)}.`)
      return { ok: true, state: s, msg: 'Remboursement fait' }
    }
    case 'deliver': {
      const e = need('livraison'); if (e) return e
      const c = t.contracts.find(x => x.uid === a.uid)
      if (!c) return fail('Contrat introuvable.')
      if (c.status === 'delivered') return fail('Ce contrat est déjà livré.')
      deliverContract(t, c)
      autoLoan(s, t)
      return { ok: true, state: s, msg: 'Contrat livré' }
    }
    case 'sell': {
      const e = need('livraison'); if (e) return e
      if (t.plan.sold != null) return fail('Votre vente au marché est déjà faite.')
      const n = num(a.qty, 0, 100)
      if (!Number.isInteger(n) || n > t.bricks) return fail('Quantité invalide')
      t.plan.sold = n
      if (n) {
        t.bricks -= n
        book(t, 'marche', n * marketPrice(s))
        tell(t, `Marché : ${n} brique(s) vendue(s) à ${k(marketPrice(s))}.`, 'ok')
      }
      return { ok: true, state: s, msg: 'Vente faite' }
    }
    default:
      return fail('Action inconnue')
  }
}

/** Correction manuelle par l'animateur (carte jouée sur table, erreur de saisie…). */
export function adjust(prev: GameState, teamId: string, cash: number, co2: number, note: string): GameState {
  const s = clone(prev)
  const t = s.teams[teamId]
  if (!t) return s
  // Garde-fou : la saisie est en k€ (4 000 tapé au lieu de 4 ferait 4 M€).
  cash = Math.max(-PARAMS.maxAdjustCash, Math.min(PARAMS.maxAdjustCash, cash))
  co2 = Math.max(-PARAMS.maxAdjustCo2, Math.min(PARAMS.maxAdjustCo2, co2))
  book(t, 'autres', Math.max(-t.cash, cash))
  emit(t, 'autres', Math.max(-t.co2Round, co2))
  const parts = [cash && `${cash > 0 ? '+' : ''}${k(cash)}`, co2 && `${co2 > 0 ? '+' : ''}${co2} t`].filter(Boolean).join(', ')
  tell(t, `Correction de l'animateur : ${parts}${note ? ` (${note})` : ''}.`)
  log(s, `Correction pour ${t.name} : ${parts}${note ? ` (${note})` : ''}.`)
  return s
}

/** A-t-elle pris sa décision pour la phase en cours ? */
export function isReady(s: GameState, t: TeamState): boolean {
  switch (phaseOf(s).id) {
    case 'contrats': return !t.contracts.some(c => c.status === 'pending')
    case 'finance': return !!t.plan.financeDone
    case 'usines': return t.plan.factoriesDone
    case 'encheres': return t.plan.bidsDone
    case 'production': return t.plan.clay != null
    // Rien à vendre (plus de briques une fois les contrats livrés) : pas besoin de passer par le marché.
    case 'livraison': return (t.plan.sold != null || t.bricks === 0) && !t.contracts.some(c => c.status !== 'delivered')
    default: return true
  }
}

// ---------- vues ----------

export function publicView(s: GameState) {
  const ph = phaseOf(s)
  return {
    round: s.round, year: yearOf(s.round), phase: s.phase, phaseId: ph.id, phaseStartedAt: s.phaseStartedAt,
    finished: s.finished, co2Price: s.co2Price,
    regulations: s.regulations, regDrawn: s.regDrawn, event: s.event, eventText: eventText(s.event, s), rounds: roundsOf(s), plays: s.plays ?? [],
    order: s.order, question: BILAN_QUESTIONS[stageOf(s) - 1] ?? '',
    suppliers: ph.id === 'encheres' ? s.suppliers : [],
    teams: s.teamIds.map(id => {
      const t = s.teams[id]
      return {
        id, name: t.name, color: t.color, seat: t.seat, bot: t.bot ?? null,
        gaz: t.factories.filter(f => f.type === 'gaz').length,
        elec: t.factories.filter(f => f.type === 'elec').length,
        co2Total: t.co2Total, co2Round: round2(t.co2Round + t.co2Extra),
        // Contrats, trésorerie, livraisons et ratios restent confidentiels (écran projeté).
        ready: isReady(s, t),
        history: t.history.map(h => ({ round: h.round, co2Total: h.co2Total, co2Round: h.co2Round, share: h.share })),
        handSize: t.hand.length,
        score: s.finished ? score(s, t) : null,
        cashHistory: s.finished ? t.history.map(h => h.cash) : null,
      }
    }),
  }
}
export type PublicView = ReturnType<typeof publicView>

export function teamView(s: GameState, id: string) {
  const t = s.teams[id]
  const sup = phaseOf(s).id === 'encheres' ? s.suppliers.map(x => ({ id: x.id, min: minPriceFor(x, t) })) : []
  return {
    team: t,
    prices: {
      gaz: factoryPrice(s, t, 'gaz'), elec: factoryPrice(s, t, 'elec'),
      elecFull: factoryPrice(s, { ...t, flags: { ...t.flags, elecDiscount: 0 } }, 'elec'),
      runGaz: runCost(s, 'gaz'), runElec: runCost(s, 'elec'), loanRate: loanRateOf(s),
      market: marketPrice(s),
      nextContract: contractDrawCost(t),
    },
    capacity: maxClayUseful(s, t),
    capacityMods: capacityMods(s, t),
    clay: clayCount(t),
    minPrices: sup,
    score: score(s, t),
    // Résultats d'enchères de l'équipe seulement (ceux des autres restent secrets).
    myAuction: (s.auction ?? []).filter(l => l.team === id).map(l => ({ ...l, name: s.suppliers.find(x => x.id === l.supplier)?.name ?? l.supplier })),
    cardsBlocked: Object.fromEntries(t.hand.map(c => [c.uid, cardBlocked(s, t, c.id)])),
    regsLeft: s.decks.reg.length,
  }
}
export type TeamView = ReturnType<typeof teamView>
