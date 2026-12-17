import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { fetchGameByCode, fetchTeams, gameChannel, rpc } from '../lib/supabase'
import type { TeamRow } from '../lib/supabase'
import { forget, hasSoloGame, loadSessions, saveSession } from '../lib/store'
import type { Saved } from '../lib/store'
import { Header } from './common'

const go = (hash: string) => { location.hash = hash }

export default function Home({ code: initialCode }: { code?: string }) {
  const [sessions, setSessions] = useState<Saved[]>(loadSessions())
  return (
    <>
      <Header />
      <section className="hero">
        <img src={`${import.meta.env.BASE_URL}cover.jpg`} alt="Quatre joueurs autour d'une table de jeu, entre une ville industrielle enfumée à gauche et une vallée verte avec éoliennes à droite" />
      </section>
      <p className="tagline">Achetez, produisez, vendez… et comptez chaque tonne de CO2.</p>
      <main className="wrap">
        {sessions.length > 0 && <Resume sessions={sessions} onForget={s => { forget(s); setSessions(loadSessions()) }} />}
        <div className="home-grid">
          <JoinCard initialCode={initialCode} />
          <TeammateCard initialCode={initialCode} />
          <CreateCard />
          <SoloCard />
        </div>
      </main>
    </>
  )
}

function Resume({ sessions, onForget }: { sessions: Saved[]; onForget: (s: Saved) => void }) {
  return (
    <div className="card" style={{ marginBottom: 20 }}>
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
    <form className="card" onSubmit={submit}>
      <div className="badge-icon" style={{ background: 'var(--brick)' }}>1</div>
      <h2>Créer ma briqueterie</h2>
      <p className="muted">Un seul membre de l'équipe crée la briqueterie avec le code donné par l'animateur. Les autres la rejoignent ensuite avec le code PIN.</p>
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
    <form className="card" onSubmit={submit}>
      <div className="badge-icon" style={{ background: 'var(--moss)' }}>2</div>
      <h2>Rejoindre mon équipe</h2>
      <p className="muted">Votre briqueterie existe déjà ? Choisissez-la et entrez le code PIN affiché sur l'écran d'un coéquipier.</p>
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
      <button className="btn" disabled={busy || !team}>Rejoindre</button>
    </form>
  )
}

function CreateCard() {
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const [r] = await rpc<{ game_id: string; code: string; host_token: string }[]>('create_game', { p_name: name })
      saveSession({ kind: 'host', gameId: r.game_id, code: r.code, name: name.trim(), token: r.host_token, at: Date.now() })
      go(`#/animer/${r.game_id}`)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="card" onSubmit={submit} style={{ background: '#f3f1ee' }}>
      <div className="badge-icon" style={{ background: 'var(--soot)' }}>A</div>
      <h2>Animer une session</h2>
      <p className="muted">Créez la session, affichez le code aux équipes, puis pilotez les 9 phases de chaque année depuis votre écran.</p>
      <label><span>Nom de la session</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Ex. Formation acheteurs – 15 janvier" maxLength={80} required /></label>
      {err && <div className="error">{err}</div>}
      <button className="btn ghost" disabled={busy}>Créer la session</button>
    </form>
  )
}

function SoloCard() {
  const resume = hasSoloGame()
  return (
    <div className="card">
      <div className="badge-icon" style={{ background: 'var(--soot)' }}>🤖</div>
      <h2>Jouer en solo</h2>
      <p className="muted">Pas de session ni d'animateur : votre briqueterie contre 1 à 5 robots (facile, moyen ou expert), sur 3 à 10 ans. Idéal pour découvrir le jeu ou s'entraîner.</p>
      <a className="btn" href="#/solo">{resume ? 'Reprendre ma partie solo' : 'Jouer contre des robots'}</a>
    </div>
  )
}
