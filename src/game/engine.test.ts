import { describe, expect, it } from 'vitest'
import { adjust, applyAction, capacityMods, isReady, newGame, nextPhase, phaseOf, produce, publicView, score, teamView } from './engine'
import type { GameState } from './engine'

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
}
const teams = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Briqueterie ${i}`, color: '#000', seat: i, players: [] }))

function play(s: GameState, rnd: () => number) {
  for (const id of s.teamIds) {
    const t = s.teams[id]
    const ph = phaseOf(s).id
    let r
    if (ph === 'usines') r = applyAction(s, id, { type: 'factories', buyGaz: 0, buyElec: rnd() < 0.3 && t.cash > 70 ? 1 : 0, sell: [] })
    if (ph === 'pioche') {
      r = applyAction(s, id, { type: 'extra_card' })
      if (r.ok) s = r.state
      const c = s.teams[id].hand[0]
      if (c) r = applyAction(s, id, { type: 'play_card', card: c.uid, target: s.teamIds.find(x => x !== id), qty: 1 })
    }
    if (ph === 'encheres') {
      const offers = s.suppliers.map(sp => ({ supplier: sp.id, price: sp.min + Math.round(rnd() * 2), qty: 1 + Math.floor(rnd() * 2) }))
      r = applyAction(s, id, { type: 'bids', offers })
    }
    if (ph === 'contrats') {
      if (rnd() < 0.3) { r = applyAction(s, id, { type: 'contract', choice: 'draw' }); if (r.ok) s = r.state }
      for (const c of s.teams[id].contracts.filter(c => c.status === 'pending')) {
        r = applyAction(s, id, { type: 'contract', choice: rnd() < 0.2 ? 'refuse' : 'accept', uid: c.uid }); if (r.ok) s = r.state
      }
      r = undefined
    }
    if (ph === 'finance') {
      if (rnd() < 0.3) { r = applyAction(s, id, { type: 'loan', tranches: 1 }); if (r.ok) s = r.state }
      if ((s.teams[id].debt ?? 0) >= 10 && s.teams[id].cash > 40) { r = applyAction(s, id, { type: 'loan', tranches: -1 }); if (r.ok) s = r.state }
      r = undefined
    }
    if (ph === 'livraison') {
      for (const c of s.teams[id].contracts) { r = applyAction(s, id, { type: 'deliver', uid: c.uid }); if (r.ok) s = r.state }
      r = applyAction(s, id, { type: 'sell', qty: Math.floor(s.teams[id].bricks / 2) })
    }
    if (r && r.ok) s = r.state
  }
  return s
}

describe('moteur', () => {
  it('joue une partie complète à 4 et à 3 équipes', () => {
    for (const n of [3, 4]) {
      for (let seed = 1; seed < 30; seed++) {
        const rnd = seeded(seed)
        let s = newGame(teams(n), rnd)
        let guard = 0
        while (!s.finished && guard++ < 200) { s = play(s, rnd); s = nextPhase(s) }
        expect(s.finished).toBe(true)
        expect(s.round).toBe(6)
        for (const t of Object.values(s.teams)) {
          expect(t.cash).toBeGreaterThanOrEqual(0)
          expect(t.history).toHaveLength(6)
          expect(Number.isFinite(score(s, t).total)).toBe(true)
          // Le tableau de bord explique chaque k€ et chaque tonne de l'année.
          let prev = 65
          for (const h of t.history) {
            const sum = Object.values(h.flows!).reduce((a, x) => a + x, 0)
            expect(h.cash).toBeCloseTo(prev + sum, 6)
            expect(Object.values(h.co2By!).reduce((a, x) => a + x, 0)).toBeCloseTo(h.co2Round, 6)
            prev = h.cash
          }
        }
        JSON.stringify(publicView(s)); JSON.stringify(teamView(s, 't0'))
      }
    }
  })

  it('compte une usine à gaz pleine à 2,5 t par brique', () => {
    let s = newGame(teams(4), seeded(3))
    while (phaseOf(s).id !== 'production') s = nextPhase(s)
    const t = s.teams.t0
    t.clay = [{ supplier: 'reterre', name: 'ReTerre', qty: 4, t: 0.5 }]
    t.co2Round = 10 + 2
    s = nextPhase(s)
    expect(s.teams.t0.produced).toBe(4)
    expect(s.teams.t0.ratio).toBe(3)
  })

  it('applique la R&D : 3 argiles donnent 4 briques', () => {
    const s = newGame(teams(4), seeded(5))
    s.teams.t0.flags.rd = true
    expect(produce(s, s.teams.t0, 3)).toEqual({ bricks: 4, used: 3 })
  })

  it('refuse une enchère au-dessus de la trésorerie', () => {
    let s = newGame(teams(4), seeded(7))
    while (phaseOf(s).id !== 'encheres') s = nextPhase(s)
    const r = applyAction(s, 't0', { type: 'bids', offers: [{ supplier: 'reterre', price: 30, qty: 5 }] })
    expect(r.ok).toBe(false)
  })

  it('sert le plus offrant en premier', () => {
    let s = newGame(teams(4), seeded(9))
    while (phaseOf(s).id !== 'encheres') s = nextPhase(s)
    for (const [id, price] of [['t0', 4], ['t1', 5], ['t2', 6]] as const) {
      const r = applyAction(s, id, { type: 'bids', offers: [{ supplier: 'reterre', price, qty: 3 }] })
      if (!r.ok) throw new Error(r.msg); s = r.state
    }
    s = nextPhase(s)
    const served = Object.fromEntries(s.auction!.filter(l => l.supplier === 'reterre').map(l => [l.team, l.served]))
    expect(served).toEqual({ t2: 3, t1: 2, t0: 0 })
  })

  it('à prix égal, sert l\'équipe qui a validé en premier', () => {
    let s = newGame(teams(4), seeded(11))
    while (phaseOf(s).id !== 'encheres') s = nextPhase(s)
    const qty = s.suppliers.find(x => x.id === 'reterre')!.qty
    for (const id of ['t2', 't0']) {
      const r = applyAction(s, id, { type: 'bids', offers: [{ supplier: 'reterre', price: 6, qty }] })
      if (!r.ok) throw new Error(r.msg); s = r.state
    }
    s.teams.t2.flags.ecosource = false; s.teams.t0.flags.ecosource = false
    s = nextPhase(s)
    const served = Object.fromEntries(s.auction!.filter(l => l.supplier === 'reterre').map(l => [l.team, l.served]))
    expect(served).toEqual({ t2: qty, t0: 0 })
  })

  it('rend chaque validation définitive', () => {
    let s = newGame(teams(3), seeded(13))
    while (phaseOf(s).id !== 'encheres') s = nextPhase(s)
    let r = applyAction(s, 't0', { type: 'bids', offers: [] })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(applyAction(s, 't0', { type: 'bids', offers: [] }).ok).toBe(false)
  })

  it('adapte fournisseurs et quantités au nombre d\'équipes', () => {
    const sup = (n: number) => {
      let s = newGame(teams(n), seeded(17))
      while (phaseOf(s).id !== 'encheres') s = nextPhase(s)
      return s.suppliers
    }
    const s2 = sup(2), s4 = sup(4)
    expect(s2.reduce((a, x) => a + x.qty, 0)).toBeLessThan(s4.reduce((a, x) => a + x.qty, 0))
    expect(s2.length).toBeLessThan(s4.length)
  })

  it('pioche des contrats de plus en plus chers et les décide un par un', () => {
    let s = newGame(teams(3), seeded(19))
    while (phaseOf(s).id !== 'contrats') s = nextPhase(s)
    const cash = s.teams.t0.cash
    const first = s.teams.t0.contracts[0].uid
    for (const cost of [1, 2]) {
      const r = applyAction(s, 't0', { type: 'contract', choice: 'draw' })
      if (!r.ok) throw new Error(r.msg); s = r.state
      expect(s.teams.t0.cash).toBe(cash - (cost === 1 ? 1 : 3))
    }
    expect(s.teams.t0.contracts).toHaveLength(3)
    let r = applyAction(s, 't0', { type: 'contract', choice: 'refuse', uid: first })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(isReady(s, s.teams.t0)).toBe(false)
    for (const c of s.teams.t0.contracts) { r = applyAction(s, 't0', { type: 'contract', choice: 'accept', uid: c.uid }); if (!r.ok) throw new Error(r.msg); s = r.state }
    expect(isReady(s, s.teams.t0)).toBe(true)
    expect(applyAction(s, 't0', { type: 'contract', choice: 'refuse', uid: s.teams.t0.contracts[0].uid }).ok).toBe(false)
  })

  it('joue une carte à tout moment, sauf quand elle n\'a plus d\'effet', () => {
    let s = newGame(teams(3), seeded(29))
    s.teams.t0.hand.push({ uid: 'x1', id: 'ecosource' }, { uid: 'x2', id: 'enjolivee' })
    while (phaseOf(s).id !== 'production') s = nextPhase(s)
    expect(applyAction(s, 't0', { type: 'play_card', card: 'x1' }).ok).toBe(false)
    const r = applyAction(s, 't0', { type: 'play_card', card: 'x2', target: 't1' })
    expect(r.ok).toBe(true)
  })

  it('ACV : une usine fait 1 brique de plus, même en canicule', () => {
    const s = newGame(teams(3), seeded(31))
    s.teams.t0.flags.acv = true
    expect(produce(s, s.teams.t0, 4)).toEqual({ bricks: 5, used: 4 })
    s.event = 'canicule'
    expect(produce(s, s.teams.t0, 4)).toEqual({ bricks: 4, used: 3 })
  })

  it('plafonne la production à la capacité des usines', () => {
    let s = newGame(teams(3), seeded(23))
    while (phaseOf(s).id !== 'production') s = nextPhase(s)
    s.teams.t0.clay = [{ supplier: 'reterre', name: 'ReTerre', qty: 9, t: 0.5 }]
    const r = applyAction(s, 't0', { type: 'production', clay: 9 })
    if (!r.ok) throw new Error(r.msg)
    expect(r.state.teams.t0.plan.clay).toBe(teamView(r.state, 't0').capacity)
  })

  it('plafond dépassé : briques livrées mais payées 5 k€', () => {
    let s = newGame(teams(3), seeded(41))
    while (phaseOf(s).id !== 'livraison') s = nextPhase(s)
    const t = s.teams.t0
    t.contracts = [{ uid: 'c1', kind: 'bas', name: 'Client bas carbone', bricks: 3, price: 10.5, cap: 4, missing: 7, status: 'accepted' }]
    t.bricks = 3; t.ratio = 5
    const cash = t.cash
    const r = applyAction(s, 't0', { type: 'deliver', uid: 'c1' })
    if (!r.ok) throw new Error(r.msg)
    expect(r.state.teams.t0.cash).toBe(cash + 15)
  })

  it('emprunte, paie 10 % d\'intérêts et compte la dette dans le score', () => {
    let s = newGame(teams(3), seeded(43))
    while (phaseOf(s).id !== 'finance') s = nextPhase(s)
    const before = score(s, s.teams.t0).total
    const r = applyAction(s, 't0', { type: 'loan', tranches: 2 })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(s.teams.t0.debt).toBe(20)
    expect(score(s, s.teams.t0).total).toBe(before)
    while (!(phaseOf(s).id === 'finance' && s.round === 2)) s = nextPhase(s)
    expect(s.teams.t0.history[0].flows!.emprunts).toBe(20)
    expect(s.teams.t0.year!.flows.interets).toBe(-2)
  })

  it('explique la capacité réduite par la canicule et la panne', () => {
    let s = newGame(teams(3), seeded(45))
    while (phaseOf(s).id !== 'production') s = nextPhase(s)
    const t = s.teams.t0
    t.factories = [t.factories[0], { ...t.factories[0], id: 'x' }, { ...t.factories[0], id: 'y' }]
    s.event = 'canicule'; s.round = 2; t.flags.panne = true
    const m = capacityMods(s, t)
    expect(m.base).toBe(12)
    expect(m.base + m.mods.reduce((a, x) => a + x.delta, 0)).toBe(teamView(s, 't0').capacity)
  })

  it('« Flambée des cours de l\'argile » monte tous les minimums de 1 k€', () => {
    let s = newGame(teams(3), seeded(46))
    while (phaseOf(s).id !== 'usines') s = nextPhase(s)
    s.teams.t0.hand.push({ uid: 'kf', id: 'flambee' })
    const r = applyAction(s, 't0', { type: 'play_card', card: 'kf' })
    if (!r.ok) throw new Error(r.msg); s = r.state
    s = nextPhase(s)
    const terra = s.suppliers.find(x => x.id === 'terra')
    expect(terra?.min).toBe(3)
    while (phaseOf(s).id !== 'encheres' || s.round === 1) s = nextPhase(s)
    expect(s.suppliers.find(x => x.id === 'carriere')?.min ?? 3.25).toBe(3.25)
  })

  it('« La BCE relève ses taux » : intérêts à 15 % en début de partie', () => {
    let s = newGame(teams(3), seeded(48))
    s.teams.t0.debt = 20
    while (phaseOf(s).id !== 'pioche') s = nextPhase(s)
    s.event = 'bce'
    const cash = s.teams.t0.cash
    s = nextPhase(s)
    expect(s.teams.t0.cash).toBe(cash - 3)
  })

  it('borne les corrections de l\'animateur (saisie en k€)', () => {
    const s = adjust(newGame(teams(3), seeded(49)), 't0', 4000, 0, 'faute de frappe')
    expect(s.teams.t0.cash).toBeLessThanOrEqual(65 + 100)
  })

  it('livraison : pas besoin de passer au marché sans briques en stock', () => {
    let s = newGame(teams(3), seeded(50))
    while (phaseOf(s).id !== 'livraison') s = nextPhase(s)
    const t = s.teams.t0
    t.contracts = []; t.bricks = 0
    expect(isReady(s, t)).toBe(true)
    t.bricks = 2
    expect(isReady(s, t)).toBe(false)
  })

  it('valide les finances, puis bloque les emprunts', () => {
    let s = newGame(teams(3), seeded(44))
    while (phaseOf(s).id !== 'finance') s = nextPhase(s)
    expect(isReady(s, s.teams.t0)).toBe(false)
    const r = applyAction(s, 't0', { type: 'finance_done' })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(isReady(s, s.teams.t0)).toBe(true)
    expect(applyAction(s, 't0', { type: 'loan', tranches: 1 }).ok).toBe(false)
  })

  it('emprunte d\'office une équipe à découvert', () => {
    let s = newGame(teams(3), seeded(47))
    while (phaseOf(s).id !== 'usines') s = nextPhase(s)
    s.teams.t0.cash = 1
    s = nextPhase(s)
    expect(s.teams.t0.cash).toBeGreaterThanOrEqual(0)
    expect(s.teams.t0.debt).toBe(10)
  })

  it('accepte de ne prendre aucun contrat', () => {
    let s = newGame(teams(3), seeded(53))
    while (phaseOf(s).id !== 'contrats') s = nextPhase(s)
    const r = applyAction(s, 't0', { type: 'contract', choice: 'none' })
    if (!r.ok) throw new Error(r.msg)
    expect(r.state.teams.t0.contracts).toHaveLength(0)
    expect(isReady(r.state, r.state.teams.t0)).toBe(true)
  })

  it('propose plus d\'argile chaque année', () => {
    let s = newGame(teams(4), seeded(59))
    const total: number[] = []
    while (!s.finished) {
      if (phaseOf(s).id === 'encheres' && !['tension', 'penurie', 'secheresse', 'nouveau'].includes(s.event)) total[s.round] = s.suppliers.reduce((a, x) => a + x.qty, 0)
      s = nextPhase(s)
    }
    const vals = total.filter(v => v != null)
    expect(vals[vals.length - 1]).toBeGreaterThan(vals[0])
  })
})
