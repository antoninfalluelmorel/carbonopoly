import { describe, expect, it } from 'vitest'
import { applyAction, newGame, nextPhase, phaseOf, produce, publicView, score, teamView } from './engine'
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
    if (ph === 'livraison') r = applyAction(s, id, { type: 'delivery', keep: 0 })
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

  it('permet de repiocher une fois puis de refuser un contrat', () => {
    let s = newGame(teams(3), seeded(19))
    while (phaseOf(s).id !== 'contrats') s = nextPhase(s)
    const cash = s.teams.t0.cash
    let r = applyAction(s, 't0', { type: 'contract', choice: 'redraw' })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(s.teams.t0.cash).toBe(cash - 1)
    expect(applyAction(s, 't0', { type: 'contract', choice: 'redraw' }).ok).toBe(false)
    r = applyAction(s, 't0', { type: 'contract', choice: 'refuse' })
    if (!r.ok) throw new Error(r.msg); s = r.state
    expect(s.teams.t0.contracts.filter(c => !c.extra)).toHaveLength(0)
    expect(applyAction(s, 't0', { type: 'contract', choice: 'accept' }).ok).toBe(false)
  })

  it('plafonne la production à la capacité des usines', () => {
    let s = newGame(teams(3), seeded(23))
    while (phaseOf(s).id !== 'production') s = nextPhase(s)
    s.teams.t0.clay = [{ supplier: 'reterre', name: 'ReTerre', qty: 9, t: 0.5 }]
    const r = applyAction(s, 't0', { type: 'production', clay: 9 })
    if (!r.ok) throw new Error(r.msg)
    expect(r.state.teams.t0.plan.clay).toBe(teamView(r.state, 't0').capacity)
  })
})
