// Simulation d'équilibrage avec les robots (ignorée par défaut) :
//   SIM_N=400 npx vitest run src/game/sim.balance.test.ts   → résultats dans /tmp/sim.txt
import { it } from 'vitest'
import { appendFileSync } from 'node:fs'
import { newGame, nextPhase, phaseOf, score } from './engine'
import type { BotLevel, GameState } from './engine'
import { playBots } from './bots'
import { EVENTS, PIOCHE } from './data'

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
}
type Rec = Record<string, number>
const add = (r: Rec, k: string, v = 1) => { r[k] = (r[k] ?? 0) + v }

function game(levels: BotLevel[], seed: number, rounds = 6) {
  const rnd = seeded(seed)
  // Math.random est aussi utilisé (cours de bourse, repioche) : on le fige pour la reproductibilité.
  let s: GameState = newGame(levels.map((bot, i) => ({ id: `b${i}`, name: `R${i}`, color: '#000', seat: i, players: [], bot })), rnd, { rounds })
  const seen = new Set<string>()
  const logs: { round: number; text: string }[] = []
  const events: string[] = []
  let supply = 0, unsold = 0
  let guard = 0
  while (!s.finished && guard++ < 400) {
    s = playBots(s, rnd)
    if (phaseOf(s).id === 'evenement' && events.length < s.round) events.push(s.event)
    if (phaseOf(s).id === 'production' && s.auction) { const tot = s.suppliers.reduce((a, x) => a + x.qty, 0); supply += tot; unsold += tot - s.auction.reduce((a, l) => a + l.served, 0) }
    for (const l of s.log) { const k = `${l.round}|${l.at}|${l.text}`; if (!seen.has(k)) { seen.add(k); logs.push(l) } }
    s = nextPhase(s)
  }
  for (const l of s.log) { const k = `${l.round}|${l.at}|${l.text}`; if (!seen.has(k)) { seen.add(k); logs.push(l) } }
  return { s, logs, events, supply, unsold }
}

