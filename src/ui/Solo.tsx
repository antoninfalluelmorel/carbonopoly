// Mode solo : une briqueterie contre des robots, sans animateur ni serveur.
// Toute la partie tourne dans ce navigateur et se sauvegarde dans son stockage local.
import { useEffect, useState } from 'react'
import { PARAMS, PHASES } from '../game/data'
import { applyAction, isReady, newGame, nextPhase, publicView, roundsOf, teamView, yearOf } from '../game/engine'
import type { Action, BotLevel, GameState } from '../game/engine'
import { BOT_LEVELS, BOT_NAMES, botLevelName, playBots } from '../game/bots'
import { Header, Stepper } from './common'
import { TeamGame } from './Team'
import { SOLO_KEY as KEY } from '../lib/store'

const ME = 'moi'
const COLORS = ['#c8553d', '#2f8f6b', '#3a6ea5', '#c99a1a', '#8a5a9e', '#5b6b73']
const MAX_BOTS = 5

interface SoloSetup { name: string; rounds: number; bots: BotLevel[] }

function loadGame(): GameState | null {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return s?.teams?.[ME] ? s : null } catch { return null }
}
function saveGame(s: GameState | null) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* stockage indisponible */ }
}

/** Ce qui arrive si l'on passe la phase sans avoir décidé. */
function defaultText(id: string) {
  switch (id) {
    case 'contrats': return 'les contrats en attente seront acceptés'
    case 'finance': return 'vos finances restent telles quelles'
    case 'usines': return 'vos usines restent les mêmes'
    case 'encheres': return "vous n'achèterez pas d'argile aux enchères"
    case 'production': return 'toutes vos argiles utiles seront transformées'
    case 'livraison': return "vos contrats seront livrés d'office et vos briques restantes gardées"
    default: return ''
  }
}

export default function Solo() {
  const [state, setStateRaw] = useState<GameState | null>(loadGame)
  const [err, setErr] = useState('')
  const setState = (s: GameState | null) => { saveGame(s); setStateRaw(s) }

  // Les robots réfléchissent un court instant au début de chaque phase.
  const phaseKey = state ? `${state.round}:${state.phase}:${state.finished}` : ''
  useEffect(() => {
    if (!phaseKey) return
    const t = setTimeout(() => setStateRaw(cur => {
      if (!cur || cur.finished) return cur
      const s = playBots(cur)
      if (s !== cur) saveGame(s)
      return s
    }), 900)
    return () => clearTimeout(t)
  }, [phaseKey])

  if (!state) return <Setup onStart={setup => setState(start(setup))} />

  const send = (a: Action) => {
    const r = applyAction(state, ME, a)
    if (r.ok) { setErr(''); setState(r.state) } else setErr(r.msg)
  }
  const ph = PHASES[state.phase]
  const me = state.teams[ME]
  const waiting = ph.decision && !isReady(state, me)
  const next = () => { setErr(''); setState(nextPhase(playBots(state))); window.scrollTo(0, 0) }
  const label = ph.id === 'bilan' ? (state.round >= roundsOf(state) ? 'Voir les résultats' : `Passer à l'année ${yearOf(state.round + 1)}`) : `Phase ${ph.n + 1} : ${PHASES[state.phase + 1].name}`
  const quit = () => { if (state.finished || confirm('Abandonner cette partie solo ?')) setState(null) }

  const controls = state.finished ? (
    <div className="row"><button className="btn brick big" onClick={() => setState(null)}>Rejouer</button><a className="btn ghost" href="#/">Accueil</a></div>
  ) : (
    <div className="row between" style={{ borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
      <small className="muted">{waiting ? `Pas encore décidé : ${defaultText(ph.id)}.` : 'Prêt ? Les robots ont joué.'}</small>
      <button className={`btn big ${waiting ? 'ghost' : 'brick'}`} onClick={next}>{waiting ? 'Passer quand même' : label} →</button>
    </div>
  )

  return (
    <TeamGame
      pv={publicView(state)} view={{ ...teamView(state, ME), pin: '' }} send={send} sending={false} err={err} teamId={`solo-${state.teamIds.join('')}`}
      header={<><span className="pill">Partie solo</span><button className="btn small ghost" onClick={quit}>{state.finished ? 'Nouvelle partie' : 'Abandonner'}</button></>}
      controls={controls}
    />
  )
}

function start({ name, rounds, bots }: SoloSetup): GameState {
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5)
  return newGame([
    { id: ME, name: name.trim() || 'Ma briqueterie', color: COLORS[0], seat: 0, players: [] },
    ...bots.map((bot, i) => ({ id: `bot-${i}`, name: `🤖 ${names[i % names.length]}`, color: COLORS[i + 1], seat: i + 1, players: [], bot })),
  ], Math.random, { rounds })
}

function Setup({ onStart }: { onStart: (s: SoloSetup) => void }) {
  const [name, setName] = useState('')
  const [rounds, setRounds] = useState(PARAMS.rounds)
  const [bots, setBots] = useState<BotLevel[]>(['facile', 'moyen', 'expert'])
  return (
    <>
      <Header><span className="pill">Partie solo</span></Header>
      <main className="wrap" style={{ paddingBlock: 24 }}>
        <form className="card stack" style={{ maxWidth: 720, margin: '0 auto' }} onSubmit={e => { e.preventDefault(); onStart({ name, rounds, bots }) }}>
          <h1 style={{ margin: 0 }}>Jouer en solo</h1>
          <p className="muted" style={{ margin: 0 }}>Votre briqueterie contre des robots, sans animateur. La partie se joue dans ce navigateur : vous passez d'une phase à l'autre quand vous êtes prêt.</p>
          <label><span>Nom de votre briqueterie</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Ex. Briqueterie Morel & Fils" maxLength={40} /></label>
          <div className="row between">
            <b>Durée de la partie</b>
            <span className="row"><Stepper value={rounds} onChange={setRounds} min={PARAMS.minRounds} max={PARAMS.maxRounds} label="Nombre d'années" /> <span>années ({PARAMS.firstYear} à {PARAMS.firstYear + rounds - 1})</span></span>
          </div>
          <div className="row between">
            <b>Robots adverses</b>
            <Stepper value={bots.length} min={1} max={MAX_BOTS} label="Nombre de robots"
              onChange={n => setBots(n > bots.length ? [...bots, ...Array(n - bots.length).fill(bots[bots.length - 1] ?? 'moyen')] : bots.slice(0, n))} />
          </div>
          <div className="stack" style={{ gap: 8 }}>
            {bots.map((b, i) => (
              <div key={i} className="row between tcard" style={{ ['--c' as string]: COLORS[i + 1] }}>
                <b>🤖 Robot {i + 1}</b>
                <div className="row" role="radiogroup" aria-label={`Niveau du robot ${i + 1}`}>
                  {BOT_LEVELS.map(l => (
                    <button key={l.id} type="button" role="radio" aria-checked={b === l.id} title={l.desc}
                      className={`btn small ${b === l.id ? '' : 'ghost'}`} onClick={() => setBots(bots.map((x, j) => (j === i ? l.id : x)))}>{l.name}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <small className="muted">{BOT_LEVELS.map(l => `${botLevelName(l.id)} : ${l.desc}`).join(' ')}</small>
          <div className="row"><button className="btn brick big">Lancer la partie</button><a className="btn ghost" href="#/">Retour</a></div>
        </form>
      </main>
    </>
  )
}
