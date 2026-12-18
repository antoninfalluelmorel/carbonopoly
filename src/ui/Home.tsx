import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { fetchGameByCode, fetchTeams, gameChannel, rpc } from '../lib/supabase'
import type { TeamRow } from '../lib/supabase'
import { forget, hasSoloGame, loadSessions, saveSession } from '../lib/store'
import type { Saved } from '../lib/store'
import { Header } from './common'
import { Brick, Clay, Cloud, Factory, Money } from './icons'

const go = (hash: string) => { location.hash = hash }

type Mode = 'equipe' | 'solo' | 'animer'
type Role = 'creer' | 'rejoindre'
const MODE_KEY = 'carbonopoly.accueil'
const img = (f: string) => `${import.meta.env.BASE_URL}${f}`

export default function Home({ code: initialCode }: { code?: string }) {
  const [sessions, setSessions] = useState<Saved[]>(loadSessions())
  const [mode, setMode] = useState<Mode | null>(() => initialCode ? 'equipe' : (localStorage.getItem(MODE_KEY) as Mode | null))
  const [role, setRole] = useState<Role>('creer')
  const panel = useRef<HTMLDivElement>(null)
  function pick(m: Mode) {
    const next = mode === m ? null : m
    setMode(next)
    if (next) localStorage.setItem(MODE_KEY, next); else localStorage.removeItem(MODE_KEY)
    if (next) setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60)
  }
  return (
    <>
      <Header />
      <section className="hero">
        <div className="hero-bg" style={{ backgroundImage: `url(${img('cover.jpg')})` }} aria-hidden />
        <img src={img('cover.jpg')} alt="Carbonopoly : quatre joueurs autour d'une table de jeu, entre une ville industrielle enfumée à gauche et une vallée verte avec éoliennes à droite" />
      </section>
      <main className="wrap home">
        <p className="tagline">Achetez, produisez, vendez… et comptez chaque tonne de CO2.</p>
        {sessions.length > 0 && <Resume sessions={sessions} onForget={s => { forget(s); setSessions(loadSessions()) }} />}
        <nav className="modes" aria-label="Choisir comment jouer">
          <ModeTile on={mode === 'equipe'} onClick={() => pick('equipe')} art="mode-equipe.jpg" color="brick" title="Jouer en équipe" sub="Avec un animateur" />
          <ModeTile on={mode === 'solo'} onClick={() => pick('solo')} art="mode-solo.jpg" color="moss" title="Jouer en solo" sub="Contre des robots" stamp={hasSoloGame() ? 'En cours' : undefined} />
          <ModeTile on={mode === 'animer'} onClick={() => pick('animer')} art="mode-animer.jpg" color="soot" title="Animer" sub="Créer une session" />
        </nav>
        <div ref={panel} className="mode-panel-wrap">
          {mode === 'equipe' && (
            <div className="mode-panel" style={{ ['--c' as string]: 'var(--brick)' }}>
              <div className="seg" role="tablist">
                <button type="button" role="tab" aria-selected={role === 'creer'} className={role === 'creer' ? 'on' : ''} onClick={() => setRole('creer')}>
                  <b>1</b><span>Créer ma briqueterie<small>Le 1er de l'équipe</small></span>
                </button>
                <button type="button" role="tab" aria-selected={role === 'rejoindre'} className={role === 'rejoindre' ? 'on' : ''} onClick={() => setRole('rejoindre')}>
                  <b>2</b><span>Rejoindre mon équipe<small>Les suivants, avec le PIN</small></span>
                </button>
              </div>
              {role === 'creer' ? <JoinCard initialCode={initialCode} /> : <TeammateCard initialCode={initialCode} />}
            </div>
          )}
          {mode === 'solo' && <div className="mode-panel" style={{ ['--c' as string]: 'var(--moss)' }}><SoloCard /></div>}
          {mode === 'animer' && <div className="mode-panel" style={{ ['--c' as string]: 'var(--soot)' }}><CreateCard /></div>}
        </div>
        <p className="loop-title">Le principe</p>
        <Loop />
      </main>
    </>
  )
}

function ModeTile({ on, onClick, art, color, title, sub, stamp }: { on: boolean; onClick: () => void; art: string; color: string; title: string; sub: string; stamp?: string }) {
  return (
    <button type="button" className={`mode ${on ? 'on' : ''}`} style={{ ['--c' as string]: `var(--${color})`, ['--cd' as string]: `var(--${color}-d, #2b2a2f)` }} onClick={onClick} aria-expanded={on}>
      <span className="mode-art" style={{ backgroundImage: `url(${img(art)})` }} />
      <span className="mode-txt"><b>{title}</b><small>{sub}</small></span>
      {stamp && <span className="stamp ok">{stamp}</span>}
    </button>
  )
}

/** La boucle du jeu en pictos : argile → usine → briques → bilan € et CO2. */
function Loop() {
  const steps: [React.ReactNode, string][] = [
    [<Clay size={34} />, 'Acheter l\'argile'],
    [<Factory size={34} />, 'Produire'],
    [<Brick size={34} />, 'Livrer les contrats'],
    [<span className="duo"><Money size={30} /><Cloud size={30} /></span>, 'Gagner sans polluer'],
  ]
  return (
    <ol className="loop" aria-label="Le principe du jeu">
      {steps.map(([ico, label], i) => (
        <li key={i}>{ico}<span>{label}</span></li>
      ))}
    </ol>
  )
}