function report(title: string, levels: BotLevel[], N: number, rounds = 6, rotate = true) {
  const out: string[] = [`\n===== ${title} (${N} parties, ${levels.length} équipes, ${rounds} ans) =====`]
  const winsLevel: Rec = {}, gamesLevel: Rec = {}, winsSeat: Rec = {}, winsFirst: Rec = {}
  const sum: Record<string, Rec> = {}
  let spread = 0, closeGames = 0, lowCo2Wins = 0, richestWins = 0
  const cardPlays: Rec = {}, cardWinPlays: Rec = {}
  const evDelta: Record<string, { n: number; cash: number; co2: number; bricks: number }> = {}
  const yearCash: number[] = Array(rounds).fill(0), yearCo2: number[] = Array(rounds).fill(0), yearBricks: number[] = Array(rounds).fill(0)
  let elecEnd = 0, gazEnd = 0, debtEnd = 0, teamsInDebt = 0, autoLoans = 0, capOver = 0, incomplete = 0, delivered = 0
  let coupsVsRank: number[] = [0, 0, 0, 0, 0], coupsCount: number[] = [0, 0, 0, 0, 0]
  let marketSales = 0, flowsTot: Rec = {}, supplyT = 0, unsoldT = 0, negScore = 0, debt50 = 0, minScore = Infinity, maxScore = -Infinity, maxDebt = 0
  for (let g = 0; g < N; g++) {
    const lv = rotate ? levels.map((_, i) => levels[(i + g) % levels.length]) : levels
    const { s, logs, events, supply: sp, unsold: us } = game(lv, 1000 + g, rounds)
    supplyT += sp; unsoldT += us
    const teams = Object.values(s.teams)
    const sc = teams.map(t => ({ t, sc: score(s, t) })).sort((a, b) => b.sc.total - a.sc.total)
    const win = sc[0]
    add(winsLevel, win.t.bot!); for (const t of teams) add(gamesLevel, t.bot!)
    add(winsSeat, String(win.t.seat))
    spread += sc[0].sc.total - sc[sc.length - 1].sc.total
    if (sc[0].sc.total - sc[1].sc.total < 3) closeGames++
    const minCo2 = Math.min(...teams.map(t => t.co2Total)); if (win.t.co2Total === minCo2) lowCo2Wins++
    const maxCash = Math.max(...teams.map(t => t.cash)); if (win.t.cash === maxCash) richestWins++
    // 1er joueur de l'année 1 = s.order initial inconnu après coup : on approche par firstSeat
    add(winsFirst, win.t.seat === s.firstSeat ? 'premier' : 'autre')
    for (const x of sc) {
      minScore = Math.min(minScore, x.sc.total); maxScore = Math.max(maxScore, x.sc.total); maxDebt = Math.max(maxDebt, x.t.debt ?? 0)
      if (x.sc.total < 0) negScore++; if ((x.t.debt ?? 0) >= 50) debt50++
      const k = x.t.bot!; sum[k] ??= {}
      add(sum[k], 'total', x.sc.total); add(sum[k], 'cash', x.sc.cash); add(sum[k], 'usines', x.sc.factories); add(sum[k], 'carbone', x.sc.carbon); add(sum[k], 'dette', x.sc.debt); add(sum[k], 'co2', x.t.co2Total)
      elecEnd += x.t.factories.filter(f => f.type === 'elec').length; gazEnd += x.t.factories.filter(f => f.type === 'gaz').length
      debtEnd += x.t.debt ?? 0; if ((x.t.debt ?? 0) > 0) teamsInDebt++
      x.t.history.forEach((h, i) => {
        const prev = i ? x.t.history[i - 1].cash : 65
        yearCash[i] += h.cash - prev; yearCo2[i] += h.co2Round; yearBricks[i] += h.bricks
        const ev = events[i] ?? '?'
        evDelta[ev] ??= { n: 0, cash: 0, co2: 0, bricks: 0 }
        evDelta[ev].n++; evDelta[ev].cash += h.cash - prev; evDelta[ev].co2 += h.co2Round; evDelta[ev].bricks += h.bricks
        if (h.flows) for (const [k2, v] of Object.entries(h.flows)) add(flowsTot, k2, v)
      })
    }
    const rankOf: Record<string, number> = {}; sc.forEach((x, i) => { rankOf[x.t.name] = i })
    for (const l of logs) {
      const m = /^(R\d) joue « (.+?) »(?: contre (R\d))?/.exec(l.text)
      if (m) {
        add(cardPlays, m[2]); if (rankOf[m[1]] === 0) add(cardWinPlays, m[2])
        if (m[3] && PIOCHE.find(c => c.name === m[2])?.kind === 'coup') { coupsVsRank[rankOf[m[3]]]++ }
      }
      if (/emprunte d'office|Emprunt automatique|d'office/i.test(l.text)) autoLoans++
      if (/vend .* au marché|au marché/.test(l.text)) marketSales++
    }
    for (const t of teams) {
      for (const d of t.deliveries) { if (d.status === 'plafond dépassé') capOver++; else if (d.status === 'incomplet') incomplete++; else delivered++ }
      coupsCount[rankOf[t.name]]++
    }
  }
  const nT = N * levels.length
  out.push(`Victoires par niveau : ${Object.entries(winsLevel).map(([k, v]) => `${k} ${(100 * v / N).toFixed(0)} %`).join(', ')}`)
  out.push(`Victoires par siège : ${Object.entries(winsSeat).map(([k, v]) => `siège ${k} ${(100 * v / N).toFixed(0)} %`).join(', ')} ; le 1er joueur de l'année 1 gagne ${(100 * (winsFirst.premier ?? 0) / N).toFixed(0)} %`)
  out.push(`Écart moyen 1er-dernier : ${(spread / N).toFixed(1)} k€ ; parties serrées (<3 k€ entre 1er et 2e) : ${(100 * closeGames / N).toFixed(0)} %`)
  out.push(`Le vainqueur a le moins de CO2 : ${(100 * lowCo2Wins / N).toFixed(0)} % ; a le plus de cash : ${(100 * richestWins / N).toFixed(0)} %`)
  for (const [k, r] of Object.entries(sum)) {
    const n = gamesLevel[k]
    out.push(`  ${k.padEnd(7)} score ${(r.total / n).toFixed(1)} = cash ${(r.cash / n).toFixed(1)} + usines/2 ${(r.usines / n / 2).toFixed(1)} − carbone ${(r.carbone / n).toFixed(1)} − dette ${(r.dette / n).toFixed(1)} | CO2 ${(r.co2 / n).toFixed(0)} t`)
  }
  out.push(`Score min ${minScore.toFixed(1)} ; score max ${maxScore.toFixed(1)} ; dette max ${maxDebt} k€`)
  out.push(`Argile invendue : ${(100 * unsoldT / Math.max(1, supplyT)).toFixed(0)} % ; score négatif : ${(100 * negScore / nT).toFixed(0)} % des équipes ; dette ≥ 50 k€ : ${(100 * debt50 / nT).toFixed(0)} %`)
  out.push(`Usines en fin de partie (par équipe) : gaz ${(gazEnd / nT).toFixed(2)}, élec ${(elecEnd / nT).toFixed(2)} ; dette moyenne ${(debtEnd / nT).toFixed(1)} k€, ${(100 * teamsInDebt / nT).toFixed(0)} % des équipes endettées`)
  out.push(`Livraisons : ${delivered} livrées, ${incomplete} incomplètes, ${capOver} plafond dépassé ; emprunts d'office (lignes de journal) : ${autoLoans}`)
  out.push(`Par année (moyenne par équipe) : Δcash ${yearCash.map(v => (v / nT).toFixed(1)).join(' / ')} ; CO2 ${yearCo2.map(v => (v / nT).toFixed(1)).join(' / ')} ; briques ${yearBricks.map(v => (v / nT).toFixed(1)).join(' / ')}`)
  out.push(`Flux totaux par équipe et par partie : ${Object.entries(flowsTot).map(([k, v]) => `${k} ${(v / nT).toFixed(1)}`).join(', ')}`)
  out.push('Événements (moyenne par équipe l\'année de l\'événement) :')
  for (const [k, v] of Object.entries(evDelta).sort((a, b) => a[1].cash / a[1].n - b[1].cash / b[1].n)) {
    out.push(`  ${(EVENTS.find(e => e.id === k)?.name ?? k).padEnd(28)} n=${String(v.n).padStart(5)} Δcash ${(v.cash / v.n).toFixed(1).padStart(6)}  CO2 ${(v.co2 / v.n).toFixed(1).padStart(5)}  briques ${(v.bricks / v.n).toFixed(1)}`)
  }
  out.push('Cartes jouées (par partie) et part jouée par le vainqueur :')
  for (const [k, v] of Object.entries(cardPlays).sort((a, b) => b[1] - a[1])) out.push(`  ${k.padEnd(28)} ${(v / N).toFixed(2)}  vainqueur ${(100 * (cardWinPlays[k] ?? 0) / v).toFixed(0)} %`)
  out.push(`Coups bas reçus par rang final (par équipe) : ${coupsVsRank.slice(0, levels.length).map((v, i) => `${i + 1}e ${(v / Math.max(1, coupsCount[i])).toFixed(2)}`).join(', ')}`)
  appendFileSync('/tmp/sim.txt', out.join('\n') + '\n')
}

it.skipIf(!process.env.SIM_N)('équilibrage', () => {
  const N = Number(process.env.SIM_N ?? 400)
  report('Miroir : 4 robots moyens', ['moyen', 'moyen', 'moyen', 'moyen'], N, 6, false)
  report('Miroir : 4 robots experts', ['expert', 'expert', 'expert', 'expert'], N, 6, false)
  report('Mixte : facile / moyen / expert / moyen', ['facile', 'moyen', 'expert', 'moyen'], N)
  report('3 équipes : facile / moyen / expert', ['facile', 'moyen', 'expert'], N)
  report('Miroir 3 équipes moyennes', ['moyen', 'moyen', 'moyen'], N, 6, false)
  report('Miroir 4 moyens, 4 ans', ['moyen', 'moyen', 'moyen', 'moyen'], N, 4, false)
  report('Miroir 4 moyens, 8 ans', ['moyen', 'moyen', 'moyen', 'moyen'], N, 8, false)
}, 600000)
