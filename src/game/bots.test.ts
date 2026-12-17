import { describe, expect, it } from 'vitest'
import { brickTotals, newGame, nextPhase, score } from './engine'
import type { BotLevel, GameState } from './engine'
import { botPending, playBots } from './bots'

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
}

function botGame(levels: BotLevel[], seed: number, rounds?: number) {
  const rnd = seeded(seed)
  let s: GameState = newGame(levels.map((bot, i) => ({ id: `b${i}`, name: `Robot ${i}`, color: '#000', seat: i, players: [], bot })), rnd, { rounds })
  let guard = 0
  while (!s.finished && guard++ < 400) {
    s = playBots(s, rnd)
    s = nextPhase(s)
  }
  return s
}

describe('robots', () => {
  it('jouent une partie complète sans erreur et prennent toutes leurs décisions', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = botGame(['facile', 'moyen', 'expert', 'moyen'], seed)
      expect(s.finished).toBe(true)
      for (const t of Object.values(s.teams)) {
        expect(t.cash).toBeGreaterThanOrEqual(0)
        expect(t.history).toHaveLength(6)
        const b = brickTotals(t.history)
        expect(b.soldContract + b.soldMarket + t.bricks).toBe(b.bricks)
        expect(b.clayIn).toBeGreaterThan(0)
        expect(t.messages.filter(m => m.tone === 'err' && /invalide|introuvable|inconnue/.test(m.text))).toEqual([])
      }
    }
  })

  it('jouent des parties de 3 à 10 ans', () => {
    for (const rounds of [3, 4, 8, 10]) {
      const s = botGame(['moyen', 'expert', 'facile'], rounds, rounds)
      expect(s.finished).toBe(true)
      for (const t of Object.values(s.teams)) expect(t.history).toHaveLength(rounds)
    }
  })

  it('ne rejouent pas deux fois la même phase', () => {
    const rnd = seeded(3)
    let s = newGame([{ id: 'h', name: 'Humains', color: '#000', seat: 0, players: [] }, { id: 'b', name: 'Robot', color: '#111', seat: 1, players: [], bot: 'expert' }], rnd)
    s = playBots(s, rnd)
    expect(botPending(s, 'b')).toBe(false)
    expect(botPending(s, 'h')).toBe(false)
    expect(playBots(s, rnd)).toBe(s)
  })

  it('un niveau plus élevé gagne en moyenne et émet moins', () => {
    const tot: Record<BotLevel, { score: number; co2: number }> = { facile: { score: 0, co2: 0 }, moyen: { score: 0, co2: 0 }, expert: { score: 0, co2: 0 } }
    const levels: BotLevel[] = ['facile', 'moyen', 'expert']
    for (let seed = 1; seed <= 60; seed++) {
      // On fait tourner les sièges pour ne pas avantager un niveau.
      const order = levels.map((_, i) => levels[(i + seed) % 3])
      const s = botGame(order, seed)
      for (const t of Object.values(s.teams)) { tot[t.bot!].score += score(s, t).total / 60; tot[t.bot!].co2 += t.co2Total / 60 }
    }
    console.log(JSON.stringify(tot))
    expect(tot.expert.score).toBeGreaterThan(tot.moyen.score)
    expect(tot.moyen.score).toBeGreaterThan(tot.facile.score)
    expect(tot.expert.co2).toBeLessThan(tot.facile.co2)
  })
})