function Resume({ sessions, onForget }: { sessions: Saved[]; onForget: (s: Saved) => void }) {
  return (
    <div className="card resume">
      <h3>Reprendre une partie</h3>
      <div className="stack">
        {sessions.slice(0, 5).map(s => (
          <div className="row between" key={`${s.kind}-${s.token}`}>
            <span><b>{s.name}</b> <small>· {s.kind === 'host' ? 'animateur' : 'équipe'} · session {s.code}</small></span>
            <span className="row">
              <button className="btn small" onClick={() => go(s.kind === 'host' ? `#/animer/${s.gameId}` : `#/equipe/${s.teamId}`)}>Reprendre</button>
              <button className="btn small ghost" onClick={() => onForget(s)}>Oublier</button>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function JoinCard({ initialCode }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode ?? '')
  const [name, setName] = useState('')
  const [player, setPlayer] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const [r] = await rpc<{ game_id: string; team_id: string; team_token: string; pin: string }[]>('join_game', { p_code: code, p_team_name: name, p_player: player })
      saveSession({ kind: 'team', gameId: r.game_id, teamId: r.team_id, code: code.trim().toUpperCase(), name: name.trim(), token: r.team_token, at: Date.now() })
      const ch = gameChannel(r.game_id, () => {})
      setTimeout(() => { ch.send('action'); setTimeout(ch.close, 500) }, 400)
      go(`#/equipe/${r.team_id}`)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="form" onSubmit={submit}>
      <p className="hint">Un seul membre par équipe crée la briqueterie. Les autres la rejoignent ensuite avec le code PIN.</p>
      <label><span>Code de la session</span><input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="Ex. K7M2QX" maxLength={6} required autoCapitalize="characters" /></label>
      <label><span>Nom de votre briqueterie familiale</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Ex. Briqueterie Morel & Fils" maxLength={40} required /></label>
      <label><span>Votre prénom</span><input value={player} onChange={e => setPlayer(e.target.value)} maxLength={30} placeholder="Facultatif" /></label>
      {err && <div className="error">{err}</div>}
      <button className="btn brick" disabled={busy}>Entrer dans la partie</button>
    </form>
  )
}

function TeammateCard({ initialCode }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode ?? '')
  const [teams, setTeams] = useState<TeamRow[] | null>(null)
  const [team, setTeam] = useState('')
  const [pin, setPin] = useState('')
  const [player, setPlayer] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setTeams(null); setTeam('')
    if (code.trim().length !== 6) return
    let live = true
    fetchGameByCode(code).then(async g => {
      if (!live) return
      if (!g) { setErr('Aucune session avec ce code'); return }
      setErr('')
      const t = await fetchTeams(g.id)
      if (live) setTeams(t)
    }).catch(e => setErr(e.message))
    return () => { live = false }
  }, [code])

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const [r] = await rpc<{ game_id: string; team_id: string; team_token: string }[]>('join_team', { p_code: code, p_team: team, p_pin: pin, p_player: player })
      const t = teams!.find(x => x.id === team)!
      saveSession({ kind: 'team', gameId: r.game_id, teamId: r.team_id, code: code.trim().toUpperCase(), name: t.name, token: r.team_token, at: Date.now() })
      go(`#/equipe/${r.team_id}`)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="form" onSubmit={submit}>
      <p className="hint">Le code PIN s'affiche sur l'écran du coéquipier qui a créé la briqueterie.</p>
      <label><span>Code de la session</span><input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="Ex. K7M2QX" maxLength={6} required /></label>
      <label><span>Votre briqueterie</span>
        <select value={team} onChange={e => setTeam(e.target.value)} required disabled={!teams?.length}>
          <option value="">{teams ? (teams.length ? 'Choisir…' : 'Aucune équipe pour l’instant') : 'Saisissez d’abord le code'}</option>
          {teams?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label><span>Code PIN</span><input value={pin} onChange={e => setPin(e.target.value)} inputMode="numeric" maxLength={4} required /></label>
        <label><span>Votre prénom</span><input value={player} onChange={e => setPlayer(e.target.value)} maxLength={30} /></label>
      </div>
      {err && <div className="error">{err}</div>}
      <button className="btn brick" disabled={busy || !team}>Rejoindre</button>
    </form>
  )
}

function CreateCard() {
  const [name, setName] = useState('')
  const [hostCode, setHostCode] = useState(() => localStorage.getItem('carbonopoly-host-code') ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const [r] = await rpc<{ game_id: string; code: string; host_token: string }[]>('create_game', { p_name: name, p_host_code: hostCode.trim().toUpperCase() })
      localStorage.setItem('carbonopoly-host-code', hostCode.trim().toUpperCase())
      saveSession({ kind: 'host', gameId: r.game_id, code: r.code, name: name.trim(), token: r.host_token, at: Date.now() })
      go(`#/animer/${r.game_id}`)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="form" onSubmit={submit}>
      <p className="hint">Créez la session, projetez le code aux équipes, puis pilotez chaque année depuis votre écran.</p>
      <label><span>Nom de la session</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Ex. Formation acheteurs – 15 janvier" maxLength={80} required /></label>
      <label><span>Code animateur</span><input value={hostCode} onChange={e => setHostCode(e.target.value)} autoComplete="off" spellCheck={false} style={{ textTransform: 'uppercase', letterSpacing: '.15em' }} required /></label>
      {err && <div className="error">{err}</div>}
      <button className="btn dark" disabled={busy}>Créer la session</button>
    </form>
  )
}

function SoloCard() {
  const resume = hasSoloGame()
  return (
    <div className="form">
      <div className="facts">
        <span><b>1 à 5</b> robots</span>
        <span><b>3</b> niveaux</span>
        <span><b>3 à 10</b> ans</span>
        <span><b>0</b> animateur</span>
      </div>
      <p className="hint">Idéal pour découvrir le jeu ou s'entraîner avant une session.</p>
      <a className="btn big" href="#/solo">{resume ? 'Reprendre ma partie solo' : 'Lancer une partie'}</a>
    </div>
  )
}
