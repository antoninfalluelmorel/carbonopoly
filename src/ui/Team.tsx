import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchGame, gameChannel, rpc } from '../lib/supabase'
import type { GameRow } from '../lib/supabase'
import { teamSession } from '../lib/store'
import { FACTORIES, PARAMS, SUPPLIERS, BONUS_SUPPLIER } from '../game/data'
import { cardDef, produce } from '../game/engine'
import type { Action, GameState, PublicView, TeamView } from '../game/engine'
import {
  Co2Track, ContractCard, EndCharts, EventCard, Factories, Header, PhaseTrack, PiocheCard, Ranking, RegCard, Stepper, Timer, fmt, keur, tonnes,
} from './common'
import { PHASES, regLabel } from './labels'
import Dashboard from './Dashboard'

type View = TeamView & { pin: string }

export default function Team({ teamId }: { teamId: string }) {
  const sess = useMemo(() => teamSession(teamId), [teamId])
  const [game, setGame] = useState<GameRow | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const [tab, setTab] = useState<'jeu' | 'stats'>('jeu')
  const version = useRef(-1)
  const chan = useRef<ReturnType<typeof gameChannel> | null>(null)

  const refresh = useCallback(async (force = false) => {
    if (!sess) return
    try {
      const g = await fetchGame(sess.gameId)
      setGame(g)
      if (force || g.version !== version.current) {
        version.current = g.version
        const v = await rpc<View>('get_team_view', { p_team: teamId, p_token: sess.token })
        setView(v?.team ? v : null)
        setSending(false)
      }
      setErr('')
    } catch (e) { setErr((e as Error).message) }
  }, [sess, teamId])

  useEffect(() => {
    if (!sess) return
    chan.current = gameChannel(sess.gameId, ev => { if (ev === 'state') refresh() })
    refresh(true)
    const t = setInterval(refresh, 3000)
    return () => { clearInterval(t); chan.current?.close() }
  }, [sess, refresh])

  const send = async (a: Action) => {
    if (!sess) return
    setSending(true); setErr('')
    try {
      await rpc('submit_action', { p_team: teamId, p_token: sess.token, p_payload: a })
      chan.current?.send('action')
      setTimeout(() => setSending(false), 8000)
    } catch (e) { setErr((e as Error).message); setSending(false) }
  }

  if (!sess) return <><Header /><main className="wrap" style={{ paddingTop: 24 }}><div className="card stack"><h2>Équipe introuvable sur cet appareil</h2><p>Rejoignez votre briqueterie depuis l'accueil, avec le code de la session et le code PIN de l'équipe.</p><a className="btn" href="#/">Retour à l'accueil</a></div></main></>
  if (!game) return <><Header /><main className="wrap" style={{ paddingTop: 24 }}>{err ? <div className="error">{err}</div> : <p>Chargement…</p>}</main></>

  const pv = (game.status !== 'lobby' ? game.public_state : null) as PublicView | null

  if (!pv || !view) {
    return (
      <>
        <Header><span className="pill">Session {game.code}</span></Header>
        <main className="wrap" style={{ paddingBlock: 24 }}>
          <div className="card stack" style={{ maxWidth: 640, margin: '0 auto', textAlign: 'center' }}>
            <h1>{sess.name}</h1>
            <p>Votre briqueterie est inscrite. La partie commencera quand l'animateur la lancera.</p>
            <p>Vos coéquipiers peuvent vous rejoindre depuis l'accueil, avec le code de session <b>{game.code}</b> et ce code PIN :</p>
            <div className="code-big">{view?.pin ?? <PinLoader teamId={teamId} token={sess.token} />}</div>
            {err && <div className="error">{err}</div>}
          </div>
        </main>
      </>
    )
  }

  const t = view.team
  const ph = PHASES[pv.phase]
  const me = pv.teams.find(x => x.id === teamId)
  const ready = me?.ready

  return (
    <>
      <Header>
        <span className="pill" style={{ borderColor: t.color }}><span className="dot" style={{ background: t.color }} />{t.name}</span>
        <span className="pill">PIN {view.pin}</span>
      </Header>
      <main className="wrap">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'jeu'} onClick={() => setTab('jeu')}>{pv.finished ? 'Résultats' : 'La partie'}</button>
          <button role="tab" aria-selected={tab === 'stats'} onClick={() => setTab('stats')}>Tableau de bord</button>
        </div>
        {tab === 'stats' ? (
          <section style={{ paddingBlock: 16 }}><Dashboard view={view} pv={pv} /></section>
        ) : pv.finished ? (
          <section className="stack" style={{ paddingBlock: 24 }}>
            <h1>Ce que vous transmettez à la quatrième génération</h1>
            <div className="stats">
              <div className="stat"><span>Trésorerie</span><b>{keur(view.score.cash)}</b></div>
              <div className="stat"><span>Usines (moitié du prix)</span><b>{keur(view.score.factories)}</b></div>
              <div className="stat"><span>Carbone ({fmt(t.co2Total)} t)</span><b>−{keur(view.score.carbon)}</b></div>
              <div className="stat"><span>Score</span><b>{keur(view.score.total)}</b></div>
            </div>
            <Ranking pv={pv} />
            <EndCharts pv={pv} />
          </section>
        ) : (
          <div className="layout">
            <section className="stack">
              <div className="stats" style={{ marginTop: 4 }}>
                <div className="stat"><span>Trésorerie (secrète)</span><b>{keur(t.cash)}</b></div>
                <div className="stat"><span>CO2 de l'année</span><b>{tonnes(t.co2Round + t.co2Extra)}</b></div>
                <div className="stat"><span>CO2 cumulé</span><b>{tonnes(t.co2Total)}</b></div>
                <div className="stat"><span>Argiles · briques</span><b>{view.clay} · {t.bricks}</b></div>
              </div>
              <div className="row between">
                <h2 style={{ margin: 0 }}>Année {pv.year} <small className="muted" style={{ fontSize: '.6em' }}>· tour {pv.round}/{PARAMS.rounds}</small></h2>
                {pv.order[0] === teamId && <span className="pill ok">Vous êtes la première équipe</span>}
              </div>
              <PhaseTrack phase={pv.phase} />
              <div className="card phase-card stack">
                <div className="phase-head">
                  <h2 style={{ margin: 0 }}>{ph.n}. {ph.name}</h2>
                  <span className="row">{ph.decision && ph.id !== 'pioche' && <span className={`pill ${ready ? 'ok' : 'wait'}`}>{ready ? 'Décision envoyée' : 'À vous de décider'}</span>}<Timer since={pv.phaseStartedAt} minutes={ph.minutes} /></span>
                </div>
                <p style={{ margin: 0 }}>{ph.team}</p>
                {err && <div className="error">{err}</div>}
                <PhasePanel pv={pv} view={view} send={send} sending={sending} teamId={teamId} />
              </div>
              {t.contracts.length > 0 && pv.phaseId !== 'contrats' && (
                <div className="stack">
                  <h3 style={{ margin: 0 }}>Vos contrats de l'année</h3>
                  <div className="drawn">{t.contracts.map(c => <ContractCard key={c.uid} c={c} />)}</div>
                </div>
              )}
              <Company view={view} />
            </section>
            <aside className="stack">
              <div className="card stack">
                <h3>Messages</h3>
                <div className="msgs">
                  {[...t.messages].reverse().slice(0, 10).map((m, i) => <div key={i} className={`m ${m.tone}`}>{m.text}</div>)}
                  {!t.messages.length && <small>Rien pour l'instant.</small>}
                </div>
              </div>
              <div className="card stack">
                <h3>Piste carbone</h3>
                <Co2Track pv={pv} />
                <p style={{ margin: 0 }}>Prix du CO2 : <b>{pv.co2Price} €/t</b></p>
              </div>
              <div className="card stack">
                <h3>En vigueur</h3>
                {pv.regulations.length ? pv.regulations.map(r => <div key={r}><b>{regLabel(r).name}</b><br /><small>{regLabel(r).effect}</small></div>) : <small>Aucune réglementation pour l'instant.</small>}
                {t.peek && <p className="note" style={{ margin: 0 }}>Veille réglementaire : la prochaine sera <b>{regLabel(t.peek).name}</b>.</p>}
                {pv.phase >= 1 && <EventCard id={pv.event} />}
              </div>
              <div className="card stack">
                <h3>Les autres briqueteries</h3>
                {pv.teams.filter(x => x.id !== teamId).map(x => (
                  <div key={x.id} className="stack" style={{ gap: 4 }}>
                    <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: x.color }} /><b>{x.name}</b></span>
                    <Factories gaz={x.gaz} elec={x.elec} />
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}
      </main>
    </>
  )
}

function PinLoader({ teamId, token }: { teamId: string; token: string }) {
  const [pin, setPin] = useState('····')
  useEffect(() => { rpc<View>('get_team_view', { p_team: teamId, p_token: token }).then(v => setPin(v.pin)).catch(() => {}) }, [teamId, token])
  return <>{pin}</>
}

function Company({ view }: { view: View }) {
  const t = view.team
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Votre briqueterie</h3>
      <Factories gaz={t.factories.filter(f => f.type === 'gaz').length} elec={t.factories.filter(f => f.type === 'elec').length} />
      <dl className="kv">
        <dt>Capacité de production</dt><dd>{view.capacity} argiles utiles</dd>
        <dt>Stock d'argile</dt><dd>{t.clay.length ? t.clay.map(l => `${l.qty} ${l.name} (${fmt(l.t)} t)`).join(' · ') : 'vide'}</dd>
        <dt>Briques en stock</dt><dd>{t.bricks}</dd>
        {t.flags.rd && <><dt>Équipe R&D</dt><dd>3 argiles → 4 briques</dd></>}
        {t.flags.elecDiscount > 0 && <><dt>Aide à la décarbonation</dt><dd>−{keur(t.flags.elecDiscount)} sur l'usine électrique</dd></>}
      </dl>
      {t.history.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>Année</th><th className="num">Trésorerie</th><th className="num">Briques</th><th className="num">Ratio</th><th className="num">CO2</th></tr></thead>
            <tbody>{t.history.map(h => (
              <tr key={h.round}><td>{PARAMS.firstYear + h.round - 1}</td><td className="num">{keur(h.cash)}</td><td className="num">{h.bricks}</td><td className="num">{h.ratio != null ? fmt(h.ratio, 2) : '—'}</td><td className="num">{tonnes(h.co2Round)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function PhasePanel({ pv, view, send, sending, teamId }: { pv: PublicView; view: View; send: (a: Action) => void; sending: boolean; teamId: string }) {
  const t = view.team
  switch (pv.phaseId) {
    case 'reglementation':
      return pv.regDrawn ? <div className="drawn"><RegCard id={pv.regDrawn} fresh /></div> : <p className="note">Pas de réglementation la première année. À partir de l'an prochain, une nouvelle tombera chaque année.</p>
    case 'evenement':
      return <div className="drawn"><EventCard id={pv.event} /></div>
    case 'contrats': return <ContractPanel view={view} send={send} sending={sending} />
    case 'usines': return <FactoryPanel view={view} send={send} sending={sending} />
    case 'pioche': return <PiochePanel pv={pv} view={view} send={send} sending={sending} teamId={teamId} />
    case 'encheres': return <BidPanel pv={pv} view={view} send={send} sending={sending} />
    case 'production': return <ProductionPanel pv={pv} view={view} send={send} sending={sending} />
    case 'livraison': return <DeliveryPanel view={view} send={send} sending={sending} />
    case 'bilan':
      return (
        <div className="stack">
          <p className="say" style={{ margin: 0 }}>{pv.question}</p>
          {t.deliveries.map(d => <div key={d.contract} className="row between"><span>{d.name}</span><span className={`pill ${d.status === 'livré' ? 'ok' : 'bad'}`}>{d.status} · +{keur(d.income + d.bonus)}{d.penalty ? ` · −${keur(d.penalty)}` : ''}</span></div>)}
          <p className="muted" style={{ margin: 0 }}>Ratio carbone de l'année : <b>{t.ratio != null ? `${fmt(t.ratio, 2)} t/brique` : '—'}</b>. Le CO2 de l'année rejoint la piste carbone.</p>
        </div>
      )
  }
}

function ContractPanel({ view, send, sending }: { view: View; send: (a: Action) => void; sending: boolean }) {
  const t = view.team
  const main = t.contracts.filter(c => !c.extra)
  if (t.plan.contractDone) {
    return main.length
      ? <div className="stack"><p className="note" style={{ margin: 0 }}>Contrat accepté (définitif).</p><div className="drawn">{t.contracts.map(c => <ContractCard key={c.uid} c={c} />)}</div></div>
      : <p className="note">Contrat refusé (définitif) : pas de client cette année, vos briques partiront au marché à {keur(view.prices.market)}.</p>
  }
  if (!main.length) return <p>Tirage en cours…</p>
  return (
    <div className="stack">
      <div className="drawn">{t.contracts.map(c => <ContractCard key={c.uid} c={c} />)}</div>
      <p className="note" style={{ margin: 0 }}>
        Vous pouvez accepter ce contrat, le refuser (pas de client cette année, vos briques iront au marché) ou en piocher un autre pour {keur(PARAMS.redrawContractCost)}, une seule fois par an. Le nouveau contrat devra alors être accepté ou refusé. Chaque choix est définitif.
      </p>
      <div className="row">
        <button className="btn brick" disabled={sending} onClick={() => send({ type: 'contract', choice: 'accept' })}>{sending ? 'Envoi…' : 'Accepter ce contrat'}</button>
        <button className="btn ghost" disabled={sending || t.plan.redrawn || t.cash < PARAMS.redrawContractCost} onClick={() => send({ type: 'contract', choice: 'redraw' })}>
          {t.plan.redrawn ? 'Déjà repioché cette année' : `Piocher un autre contrat (${keur(PARAMS.redrawContractCost)})`}
        </button>
        <button className="btn ghost" disabled={sending} onClick={() => send({ type: 'contract', choice: 'refuse' })}>Refuser</button>
      </div>
    </div>
  )
}

function FactoryPanel({ view, send, sending }: { view: View; send: (a: Action) => void; sending: boolean }) {
  const t = view.team
  const [gaz, setGaz] = useState(0)
  const [elec, setElec] = useState(0)
  const [sell, setSell] = useState<string[]>([])
  if (t.plan.factoriesDone) return <p className="note">Usines validées (définitif). Le fonctionnement sera payé à la fin de la phase.</p>
  const elecFull = view.prices.elecFull
  const cost = gaz * view.prices.gaz + (elec ? view.prices.elec + (elec - 1) * elecFull : 0)
  const back = sell.reduce((a, id) => a + FACTORIES[t.factories.find(f => f.id === id)!.type].price / 2, 0)
  const kept = t.factories.filter(f => !sell.includes(f.id))
  const run = kept.reduce((a, f) => a + (f.type === 'gaz' ? view.prices.runGaz : view.prices.runElec), 0) + gaz * view.prices.runGaz + elec * view.prices.runElec
  const co2 = kept.reduce((a, f) => a + FACTORIES[f.type].co2, 0) + gaz * FACTORIES.gaz.co2 + elec * FACTORIES.elec.co2
  const after = t.cash + back - cost
  return (
    <div className="stack">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' }}>
        <div className="gcard">
          <span className="kind">Acheter</span>
          <h4>Usine à gaz · {keur(view.prices.gaz)}</h4>
          <p className="real">Fonctionnement {keur(view.prices.runGaz)}/an · {FACTORIES.gaz.co2} t/an</p>
          <Stepper value={gaz} onChange={setGaz} max={4} label="usines à gaz" />
        </div>
        <div className="gcard outil">
          <span className="kind">Acheter</span>
          <h4>Usine électrique · {keur(view.prices.elec)}</h4>
          <p className="real">Fonctionnement {keur(view.prices.runElec)}/an · {FACTORIES.elec.co2} t/an</p>
          <Stepper value={elec} onChange={setElec} max={4} label="usines électriques" />
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <b>Revendre (moitié du prix)</b>
        <div className="row">
          {t.factories.map((f, i) => (
            <label key={f.id} className="row" style={{ gap: 6, fontWeight: 600 }}>
              <input type="checkbox" style={{ width: 22, minHeight: 22 }} checked={sell.includes(f.id)} onChange={e => setSell(e.target.checked ? [...sell, f.id] : sell.filter(x => x !== f.id))} />
              {FACTORIES[f.type].name} n°{i + 1}
            </label>
          ))}
        </div>
      </div>
      <p className="note" style={{ margin: 0 }}>
        Achat {keur(cost)} · revente +{keur(back)} → trésorerie {keur(after)}. Ensuite, fonctionnement de {kept.length + gaz + elec} usine(s) : <b>−{keur(run)}</b> et <b>+{co2} t</b> de CO2.
        {after - run < 0 && <><br /><b style={{ color: 'var(--red)' }}>Attention : pas assez pour payer le fonctionnement, des usines seront revendues d'office.</b></>}
      </p>
      <button className="btn brick" disabled={sending || after < 0} onClick={() => send({ type: 'factories', buyGaz: gaz, buyElec: elec, sell })}>{sending ? 'Envoi…' : 'Valider mes usines (définitif)'}</button>
    </div>
  )
}

function PiochePanel({ pv, view, send, sending, teamId }: { pv: PublicView; view: View; send: (a: Action) => void; sending: boolean; teamId: string }) {
  const t = view.team
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [qty, setQty] = useState(2)
  const others = pv.teams.filter(x => x.id !== teamId)
  return (
    <div className="stack">
      <div className="row">
        <button className="btn ghost" disabled={sending || t.flags.extraDraw || t.cash < PARAMS.extraCardCost} onClick={() => send({ type: 'extra_card' })}>
          {t.flags.extraDraw ? 'Carte payante déjà piochée' : `Piocher une carte de plus (${keur(PARAMS.extraCardCost)})`}
        </button>
      </div>
      {t.hand.length === 0 && <p className="muted">Aucune carte en main.</p>}
      <div className="drawn">
        {t.hand.map(c => {
          const d = cardDef(c.id)
          return (
            <PiocheCard key={c.uid} c={c}>
              {d.needsTarget && (
                <select value={targets[c.uid] ?? ''} onChange={e => setTargets({ ...targets, [c.uid]: e.target.value })} aria-label="Équipe visée">
                  <option value="">Équipe visée…</option>
                  {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              )}
              {d.needsQty && <span className="row">Argiles : <Stepper value={qty} onChange={setQty} max={d.needsQty} label="argiles BlueOn" /></span>}
              <button className={`btn small ${d.kind === 'coup' ? 'brick' : ''}`} disabled={sending || (d.needsTarget && !targets[c.uid])}
                onClick={() => send({ type: 'play_card', card: c.uid, target: targets[c.uid], qty })}>
                {d.kind === 'coup' ? 'Jouer ce coup bas' : 'Jouer la carte'}
              </button>
            </PiocheCard>
          )
        })}
      </div>
      <small className="muted">Les cartes non jouées restent en main pour les années suivantes.</small>
    </div>
  )
}

function BidPanel({ pv, view, send, sending }: { pv: PublicView; view: View; send: (a: Action) => void; sending: boolean }) {
  const t = view.team
  const [bids, setBids] = useState<Record<string, { price: string; qty: number }>>({})
  const min = (id: string) => view.minPrices.find(m => m.id === id)?.min ?? 0
  const num = (s: string) => Number(s.replace(',', '.'))
  if (t.plan.bidsDone) {
    return (
      <div className="stack">
        <p className="note" style={{ margin: 0 }}>Offres envoyées (définitif). Les argiles seront attribuées à la fin de la phase : prix le plus haut d'abord, puis, à prix égal, l'équipe qui a validé la première.</p>
        {t.bids.length
          ? t.bids.map(b => <div key={b.supplier} className="row between"><span>{pv.suppliers.find(x => x.id === b.supplier)?.name ?? b.supplier}</span><b>{b.qty} argile(s) à {keur(b.price)}</b></div>)
          : <p className="muted" style={{ margin: 0 }}>Aucune offre : vous n'achetez pas d'argile cette année.</p>}
      </div>
    )
  }
  const total = pv.suppliers.reduce((a, s) => a + (bids[s.id]?.qty ? bids[s.id].qty * ((num(bids[s.id].price) || 0) + s.surcharge) : 0), 0)
  const set = (id: string, patch: Partial<{ price: string; qty: number }>) => setBids({ ...bids, [id]: { ...(bids[id] ?? { price: '', qty: 0 }), ...patch } })
  return (
    <div className="stack">
      <div className="bid-grid">
        {pv.suppliers.map(s => {
          const def = [...SUPPLIERS, BONUS_SUPPLIER].find(x => x.id === s.id)
          return (
            <div className="bid" key={s.id}>
              <div>
                <b>{s.name}</b> <small>· {s.origin}</small><br />
                <small>{s.qty} argiles · <b>{fmt(s.t)} t</b> par argile{def && !def.data ? ' (donnée non publiée, comptée au prix fort)' : ''} · min. {keur(min(s.id))}{s.surcharge ? ` · +${keur(s.surcharge)} de taxe frontière` : ''}</small>
              </div>
              <label><span>Prix / argile (k€)</span><input inputMode="decimal" value={bids[s.id]?.price ?? ''} placeholder={String(min(s.id)).replace('.', ',')} onChange={e => set(s.id, { price: e.target.value })} /></label>
              <label><span>Quantité</span><Stepper value={bids[s.id]?.qty ?? 0} onChange={q => set(s.id, { qty: q, price: bids[s.id]?.price || String(min(s.id)).replace('.', ',') })} max={s.qty} label={`argiles ${s.name}`} /></label>
            </div>
          )
        })}
      </div>
      <p className="note" style={{ margin: 0 }}>Engagement maximal : <b>{keur(total)}</b> sur {keur(t.cash)}. Vous payez le prix proposé pour chaque argile obtenue. Le prix le plus haut est servi d'abord ; <b>à prix égal, l'équipe qui valide la première passe devant</b>. L'envoi est définitif.</p>
      <button className="btn brick" disabled={sending || total > t.cash + 1e-9}
        onClick={() => send({ type: 'bids', offers: pv.suppliers.map(s => ({ supplier: s.id, price: num(bids[s.id]?.price || String(min(s.id))), qty: bids[s.id]?.qty ?? 0 })).filter(o => o.qty > 0) })}>
        {sending ? 'Envoi…' : total > 0 ? 'Envoyer mes offres secrètes (définitif)' : "Ne rien acheter cette année (définitif)"}
      </button>
    </div>
  )
}

function ProductionPanel({ pv, view, send, sending }: { pv: PublicView; view: View; send: (a: Action) => void; sending: boolean }) {
  const t = view.team
  const best = Math.min(view.clay, view.capacity)
  const [choice, setN] = useState<number | null>(null)
  const n = choice ?? best // par défaut : tout ce que les usines peuvent transformer
  const fake = { event: pv.event } as GameState
  const done = t.plan.clay != null
  const p = produce(fake, t, done ? t.plan.clay! : Math.min(n, best))
  const ratio = p.bricks ? (t.co2Round / p.bricks) : null
  return (
    <div className="stack">
      {done ? <p className="note" style={{ margin: 0 }}>Production validée (définitif) : {p.used} argiles transformées.</p> : (
        <>
          <div className="row">Argiles à transformer : <Stepper value={Math.min(n, best)} onChange={setN} max={best} label="argiles à transformer" /> <small>sur {view.clay} en stock</small></div>
          {view.clay > view.capacity && n >= best && <p className="note" style={{ margin: 0 }}><b>Stop : vos usines sont pleines.</b> Elles transforment au plus {view.capacity} argiles cette année. Les {view.clay - view.capacity} autres restent en stock pour l'an prochain.</p>}
          {view.clay === 0 && <p className="muted" style={{ margin: 0 }}>Pas d'argile en stock : rien à produire cette année.</p>}
        </>
      )}
      <p className="note" style={{ margin: 0 }}>
        → <b>{p.bricks} briques</b> avec {p.used} argiles. CO2 de l'année : {tonnes(t.co2Round)}, soit un ratio de <b>{ratio != null ? `${fmt(ratio, 2)} t/brique` : '—'}</b>.
        {t.contracts.filter(c => c.cap != null).map(c => <span key={c.uid}><br />{c.name} : plafond {fmt(c.cap!)} t {ratio != null && ratio <= c.cap! ? '✓ tenu' : '✗ dépassé'}</span>)}
      </p>
      {!done && <button className="btn brick" disabled={sending} onClick={() => send({ type: 'production', clay: Math.min(n, best) })}>{sending ? 'Envoi…' : 'Valider la production (définitif)'}</button>}
    </div>
  )
}

function DeliveryPanel({ view, send, sending }: { view: View; send: (a: Action) => void; sending: boolean }) {
  const t = view.team
  const need = t.contracts.reduce((a, c) => a + c.bricks, 0)
  const spare = Math.max(0, t.bricks - need)
  const [keep, setKeep] = useState(0)
  if (t.plan.keep != null) return <p className="note">Livraison validée (définitif) : {Math.min(t.plan.keep, spare)} brique(s) gardée(s) pour l'an prochain, le reste en trop part au marché.</p>
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>Vous avez <b>{t.bricks} briques</b> pour <b>{need}</b> à livrer. Vos contrats sont réglés automatiquement à la fin de la phase, les contrats à plafond carbone d'abord.</p>
      {spare > 0 ? (
        <div className="row">Briques en trop à garder pour l'an prochain : <Stepper value={keep} onChange={setKeep} max={spare} label="briques gardées" /> <small>les {spare - keep} autres partent au marché à {keur(view.prices.market)}</small></div>
      ) : <p className="muted" style={{ margin: 0 }}>Pas de brique en trop.</p>}
      <button className="btn brick" disabled={sending} onClick={() => send({ type: 'delivery', keep })}>{sending ? 'Envoi…' : 'Valider la livraison (définitif)'}</button>
    </div>
  )
}
