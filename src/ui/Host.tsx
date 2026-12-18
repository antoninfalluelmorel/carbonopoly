import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import QRCode from 'qrcode'
import { fetchGame, fetchTeams, gameChannel, rpc } from '../lib/supabase'
import type { GameRow, TeamRow } from '../lib/supabase'
import { hostSession, loadBots, saveBots } from '../lib/store'
import type { LobbyBot } from '../lib/store'
import { FACTORIES, PARAMS, DECOR } from '../game/data'
import {
  EV, adjust, roundsOf, brickTotals, applyAction, isReady, runCost, newGame, nextPhase, phaseOf, publicView, teamView, yearOf,
} from '../game/engine'
import type { Action, BotLevel, GameState, PublicView } from '../game/engine'
import { BOT_LEVELS, BOT_NAMES, botLevelName, botPending, playBots } from '../game/bots'
import { startTicker } from '../lib/ticker'
import {
  Co2Track, EndCharts, EventCard, Factories, Header, Modal, PhaseSplash, PhaseTrack, Ranking, RegCard, ShareChart, Timer, fmt, keur, tonnes,
  InfoTip, Stepper,
} from './common'
import { PHASES, regLabel } from './labels'
import { Clay, Cloud } from './icons'

interface Pending { id: number; team_id: string; payload: Action; from_host?: boolean }

/** Délai de réflexion des robots après le début d'une phase (ms). */
const BOT_DELAY = 2000
const botsDue = (s: GameState | null) => !!s && !s.finished && Date.now() - s.phaseStartedAt >= BOT_DELAY && s.teamIds.some(id => botPending(s, id))

/** Nombre maximal de briqueteries (équipes et robots) dans une partie. */
const MAX_TEAMS = 6
const TEAM_COLORS = ['#c8553d', '#2f8f6b', '#3a6ea5', '#c99a1a', '#8a5a9e', '#5b6b73']

