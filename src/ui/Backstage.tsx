import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchTeams, gameChannel, rpc } from '../lib/supabase'
import type { TeamRow } from '../lib/supabase'
import { hostSession } from '../lib/store'
import { PARAMS } from '../game/data'
import { clayCount, phaseOf } from '../game/engine'
import type { GameState } from '../game/engine'
import { ContractCard, Factories, Header, PiocheCard, fmt, keur, tonnes } from './common'
import { Adjust, AuctionTable } from './Host'
import { botLevelName } from '../game/bots'

// Onglet confidentiel de l'animateur : à garder sur son écran, jamais projeté.
// Il lit l'état sans rien traiter : c'est l'onglet principal qui applique les règles.
export default function Backstage({ gameId }: { gameId: string }) {
  const sess = useMemo(() => hostSession(gameId), [gameId])
  const token = sess?.token ?? ''
  const [state, setState] = useState<GameState | null>(null)
  const [teams, setTeams] = useState<TeamRow[]>([])
  const [pins, setPins] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [showAdjust, setShowAdjust] = useState(false)
  const [sent, setSent] = useState('')
  const chan = useRef<ReturnType<typeof gameChannel> | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await rpc<{ state: GameState; pins: Record<string, string> }>('host_load', { p_game: gameId, p_token: token })
      setPins(r.pins ?? {})
      setState(r.state?.started ? r.state : null)
      if (!r.state?.started) setTeams(await fetchTeams(gameId))
      setErr('')
    } catch (e) { setErr((e as Error).message) }
  }, [gameId, token])

  useEffect(() => {
    if (!sess) return
    chan.current = gameChannel(gameId, ev => { if (ev === 'state') load() })
    load()
    const t = setInterval(load, 3000)
    return () => { clearInterval(t); chan.current?.close() }
  }, [gameId, sess, load])

  const saveAdjust = async (team: string, cash: number, co2: number, note: string) => {
    try {
      await rpc('host_submit_action', { p_game: gameId, p_token: token, p_team: team, p_payload: { type: 'adjust', team, cash, co2, note } })
      chan.current?.send('action')
      setShowAdjust(false)
      setSent("Correction envoyée : elle sera appliquée par l'onglet principal dans quelques secondes.")
    } catch (e) { setErr((e as Error).message) }
  }

  if (!sess) return <><Header /><main className="wrap" style={{ paddingTop: 24 }}><div className="card"><h2>Accès animateur introuvable</h2><p>Ouvrez cet onglet depuis le navigateur qui a créé la session.</p></div></main></>

  const ph = state ? phaseOf(state) : null
  return (
    <>
      <Header><span className="pill bad">Confidentiel · ne pas projeter</span></Header>
      <main className="wrap stack" style={{ paddingBlock: 24 }}>
        <div className="row between">
          <h1 style={{ margin: 0 }}>Coulisses de la partie</h1>
          {state && <span className="pill">Année {PARAMS.firstYear + state.round - 1} · {ph!.n}. {ph!.name}</span>}
        </div>
        <p className="muted" style={{ margin: 0 }}>Cet onglet suit la partie en lecture seule. Gardez l'onglet principal ouvert : c'est lui qui applique les règles.</p>
        {err && <div className="error">{err}</div>}
        {sent && <div className="note">{sent}</div>}

        {!state ? (
          <div className="card stack">
            <h3>Codes PIN des équipes</h3>
            {teams.length === 0 && <p className="muted">Aucune équipe inscrite pour l'instant.</p>}
            {teams.map(t => <div key={t.id} className="row between"><b>{t.name}</b><span className="code-big" style={{ fontSize: '1.4rem' }}>{pins[t.id] ?? '····'}</span></div>)}
          </div>
        ) : (
          <>
            <div className="row">
              <button className="btn ghost" onClick={() => { setSent(''); setShowAdjust(true) }}>Corriger un compte</button>
            </div>
            {state.auction?.length ? <AuctionTable s={state} /> : null}
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
              {state.teamIds.map(id => {
                const t = state.teams[id]
                return (
                  <div key={id} className="card stack" style={{ borderTop: `6px solid ${t.color}` }}>
                    <div className="row between"><h3 style={{ margin: 0 }}>{t.name}</h3><span className="pill">{t.bot ? `🤖 Robot ${botLevelName(t.bot).toLowerCase()}` : `PIN ${pins[id] ?? '····'}`}</span></div>
                    <Factories gaz={t.factories.filter(f => f.type === 'gaz').length} elec={t.factories.filter(f => f.type === 'elec').length} />
                    <dl className="kv">
                      <dt>Trésorerie</dt><dd><b>{keur(t.cash)}</b></dd>
                      <dt>CO2 de l'année</dt><dd>{tonnes(t.co2Round + t.co2Extra)}</dd>
                      <dt>CO2 cumulé</dt><dd>{tonnes(t.co2Total)}</dd>
                      <dt>Argiles</dt><dd>{clayCount(t)}{t.clay.length ? ` (${t.clay.map(l => `${l.qty} ${l.name}`).join(', ')})` : ''}</dd>
                      <dt>Briques</dt><dd>{t.bricks}</dd>
                      {t.ratio != null && <><dt>Ratio de l'année</dt><dd>{fmt(t.ratio, 2)} t/brique</dd></>}
                      <dt>Contrats</dt><dd>{t.contracts.length} · {t.plan.draws} pioché{t.plan.draws > 1 ? 's' : ''}{t.contracts.some(c => c.status === 'pending') ? ' · décision en attente' : ''}</dd>
                    </dl>
                    {t.contracts.length > 0 && <div className="drawn">{t.contracts.map(c => <ContractCard key={c.uid} c={c} delivery={t.deliveries.find(d => d.contract === c.uid)} />)}</div>}
                    {t.bids.length > 0 && (
                      <div><b>Offres</b>{t.bids.map(b => <div key={b.supplier}><small>{state.suppliers.find(x => x.id === b.supplier)?.name ?? b.supplier} : {b.qty} × {keur(b.price)}</small></div>)}</div>
                    )}
                    {t.deliveries.length > 0 && (
                      <div><b>Livraisons</b>{t.deliveries.map(d => <div key={d.contract}><small>{d.name} : {d.status} · +{keur(d.income + d.bonus)}{d.penalty ? ` · −${keur(d.penalty)}` : ''}</small></div>)}</div>
                    )}
                    {t.hand.length > 0 && (
                      <details><summary><b>Main ({t.hand.length})</b></summary><div className="drawn">{t.hand.map(c => <PiocheCard key={c.uid} c={c} />)}</div></details>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="card stack">
              <h3>Journal</h3>
              <div className="msgs">
                {[...state.log].reverse().slice(0, 60).map((l, i) => <div key={i} className="m"><small className="muted">A{PARAMS.firstYear + l.round - 1}</small> {l.text}</div>)}
              </div>
            </div>
          </>
        )}
      </main>
      {showAdjust && state && <Adjust s={state} onClose={() => setShowAdjust(false)} onSave={saveAdjust} />}
    </>
  )
}