export default function Host({ gameId }: { gameId: string }) {
  const sess = useMemo(() => hostSession(gameId), [gameId])
  const [game, setGame] = useState<GameRow | null>(null)
  const [teams, setTeams] = useState<TeamRow[]>([])
  const [state, setStateRaw] = useState<GameState | null>(null)
  // L'état le plus récent, lu par les actions de l'animateur (évite d'avancer sur un état périmé
  // et de perdre une décision d'équipe arrivée juste avant le clic).
  const cur = useRef<GameState | null>(null)
  const setState = useCallback((s: GameState | null) => { cur.current = s; setStateRaw(s) }, [])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<string[] | null>(null)
  const [showDecor, setShowDecor] = useState(false)
  const [bots, setBotsRaw] = useState<LobbyBot[]>(() => loadBots(gameId))
  const setBots = (b: LobbyBot[]) => { saveBots(gameId, b); setBotsRaw(b) }
  const roundsKey = `carbonopoly-rounds-${gameId}`
  const [rounds, setRoundsRaw] = useState<number>(() => Number(localStorage.getItem(roundsKey)) || PARAMS.rounds)
  const setRounds = (n: number) => { localStorage.setItem(roundsKey, String(n)); setRoundsRaw(n) }
  const queue = useRef<Promise<void>>(Promise.resolve())
  const undo = useRef<GameState[]>([])
  const chan = useRef<ReturnType<typeof gameChannel> | null>(null)
  const token = sess?.token ?? ''

  const run = useCallback((fn: () => Promise<void>) => {
    queue.current = queue.current.then(fn).catch(e => setErr((e as Error).message))
    return queue.current
  }, [])

  const persist = useCallback(async (s: GameState, processed: { id: number; result: string }[] = []) => {
    // Les robots n'ont pas d'écran : pas de vue privée à enregistrer pour eux.
    const views = Object.fromEntries(s.teamIds.filter(id => !s.teams[id].bot).map(id => [id, teamView(s, id)]))
    await rpc('host_save', {
      p_game: gameId, p_token: token, p_status: s.finished ? 'finished' : 'playing',
      p_state: s, p_public: publicView(s), p_views: views, p_processed: processed,
    })
    setState(s)
    chan.current?.send('state')
  }, [gameId, token, setState])

  // Charge l'état et traite les décisions envoyées par les équipes, puis fait jouer les robots
  // dont c'est le tour : un seul enregistrement pour le tout. Une synchro déjà en file suffit.
  const syncQueued = useRef<Promise<void> | null>(null)
  const sync = useCallback(() => syncQueued.current ?? (syncQueued.current = run(async () => {
    syncQueued.current = null
    const r = await rpc<{ state: GameState; pending: Pending[]; pins: Record<string, string> }>('host_load', { p_game: gameId, p_token: token })
    let s: GameState | null = r.state?.started ? r.state : null
    if (!s) {
      setState(null)
      setTeams(await fetchTeams(gameId))
      setGame(await fetchGame(gameId))
      return
    }
    const processed: { id: number; result: string }[] = []
    if (r.pending.length) {
      for (const a of r.pending) {
        if (a.from_host) {
          // Correction envoyée depuis l'onglet confidentiel
          const p = a.payload
          if (p.type === 'adjust' && s.teams[p.team]) s = adjust(s, p.team, Number(p.cash) || 0, Number(p.co2) || 0, String(p.note ?? '').slice(0, 80))
          processed.push({ id: a.id, result: 'ok' })
          continue
        }
        const res = applyAction(s, a.team_id, a.payload)
        if (res.ok) s = res.state
        else if (s.teams[a.team_id]) {
          s = structuredClone(s)
          s.teams[a.team_id].messages.push({ at: Date.now(), text: res.msg, tone: 'err' })
        }
        processed.push({ id: a.id, result: res.ok ? 'ok' : res.msg })
      }
    }
    if (botsDue(s)) s = playBots(s)
    if (s !== r.state || processed.length) await persist(s, processed)
    else setState(s)
    setErr('')
  })), [gameId, token, run, persist, setState])

  useEffect(() => {
    if (!sess) return
    fetchGame(gameId).then(setGame).catch(e => setErr(e.message))
    chan.current = gameChannel(gameId, ev => { if (ev === 'action') sync() })
    sync()
    // Battement d'une seconde : synchro complète toutes les 4 s, ou dès que des robots doivent jouer.
    let n = 0
    const stop = startTicker(1000, () => { if (++n % 4 === 0 || botsDue(cur.current)) sync() })
    return () => { stop(); chan.current?.close() }
  }, [gameId, sess, sync])

  // Passage automatique à la phase suivante quand le temps est écoulé (désactivable).
  const [autoNext, setAutoNextRaw] = useState(() => localStorage.getItem(`carbonopoly-auto-${gameId}`) !== '0')
  const setAutoNext = (v: boolean) => { localStorage.setItem(`carbonopoly-auto-${gameId}`, v ? '1' : '0'); setAutoNextRaw(v) }
  const advanceRef = useRef<() => void>(() => {})
  const fired = useRef(0)
  useEffect(() => {
    if (!autoNext) return
    return startTicker(1000, () => {
      const s = cur.current
      if (!s || s.finished) return
      if (Date.now() - s.phaseStartedAt >= phaseOf(s).minutes * 60000 && fired.current !== s.phaseStartedAt) {
        fired.current = s.phaseStartedAt
        advanceRef.current()
      }
    })
  }, [autoNext])

  if (!sess) return <NoAccess />

  const start = () => run(async () => {
    setBusy(true)
    try {
      const t = await fetchTeams(gameId)
      if (t.length + bots.length < 2) throw new Error('Il faut au moins 2 briqueteries pour lancer la partie.')
      if (t.length + bots.length > MAX_TEAMS) throw new Error(`${MAX_TEAMS} briqueteries au plus : retirez un robot.`)
      const free = TEAM_COLORS.filter(c => !t.some(x => x.color === c))
      const seat0 = Math.max(3, ...t.map(x => x.seat)) + 1
      const s = newGame([
        ...t.map(x => ({ id: x.id, name: x.name, color: x.color, seat: x.seat, players: x.players })),
        ...bots.map((b, i) => ({ id: b.id, name: b.name, color: free[i % free.length], seat: seat0 + i, players: [], bot: b.level })),
      ], Math.random, { rounds })
      await persist(s)
      setGame(await fetchGame(gameId))
    } finally { setBusy(false) }
  })

  const advance = async () => {
    await sync()
    await run(async () => {
      const s = cur.current
      if (!s) return
      setBusy(true)
      try {
        undo.current.push(s)
        if (undo.current.length > 20) undo.current.shift()
        // Un robot qui n'a pas encore joué décide maintenant, avant la fin de la phase.
        await persist(nextPhase(playBots(s)))
      } finally { setBusy(false); setConfirm(null) }
    })
  }

  advanceRef.current = () => { void advance() }

  const askAdvance = async () => {
    await sync()
    const s = cur.current
    if (!s) return
    const ph = phaseOf(s)
    const late = ph.decision ? s.teamIds.filter(id => !s.teams[id].bot && !isReady(s, s.teams[id])).map(id => s.teams[id].name) : []
    if (late.length) setConfirm(late); else advance()
  }

  const back = () => run(async () => {
    const prev = undo.current.pop()
    if (prev) await persist({ ...prev, phaseStartedAt: Date.now() })
  })

  if (!game) return <><Header /><main className="wrap" style={{ paddingTop: 24 }}>{err ? <div className="error">{err}</div> : <p>Chargement…</p>}</main></>

  if (!state) return <Lobby game={game} teams={teams} bots={bots} setBots={setBots} rounds={rounds} setRounds={setRounds} err={err} busy={busy} onStart={start} onRemove={id => run(async () => { await rpc('host_remove_team', { p_game: gameId, p_token: token, p_team: id }); setTeams(await fetchTeams(gameId)) })} onDecor={() => setShowDecor(true)} showDecor={showDecor} closeDecor={() => setShowDecor(false)} />

  const pv = publicView(state)
  const ph = phaseOf(state)
  const nextLabel = state.finished ? '' : ph.id === 'bilan' ? (state.round >= roundsOf(state) ? 'Terminer la partie' : `Passer à l'année ${yearOf(state.round + 1)}`) : `Phase ${ph.n + 1} : ${PHASES[state.phase + 1].name}`

  return (
    <>
      <Header>
        <span className="pill">Session {game.code}</span>
        <span className="pill">{game.name}</span>
        <a className="btn small ghost" href={`#/animer/${gameId}/coulisses`} target="_blank" rel="noopener">Onglet confidentiel ↗</a>
      </Header>
      <PhaseSplash round={state.round} phase={state.phase} year={pv.year} />
      <main className="wrap">
        {state.finished ? (
          <section className="stack" style={{ paddingBlock: 24 }}>
            <h1>Fin de la partie : la quatrième génération prend la main</h1>
            <p className="say">« Regardez le classement à la seule trésorerie, puis le classement une fois le carbone compté. L’équipe la plus riche est-elle aussi la gagnante ? Ce que vous transmettez à la génération suivante, c’est aussi votre empreinte carbone. »</p>
            <Ranking pv={pv} />
            <EndCharts pv={pv} />
            <BrickDebrief s={state} />
            <div className="card stack"><h3 style={{ margin: 0 }}>Cours de bourse</h3><ShareChart pv={pv} /></div>
            <Debrief />
            <div className="row"><button className="btn ghost" onClick={back} disabled={!undo.current.length}>Annuler la fin de partie</button></div>
          </section>
        ) : (
          <div className="layout">
            <section className="stack">
              <div className="row between">
                <h1 style={{ margin: 0 }}>Année {pv.year} <small style={{ fontSize: '0.5em' }}>· tour {state.round} sur {roundsOf(state)}</small></h1>
                <span className="pill">Première équipe : {state.teams[state.order[0]].name}</span>
              </div>
              <PhaseTrack phase={state.phase} />
              {err && <div className="error">{err}</div>}
              <div className="card phase-card stack">
                <div className="phase-head">
                  <h2 style={{ margin: 0 }}>{ph.n}. {ph.name}</h2>
                  <span className="row" style={{ gap: 8 }}>
                    <button type="button" className={`btn small ${autoNext ? '' : 'ghost'}`} onClick={() => setAutoNext(!autoNext)} title="Passe à la phase suivante quand le temps est écoulé">{autoNext ? '⏱ Auto' : '⏸ Manuel'}</button>
                    <Timer since={state.phaseStartedAt} minutes={ph.minutes} />
                  </span>
                </div>
                <p style={{ margin: 0 }}>{ph.host}</p>
                <p className="say" style={{ margin: 0 }}>{ph.id === 'bilan' ? `« Fin de l’année ${pv.year}… » ${pv.question}` : ph.say}</p>
                <PhaseDetail s={state} pv={pv} />
                <div className="row between">
                  <button className="btn ghost small" onClick={back} disabled={!undo.current.length || busy}>Annuler la dernière phase</button>
                  <button className="btn brick big" onClick={askAdvance} disabled={busy}>{nextLabel} →</button>
                </div>
              </div>
              <h3 style={{ marginTop: 8 }}>Les briqueteries</h3>
              <p className="muted" style={{ margin: 0 }}>Cet écran peut être projeté : il ne montre ni les trésoreries ni les contrats. Ils sont dans l'onglet confidentiel.</p>
              <div className="teams-board">
                {pv.teams.map(t => (
                  <div className="tcard" key={t.id} style={{ ['--c' as string]: t.color }}>
                    <div className="row between">
                      <h4>{t.name}</h4>
                      {ph.decision && <span className={`status ${t.ready ? 'ok' : 'wait'}`}>{t.ready ? 'Décision envoyée' : t.bot ? 'Réfléchit…' : 'En attente de décision'}</span>}
                    </div>
                    {t.bot && <small className="muted">Robot · niveau {botLevelName(t.bot)}</small>}
                    <Factories gaz={t.gaz} elec={t.elec} />
                    <dl className="kv">
                      <dt>CO2 de l'année</dt><dd>{tonnes(t.co2Round)}</dd>
                      <dt>CO2 cumulé</dt><dd>{tonnes(t.co2Total)}</dd>
                    </dl>
                  </div>
                ))}
              </div>
            </section>
            <aside className="stack">
              <div className="card stack">
                <h3 className="row" style={{ gap: 6 }}><Cloud size={24} /> Suivi des émissions</h3>
                <Co2Track pv={pv} />
                <p style={{ margin: 0 }}>Prix du CO2 : <b>{state.co2Price} €/t</b></p>
              </div>
              <div className="card stack">
                <h3>En vigueur</h3>
                {state.regulations.length ? state.regulations.map(r => <div key={r}><b>{regLabel(r).name}</b><br /><small>{regLabel(r).effect}</small></div>) : <small>Aucune réglementation pour l'instant.</small>}
                {state.phase >= 1 && <EventCard id={state.event} text={pv.eventText} />}
              </div>
            </aside>
          </div>
        )}
      </main>
      {confirm && (
        <Modal onClose={() => setConfirm(null)}>
          <h3>Des équipes n'ont pas décidé</h3>
          <p>{confirm.join(', ')} {confirm.length > 1 ? "n'ont" : "n'a"} pas encore validé. Le choix par défaut sera appliqué : {defaultText(ph.id)}</p>
          <div className="row"><button className="btn brick" onClick={advance}>Passer quand même</button><button className="btn ghost" onClick={() => setConfirm(null)}>Attendre</button></div>
        </Modal>
      )}
    </>
  )
}

function defaultText(id: string) {
  switch (id) {
    case 'contrats': return 'les contrats pas encore décidés sont acceptés.'
    case 'usines': return 'les usines restent les mêmes.'
    case 'encheres': return "aucune argile achetée aux enchères."
    case 'production': return 'toutes les argiles utiles sont transformées.'
    case 'livraison': return "les contrats sont livrés d'office et les briques restantes gardées en stock."
    default: return 'aucun changement.'
  }
}

function PhaseDetail({ s, pv }: { s: GameState; pv: PublicView }) {
  const ph = phaseOf(s)
  switch (ph.id) {
    case 'reglementation':
      return s.regDrawn ? <div className="drawn"><RegCard id={s.regDrawn} fresh /></div>
        : <p className="note">Pas de réglementation au tour 1. Annoncez qu'une réglementation tombera à chaque tour suivant et restera jusqu'à la fin.</p>
    case 'evenement':
      return <div className="drawn"><EventCard id={s.event} text={pv.eventText} /></div>
    case 'finance':
      return <p className="note">Intérêts payés (10 % de la dette). Les équipes empruntent ou remboursent par tranches de 10 k€ depuis leur écran. Les dettes restent confidentielles.</p>
    case 'contrats':
      return <p className="note">Chaque équipe voit ses contrats sur son écran : accepter, refuser, ou en piocher d'autres (gratuit, puis 1 k€, 2 k€…). Ils restent confidentiels.</p>
    case 'usines':
      return <p className="note">Usine à gaz : {keur(FACTORIES.gaz.price)}, fonctionnement {keur(runCost(s, 'gaz'))}/an, {FACTORIES.gaz.co2} t/an. Usine électrique : {keur(FACTORIES.elec.price - (s.event === 'subvention' ? EV.subvention(s) : 0))}, fonctionnement {keur(runCost(s, 'elec'))}/an, {FACTORIES.elec.co2} t/an. Revente : moitié du prix.</p>
    case 'pioche':
      return <p className="note">Chaque équipe a reçu {s.event === 'salon' ? 'deux cartes (Salon professionnel)' : 'une carte'}. Elles se jouent à tout moment depuis les écrans des équipes. Une équipe ne subit qu'un coup bas par an.</p>
    case 'encheres':
      return (
        <div className="scroll">
          <table>
            <thead><tr><th>Fournisseur</th><th className="num">Argiles</th><th className="num">CO2 / argile</th><th className="num">Prix min.</th><th>Donnée</th></tr></thead>
            <tbody>{s.suppliers.map(x => (
              <tr key={x.id}><td><b>{x.name}</b><br /><small>{x.origin}</small></td><td className="num">{x.qty}</td><td className="num">{fmt(x.t)} t</td><td className="num">{keur(x.min)}{x.surcharge ? ` +${x.surcharge}` : ''}</td><td>{x.data ? 'Publiée' : <span className="pill bad">Non publiée</span>}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )
    case 'production':
    case 'livraison':
      return s.auction?.length ? <AuctionTable key={pv.phaseId} s={s} open={pv.phaseId === 'production'} /> : null
    case 'bilan':
      return (
        <div className="stack">
        <div className="stack" style={{ gap: 6 }}><h3 style={{ margin: 0 }}>Cours de bourse</h3><ShareChart pv={pv} /></div>
        <div className="scroll">
          <table>
            <thead><tr><th>Briqueterie</th><th className="num">CO2 de l'année</th><th className="num">CO2 cumulé</th></tr></thead>
            <tbody>{pv.teams.map(t => {
              const h = t.history[t.history.length - 1]
              return <tr key={t.id}><td><b>{t.name}</b></td><td className="num">{h ? tonnes(h.co2Round) : '—'}</td><td className="num">{tonnes(t.co2Total)}</td></tr>
            })}</tbody>
          </table>
        </div>
        </div>
      )
  }
}

/** Débriefing : l'économie de la brique, équipe par équipe (révélée en fin de partie). */
function BrickDebrief({ s }: { s: GameState }) {
  const rows = s.teamIds.map(id => ({ t: s.teams[id], x: brickTotals(s.teams[id].history) }))
  const k2 = (v: number | null) => (v == null ? '—' : keur(Math.round(v * 100) / 100))
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>L'économie de vos briques</h3>
      <div className="scroll">
        <table className="dash-table">
          <thead><tr><th>Briqueterie</th><th className="num">Argile achetée</th><th className="num">Briques produites</th><th className="num">Vendues aux contrats</th><th className="num">Vendues au marché</th><th className="num">Coût de revient</th><th className="num">Prix moyen</th><th className="num">Marge / brique</th><th className="num">Taux de marge</th><th className="num">CO2 / brique</th></tr></thead>
          <tbody>{rows.map(({ t, x }) => (
            <tr key={t.id}>
              <td><span className="dot" style={{ background: t.color }} /> {t.name}</td>
              <td className="num">{x.clayIn}</td><td className="num">{x.bricks}</td><td className="num">{x.soldContract}</td><td className="num">{x.soldMarket}</td>
              <td className="num">{k2(x.unitCost)}</td><td className="num">{k2(x.unitPrice)}</td><td className="num"><b>{k2(x.margin)}</b></td>
              <td className="num">{x.rate == null ? '—' : `${Math.round(x.rate * 100)} %`}</td>
              <td className="num">{x.bricks ? `${fmt(t.co2Total / x.bricks, 2)} t` : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <small className="muted">« Qui a la meilleure marge ? Est-ce aussi celui qui émet le moins par brique ? »</small>
    </div>
  )
}

/** Résultats des enchères, fournisseur par fournisseur : qui a eu combien d'argiles, à quel prix. */
export function AuctionTable({ s, open = true }: { s: GameState; open?: boolean }) {
  const lines = s.auction ?? []
  return (
    <details open={open}>
      <summary><b>Résultats des enchères</b></summary>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', marginTop: 8 }}>
        {s.suppliers.map(sup => {
          const ls = lines.filter(l => l.supplier === sup.id)
          const served = ls.reduce((a, l) => a + l.served, 0)
          return (
            <div key={sup.id} className="gcard">
              <div className="row between"><h4>{sup.name}</h4><small className="row" style={{ gap: 3 }}>{served}/{sup.qty} <Clay size={16} /></small></div>
              {ls.length ? ls.map((l, i) => (
                <div key={i} className="served-row">
                  <span className="served-who"><span><span className="dot" style={{ background: s.teams[l.team].color }} /><em>{s.teams[l.team].name}</em></span><small className="muted">{keur(l.price)} l'argile</small></span>
                  <span className="row" style={{ gap: 4 }}><span className="pile">{Array.from({ length: l.asked }, (_, k) => <span key={k} style={{ opacity: k < l.served ? 1 : 0.25 }}><Clay size={14} /></span>)}</span><b>{l.served}/{l.asked}</b></span>
                </div>
              )) : <small className="muted">Aucune offre</small>}
            </div>
          )
        })}
      </div>
    </details>
  )
}

const NUM = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']
const decorText = (n: number) => DECOR.replace('six ans', `${NUM[n] ?? n} ans`)

function Lobby({ game, teams, bots, setBots, rounds, setRounds, err, busy, onStart, onRemove, onDecor, showDecor, closeDecor }: {
  game: GameRow; teams: TeamRow[]; bots: LobbyBot[]; setBots: (b: LobbyBot[]) => void; rounds: number; setRounds: (n: number) => void; err: string; busy: boolean
  onStart: () => void; onRemove: (id: string) => void; onDecor: () => void; showDecor: boolean; closeDecor: () => void
}) {
  const [qr, setQr] = useState('')
  const link = `${location.origin}${location.pathname}#/rejoindre/${game.code}`
  const [level, setLevel] = useState<BotLevel>('moyen')
  const total = teams.length + bots.length
  const addBot = () => {
    const used = new Set([...teams.map(t => t.name), ...bots.map(b => b.name)])
    const base = BOT_NAMES.find(n => !used.has(`🤖 ${n}`)) ?? `Robot ${bots.length + 1}`
    setBots([...bots, { id: `bot-${Date.now().toString(36)}-${bots.length}`, name: `🤖 ${base}`, level }])
  }
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#3a3940' } }).then(setQr) }, [link])
  return (
    <>
      <Header><span className="pill">{game.name}</span></Header>
      <main className="wrap" style={{ paddingBlock: 24 }}>
        <div className="layout">
          <section className="card stack">
            <h1>Le salon de la session</h1>
            <p>Projetez cet écran. Dans chaque équipe, une personne ouvre le site et crée sa briqueterie avec ce code :</p>
            <div className="row" style={{ gap: 24 }}>
              <div className="code-big">{game.code}</div>
              {qr && <img className="qr" src={qr} alt={`QR code pour rejoindre la session ${game.code}`} />}
            </div>
            <small>Lien direct : <a href={link}>{link}</a></small>
            <h3>Briqueteries inscrites ({total}/{bots.length ? MAX_TEAMS : 4})</h3>
            {total === 0 && <p className="muted">En attente des équipes…</p>}
            <div className="teams-board">
              {teams.map(t => (
                <div key={t.id} className="tcard" style={{ ['--c' as string]: t.color }}>
                  <h4>{t.name}</h4>
                  <small>{t.players.join(', ') || 'Aucun prénom'}</small>
                  <button className="btn small ghost" onClick={() => onRemove(t.id)}>Retirer</button>
                </div>
              ))}
              {bots.map(b => (
                <div key={b.id} className="tcard">
                  <h4>{b.name}</h4>
                  <small>Robot · niveau {botLevelName(b.level)}</small>
                  <button className="btn small ghost" onClick={() => setBots(bots.filter(x => x.id !== b.id))}>Retirer</button>
                </div>
              ))}
            </div>
            <div className="card stack" style={{ background: 'var(--cream)' }}>
              <h3 style={{ margin: 0 }}>🤖 Ajouter des robots</h3>
              <p className="muted" style={{ margin: 0 }}>Pas assez de joueurs, ou envie de corser la partie ? Des briqueteries robots jouent avec les mêmes règles, depuis cet onglet.</p>
              <div className="row" role="radiogroup" aria-label="Niveau du robot">
                {BOT_LEVELS.map(l => (
                  <button key={l.id} type="button" role="radio" aria-checked={level === l.id} className={`btn small ${level === l.id ? '' : 'ghost'}`} title={l.desc} onClick={() => setLevel(l.id)}>{l.name}</button>
                ))}
              </div>
              <small>{BOT_LEVELS.find(l => l.id === level)!.desc}</small>
              <div className="row"><button className="btn" type="button" onClick={addBot} disabled={total >= MAX_TEAMS}>Ajouter un robot {botLevelName(level).toLowerCase()}</button></div>
            </div>
            <div className="row between card" style={{ background: 'var(--cream)' }}>
              <span className="row" style={{ gap: 6 }}><b>📅 Durée de la partie</b>
                <InfoTip>Un tour par année. Les contrats, les événements et l'offre d'argile montent en puissance sur la durée choisie ; la dernière année reste la plus dure. Comptez environ 20 minutes par année.</InfoTip></span>
              <Stepper value={rounds} onChange={setRounds} min={PARAMS.minRounds} max={PARAMS.maxRounds} label="années" format={n => `${n} ans`} />
            </div>
            {err && <div className="error">{err}</div>}
            <div className="row">
              <button className="btn brick big" disabled={total < 2 || total > MAX_TEAMS || busy} onClick={onStart}>Lancer la partie</button>
              <button className="btn ghost" onClick={onDecor}>Raconter le décor</button>
            </div>
            <small>La partie se joue à 3 ou 4 briqueteries, robots compris (2 pour un essai). Une fois lancée, plus personne ne peut créer de briqueterie ; les coéquipiers rejoignent la leur avec son code PIN.</small>
          </section>
          <aside className="card stack">
            <h3>Avant de lancer</h3>
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              <li>Chaque équipe reçoit 65 k€ et une usine à gaz.</li>
              <li>Racontez le décor de la briqueterie familiale.</li>
              <li>Les règles en une minute : acheter de l'argile, la transformer en briques, livrer ses clients. Chaque argile et chaque usine émettent du CO2, et ce carbone a un prix.</li>
              <li>Le carbone est public, la trésorerie est cachée.</li>
              <li>Le tour 1 se joue pas à pas, les suivants en 20 minutes environ.</li>
            </ol>
            <p className="note" style={{ margin: 0 }}>Gardez cet onglet ouvert pendant toute la partie : c'est lui qui applique les règles et enregistre les décisions des équipes.</p>
          </aside>
        </div>
      </main>
      {showDecor && <Modal onClose={closeDecor}><h3>Le décor, à raconter</h3><p className="say">« {decorText(rounds)} »</p><button className="btn" onClick={closeDecor}>Fermer</button></Modal>}
    </>
  )
}

export function Adjust({ s, onClose, onSave }: { s: GameState; onClose: () => void; onSave: (t: string, cash: number, co2: number, note: string) => void }) {
  // Les robots ne sont pas dans la base : on ne peut corriger que les équipes humaines.
  const humans = s.teamIds.filter(id => !s.teams[id].bot)
  const [team, setTeam] = useState(humans[0])
  const [cash, setCash] = useState('0')
  const [co2, setCo2] = useState('0')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const cashN = Number(cash.replace(',', '.').replace(/\s/g, ''))
  const co2N = Number(co2.replace(',', '.').replace(/\s/g, ''))
  const big = Math.abs(cashN) >= 1000
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!Number.isFinite(cashN) || !Number.isFinite(co2N)) return setErr('Saisissez des nombres.')
    if (Math.abs(cashN) > PARAMS.maxAdjustCash) return setErr(`La trésorerie se saisit en k€ : pour 4 000 €, tapez 4. Au plus ±${PARAMS.maxAdjustCash} k€ par correction.`)
    if (Math.abs(co2N) > PARAMS.maxAdjustCo2) return setErr(`Au plus ±${PARAMS.maxAdjustCo2} t par correction.`)
    if (!cashN && !co2N) return setErr('Rien à corriger.')
    onSave(team, cashN, co2N, note)
  }
  return (
    <Modal onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <h3>Corriger un compte</h3>
        <p className="muted" style={{ margin: 0 }}>Pour une carte jouée sur table, une erreur de saisie ou une règle maison. La correction apparaît dans le journal.</p>
        <label><span>Briqueterie</span><select value={team} onChange={e => setTeam(e.target.value)}>{humans.map(id => <option key={id} value={id}>{s.teams[id].name}</option>)}</select></label>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label><span>Trésorerie, en k€ (±)</span><input value={cash} onChange={e => { setCash(e.target.value); setErr('') }} inputMode="decimal" /></label>
          <label><span>CO2 de l'année, en t (±)</span><input value={co2} onChange={e => { setCo2(e.target.value); setErr('') }} inputMode="decimal" /></label>
        </div>
        <p className={big ? 'error' : 'muted'} style={{ margin: 0 }}>{Number.isFinite(cashN) && cashN ? `${cashN > 0 ? '+' : '−'}${fmt(Math.abs(cashN) * 1000, 0)} € sur la trésorerie` : '1 = 1 000 €'}{big ? ' : vérifiez, c’est en k€.' : ''}</p>
        <label><span>Motif</span><input value={note} onChange={e => setNote(e.target.value)} maxLength={80} /></label>
        {err && <div className="error">{err}</div>}
        <div className="row"><button className="btn">Enregistrer</button><button type="button" className="btn ghost" onClick={onClose}>Annuler</button></div>
      </form>
    </Modal>
  )
}

function Debrief() {
  const rows = [
    ['Achats', 'Avez-vous payé plus cher pour du bas carbone ? Le fournisseur sans donnée vous a-t-il pénalisés ?', "FDES et EPD, plateformes d'achat qui affichent l'ACV des produits, clauses carbone dans les contrats fournisseurs"],
    ['Production', "Quand avez-vous acheté une usine électrique ? La flambée du gaz vous a-t-elle fait changer d'avis ?", "Électrification des procédés, plans de décarbonation des sites, aides publiques à l'industrie"],
    ['Vente', "Avez-vous pu suivre vos clients quand ils sont devenus plus exigeants ? Avez-vous perdu un contrat faute d'un ratio carbone assez bas ?", 'Critères environnementaux dans les marchés publics, demandes des clients privés, bilan carbone des projets'],
    ['Réglementation', 'Quelle réglementation auriez-vous pu anticiper, et comment ?', 'CSRD, marché carbone européen, ajustement carbone aux frontières, RE2020'],
  ]
  return (
    <div className="card stack">
      <h2>Débriefing · 30 min</h2>
      <p style={{ margin: 0 }}>Ressenti (5 min), retour par axe (15 min), messages clés (5 min), et demain ? (5 min).</p>
      <div className="scroll">
        <table>
          <thead><tr><th>Axe</th><th>Questions</th><th>Ce qui existe dans la réalité</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r[0]}><td><b>{r[0]}</b></td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody>
        </table>
      </div>
      <h3>Messages clés</h3>
      <ol style={{ margin: 0, paddingLeft: 20 }}>
        <li>L'impact environnemental des produits et des activités compte, aux achats comme en production et à la vente.</li>
        <li>La donnée environnementale des fournisseurs est ce qui permet de calculer, et de prouver, son propre impact.</li>
        <li>Les clients la demandent, et de plus en plus ; les fournisseurs peuvent la fournir et on peut les challenger.</li>
        <li>Les réglementations arrivent et orientent les choix ; les anticiper coûte moins cher que les subir.</li>
        <li>On peut aller plus loin que la réglementation : c'est une responsabilité vis-à-vis de la société, et souvent un avantage commercial.</li>
      </ol>
    </div>
  )
}

function NoAccess() {
  return (
    <>
      <Header />
      <main className="wrap" style={{ paddingTop: 24 }}>
        <div className="card stack">
          <h2>Accès animateur introuvable</h2>
          <p>Cette session a été créée depuis un autre navigateur. Seul le navigateur qui l'a créée peut l'animer.</p>
          <a className="btn" href="#/">Retour à l'accueil</a>
        </div>
      </main>
    </>
  )
}
