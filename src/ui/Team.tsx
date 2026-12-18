import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchGame, gameChannel, rpc } from '../lib/supabase'
import type { GameRow } from '../lib/supabase'
import { teamSession } from '../lib/store'
import { FACTORIES, PARAMS, SUPPLIERS, BONUS_SUPPLIER } from '../game/data'
import { cardDef, produce } from '../game/engine'
import type { Action, GameState, PublicView, TeamView } from '../game/engine'
import {
  Co2Track, ContractCard, EndCharts, EventCard, Factories, FactorySchema, CapacityGauge, Header, PhaseSplash, PhaseTrack,
  InfoTip, Modal, PiocheCard, Ranking, RegCard, ShareChart, Stamp, Stepper, Timer, fmt, keur, tonnes,
} from './common'
import { PHASES, regLabel } from './labels'
import { Arrow, Brick, CardIco, Clay, Cloud, Doc, Money, Pile } from './icons'
import Dashboard from './Dashboard'

export type View = TeamView & { pin: string }
type Send = (a: Action) => void

export default function Team({ teamId }: { teamId: string }) {
  const sess = useMemo(() => teamSession(teamId), [teamId])
  const [game, setGame] = useState<GameRow | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const version = useRef(-1)
  const chan = useRef<ReturnType<typeof gameChannel> | null>(null)

  // Une seule lecture à la fois ; une demande arrivée pendant ce temps relance une lecture à la fin.
  const busy = useRef(false)
  const again = useRef(false)
  const refresh = useCallback(async (force = false) => {
    if (!sess) return
    if (busy.current) { again.current ||= force; return }
    busy.current = true
    try {
      if (force) {
        // Annonce de l'animateur : partie et vue privée lues en parallèle (un aller-retour au lieu de deux).
        const [g, v] = await Promise.all([fetchGame(sess.gameId), rpc<View>('get_team_view', { p_team: teamId, p_token: sess.token })])
        version.current = g.version
        setGame(g); setView(v?.team ? v : null); setSending(false)
      } else {
        const g = await fetchGame(sess.gameId)
        setGame(g)
        if (g.version !== version.current) {
          version.current = g.version
          const v = await rpc<View>('get_team_view', { p_team: teamId, p_token: sess.token })
          setView(v?.team ? v : null)
          setSending(false)
        }
      }
      setErr('')
    } catch (e) { setErr((e as Error).message) }
    finally {
      busy.current = false
      if (again.current) { again.current = false; refresh(true) }
    }
  }, [sess, teamId])

  useEffect(() => {
    if (!sess) return
    chan.current = gameChannel(sess.gameId, ev => { if (ev === 'state') refresh(true) })
    refresh(true)
    const t = setInterval(refresh, 3000)
    // Filet de sécurité pour les équipes sur plusieurs écrans : relecture complète régulière,
    // et dès que l'onglet revient au premier plan.
    const full = setInterval(() => refresh(true), 15000)
    const wake = () => { if (document.visibilityState === 'visible') refresh(true) }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => { clearInterval(t); clearInterval(full); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); chan.current?.close() }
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
            <p>C'est bon, vous êtes inscrits. La partie commence dès que l'animateur la lance.</p>
            <p>Vos coéquipiers vous rejoignent depuis l'accueil avec le code <b>{game.code}</b> et ce PIN :</p>
            <div className="code-big">{view?.pin ?? <PinLoader teamId={teamId} token={sess.token} />}</div>
            {err && <div className="error">{err}</div>}
          </div>
        </main>
      </>
    )
  }

  return <TeamGame pv={pv} view={view} send={send} sending={sending} err={err} teamId={teamId}
    header={<span className="pill" title="Code PIN de l'équipe, pour vos coéquipiers">PIN {view.pin}</span>} />
}

/** Écran de jeu d'une équipe : partagé par les parties animées et le mode solo. */
export function TeamGame({ pv, view, send, sending, err, teamId, header, controls }: {
  pv: PublicView; view: View; send: Send; sending: boolean; err: string; teamId: string
  header?: ReactNode; controls?: ReactNode
}) {
  const [tab, setTab] = useState<'jeu' | 'stats'>('jeu')
  const [showLog, setShowLog] = useState(false)
  const [seenDash, setSeenDash] = useState(() => localStorage.getItem(`carbonopoly-dash-${teamId}`) === '1')
  const openDash = () => {
    setTab('stats'); setSeenDash(true)
    localStorage.setItem(`carbonopoly-dash-${teamId}`, '1')
    window.scrollTo(0, 0)
  }
  const t = view.team
  const ph = PHASES[pv.phase]
  const me = pv.teams.find(x => x.id === teamId)
  const ready = me?.ready
  const blink = pv.phaseId === 'bilan' && !seenDash && tab !== 'stats'

  return (
    <>
      <Header>
        <span className="pill" style={{ borderColor: t.color }}><span className="dot" style={{ background: t.color }} />{t.name}</span>
        {header}
      </Header>
      <PhaseSplash round={pv.round} phase={pv.phase} year={pv.year} />
      <main className="wrap">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'jeu'} onClick={() => setTab('jeu')}>{pv.finished ? 'Résultats' : 'La partie'}</button>
          <button role="tab" aria-selected={tab === 'stats'} className={blink ? 'blink' : ''} onClick={openDash}>Tableau de bord</button>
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
            {controls}
            <Ranking pv={pv} />
            <EndCharts pv={pv} />
            <div className="card stack"><h3 style={{ margin: 0 }}>Cours de bourse</h3><ShareChart pv={pv} /></div>
          </section>
        ) : (
          <div className="layout">
            <section className="stack">
              <div className="row between">
                <h2 style={{ margin: 0 }}>Année {pv.year} <small className="muted" style={{ fontSize: '.6em' }}>· tour {pv.round}/{pv.rounds}</small></h2>
                {pv.order[0] === teamId && <span className="pill ok">Vous commencez</span>}
              </div>
              <PhaseTrack phase={pv.phase} />
              <div className="card phase-card stack">
                <div className="phase-head">
                  <h2 style={{ margin: 0 }}>{ph.n}. {ph.name}</h2>
                  <span className="row">{ph.decision && <span className={`status ${ready ? 'ok' : 'wait'}`}>{ready ? '✓ Décision envoyée' : 'À vous de jouer'}</span>}<Timer since={pv.phaseStartedAt} minutes={ph.minutes} /></span>
                </div>
                <p style={{ margin: 0 }}>{ph.team}</p>
                {err && <div className="error">{err}</div>}
                <PhasePanel key={`${pv.round}-${pv.phase}`} pv={pv} view={view} send={send} sending={sending} openDash={openDash} />
                {controls}
              </div>
              <Hand pv={pv} view={view} send={send} sending={sending} teamId={teamId} />
            </section>
            <aside className="stack">
              <div className="card stack">
                <div className="row between"><h3 style={{ margin: 0 }}>Messages</h3>{(t.messages.length > 5 || pv.plays.length > 0) && <button className="btn small ghost" onClick={() => setShowLog(true)}>Historique</button>}</div>
                <div className="msgs">
                  {[...t.messages].reverse().slice(0, 5).map((m, i) => <div key={i} className={`m ${m.tone}`}>{m.text}</div>)}
                  {!t.messages.length && <small>Rien pour l'instant.</small>}
                </div>
              </div>
              {showLog && <HistoryModal pv={pv} view={view} onClose={() => setShowLog(false)} />}
              <MyContracts view={view} />
              <Resources view={view} pv={pv} />
              <MyFactories view={view} />
              <div className="card stack">
                <h3 className="row" style={{ gap: 6 }}><Cloud size={24} /> Suivi des émissions</h3>
                <Co2Track pv={pv} />
                <small className="muted">Prix du CO2 : <b>{pv.co2Price} €/t</b></small>
              </div>
              <div className="card stack">
                <h3>En vigueur</h3>
                {pv.regulations.length ? pv.regulations.map(r => <div key={r} title={regLabel(r).reality}><b>{regLabel(r).name}</b><br /><small>{regLabel(r).effect}</small></div>) : <small>Aucune réglementation pour l'instant.</small>}
                {t.peek && <p className="note" style={{ margin: 0 }}>🔭 Prochaine réglementation : <b>{regLabel(t.peek).name}</b>.</p>}
                {pv.phase >= 1 && <EventCard id={pv.event} text={pv.eventText} />}
              </div>
              <div className="card stack">
                <h3>Les autres briqueteries</h3>
                {pv.teams.filter(x => x.id !== teamId).map(x => (
                  <div key={x.id} className="row between" style={{ gap: 6 }}>
                    <span className="stack" style={{ gap: 2 }}>
                      <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: x.color }} /><b>{x.name}</b></span>
                      <Factories gaz={x.gaz} elec={x.elec} size={20} />
                    </span>
                    {ph.decision && <span className={`status ${x.ready ? 'ok' : 'wait'}`}>{x.ready ? 'Décision envoyée' : 'En attente de décision'}</span>}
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

/** Contrats acceptés de l'année : ce qu'il faut produire, et sous quel plafond. */
function MyContracts({ view }: { view: View }) {
  const list = view.team.contracts.filter(c => c.status !== 'pending')
  if (!list.length) return null
  const total = list.reduce((a, c) => a + c.bricks, 0)
  return (
    <div className="card stack">
      <h3 className="row" style={{ gap: 6, margin: 0 }}><Doc size={22} /> Vos contrats · {total} briques</h3>
      {list.map(c => (
        <div key={c.uid} className="row between" style={{ gap: 6 }}>
          <span><b>{c.bricks}</b> <Brick size={16} /> {c.name} <small className="muted">· {keur(c.price)} la brique</small></span>
          <span className="row" style={{ gap: 4 }}>
            {c.cap != null ? <span className="pill"><Cloud size={14} /> ≤ {fmt(c.cap)} t</span> : <small className="muted">sans plafond</small>}
            {c.status === 'delivered' && <span className="status ok">Livré</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Tous les messages de l'équipe, et toutes les cartes jouées autour de la table. */
function HistoryModal({ pv, view, onClose }: { pv: PublicView; view: View; onClose: () => void }) {
  const name = (id?: string) => pv.teams.find(x => x.id === id)?.name ?? '?'
  const time = (at: number) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return (
    <Modal onClose={onClose}>
      <div className="stack" style={{ maxHeight: '75vh', overflow: 'auto' }}>
        <h3 style={{ margin: 0 }}>Cartes jouées</h3>
        {pv.plays.length ? [...pv.plays].reverse().map((p, i) => (
          <div key={i} className="row" style={{ gap: 6 }}>
            <small className="muted">{PARAMS.firstYear + p.round - 1}</small>
            <span>{cardDef(p.card).icon} <b>{name(p.team)}</b> joue « {cardDef(p.card).name} »{p.target ? <> contre <b>{name(p.target)}</b></> : null}</span>
          </div>
        )) : <small className="muted">Aucune carte jouée pour l'instant.</small>}
        <h3 style={{ margin: '12px 0 0' }}>Vos messages</h3>
        <div className="msgs">
          {[...view.team.messages].reverse().map((m, i) => <div key={i} className={`m ${m.tone}`}><small className="muted">{time(m.at)} · </small>{m.text}</div>)}
        </div>
        <button className="btn" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  )
}

function PinLoader({ teamId, token }: { teamId: string; token: string }) {
  const [pin, setPin] = useState('····')
  useEffect(() => { rpc<View>('get_team_view', { p_team: teamId, p_token: token }).then(v => setPin(v.pin)).catch(() => {}) }, [teamId, token])
  return <>{pin}</>
}

/** Ressources de l'équipe, chacune avec son picto. */
function Resources({ view, pv }: { view: View; pv: PublicView }) {
  const t = view.team
  const toDeliver = t.contracts.filter(c => c.status !== 'delivered').reduce((a, c) => a + c.bricks, 0)
  return (
    <div className="card stack">
      <h3>Vos ressources</h3>
      <div className="res">
        <div className="res-item" title="Votre trésorerie reste secrète"><Money size={30} /><b>{keur(t.cash)}</b><small>Trésorerie</small></div>
        <div className="res-item" title={`CO2 cumulé : ${tonnes(t.co2Total)}`}><Cloud size={30} /><b>{tonnes(t.co2Round + t.co2Extra)}</b><small>CO2 {pv.year} · {tonnes(t.co2Total)} au total</small></div>
        <div className="res-item wide"><Clay size={30} /><b>{view.clay} <small>argile{view.clay > 1 ? 's' : ''}</small></b><Pile n={view.clay} icon={Clay} label="argiles" /></div>
        <div className="res-item wide"><Brick size={30} /><b>{t.bricks} <small>brique{t.bricks > 1 ? 's' : ''}</small></b><Pile n={t.bricks} icon={Brick} label="briques" /></div>
        <div className="res-item"><Doc size={28} /><b>{toDeliver}</b><small>briques à livrer</small></div>
        {(t.debt ?? 0) > 0 && <div className="res-item wide" title={`${Math.round(view.prices.loanRate * 100)} % d'intérêts cette année, payés à la phase Finance`}><span className="ico" style={{ fontSize: 24 }}>🏦</span><b>{keur(t.debt ?? 0)}</b><small>de dette · {keur((t.debt ?? 0) * view.prices.loanRate)} d'intérêts par an</small></div>}
        <div className="res-item"><CardIco size={28} /><b>{t.hand.length}</b><small>carte{t.hand.length > 1 ? 's' : ''} en main</small></div>
      </div>
    </div>
  )
}

function MyFactories({ view }: { view: View }) {
  const t = view.team
  const n = t.factories.length
  return (
    <div className="card stack">
      <h3>{n > 1 ? 'Vos usines' : 'Votre usine'}</h3>
      {t.factories.map(f => <FactorySchema key={f.id} type={f.type} bonus={t.flags.rd} run={f.type === 'gaz' ? view.prices.runGaz : view.prices.runElec} />)}
      {!n && <small className="muted">Aucune usine : rachetez-en une à la phase Usines.</small>}
      {t.flags.rd && <small>🧪 R&D : +1 brique par usine dès 3 argiles</small>}
      {t.flags.elecDiscount > 0 && <small>🏛️ −{keur(t.flags.elecDiscount)} sur votre prochaine usine électrique</small>}
    </div>
  )
}

function PhasePanel({ pv, view, send, sending, openDash }: { pv: PublicView; view: View; send: Send; sending: boolean; openDash: () => void }) {
  switch (pv.phaseId) {
    case 'reglementation':
      return pv.regDrawn ? <div className="drawn"><RegCard id={pv.regDrawn} fresh /></div> : <p className="note">Pas de réglementation la première année.</p>
    case 'evenement':
      return <div className="drawn"><EventCard id={pv.event} text={pv.eventText} /></div>
    case 'contrats': return <ContractPanel view={view} send={send} sending={sending} />
    case 'usines': return <FactoryPanel view={view} send={send} sending={sending} />
    case 'pioche': return <PiochePanel view={view} send={send} sending={sending} />
    case 'finance': return <FinancePanel view={view} send={send} sending={sending} />
    case 'encheres': return <BidPanel pv={pv} view={view} send={send} sending={sending} />
    case 'production': return <ProductionPanel pv={pv} view={view} send={send} sending={sending} />
    case 'livraison': return <DeliveryPanel view={view} send={send} sending={sending} />
    case 'bilan':
      return (
        <div className="stack">
          <p className="say" style={{ margin: 0 }}>{pv.question}</p>
          <div className="cta">
            <span><b>L'année est bouclée.</b> Trésorerie, dépenses, CO2 : tout est dans votre tableau de bord.</span>
            <button className="btn brick" onClick={openDash}>Voir mon tableau de bord →</button>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <h3 style={{ margin: 0 }}>Cours de bourse des briqueteries</h3>
            <ShareChart pv={pv} />
          </div>
        </div>
      )
  }
}

function ContractPanel({ view, send, sending }: { view: View; send: Send; sending: boolean }) {
  const t = view.team
  const cost = view.prices.nextContract
  const maxed = t.plan.draws >= PARAMS.maxContractDraws
  const accepted = t.contracts.filter(c => c.status === 'accepted').reduce((a, c) => a + c.bricks, 0)
  return (
    <div className="stack">
      <div className="card-row">
        {t.contracts.map(c => (
          <ContractCard key={c.uid} c={c}>
            {c.cap != null && <CapHint cap={c.cap} view={view} />}
            {c.status === 'pending' && (
              <div className="actions">
                <button className="btn small" disabled={sending} onClick={() => send({ type: 'contract', choice: 'accept', uid: c.uid })}>Accepter</button>
                <button className="btn small ghost" disabled={sending} onClick={() => send({ type: 'contract', choice: 'refuse', uid: c.uid })}>Refuser</button>
              </div>
            )}
          </ContractCard>
        ))}
        <button className="deck-btn" disabled={sending || maxed || t.cash < cost} onClick={() => send({ type: 'contract', choice: 'draw' })}
          title={maxed ? `${PARAMS.maxContractDraws} contrats au plus par an` : 'Chaque contrat pioché coûte 1 k€ de plus que le précédent'}>
          <Doc size={34} />
          <span>Piocher un contrat</span>
          <span className="pill">{maxed ? 'Plus possible' : cost ? keur(cost) : 'Gratuit'}</span>
        </button>
      </div>
      <div className="row between">
        <span className="row" style={{ gap: 6 }}><Brick size={18} /> <b>{accepted}</b> à livrer · capacité <b>{view.capacity}</b>
          <InfoTip>Chaque usine transforme {PARAMS.factoryCapacity} argiles en {PARAMS.factoryCapacity} briques par an. Vous avez {t.factories.length} usine{t.factories.length > 1 ? 's' : ''} : {view.capacity} briques au plus cette année{t.bricks ? `, plus ${t.bricks} en stock` : ''}. Les prix des contrats sont à la brique.</InfoTip>
        </span>
        {t.contracts.some(c => c.status === 'pending') && <button className="btn small ghost" disabled={sending} onClick={() => send({ type: 'contract', choice: 'none' })}>Refuser les contrats en attente</button>}
      </div>
    </div>
  )
}

function PiochePanel({ view, send, sending }: { view: View; send: Send; sending: boolean }) {
  const t = view.team
  return (
    <div className="row" style={{ alignItems: 'stretch' }}>
      <button className="deck-btn" style={{ minWidth: 220 }} disabled={sending || t.flags.extraDraw || t.cash < PARAMS.extraCardCost} onClick={() => send({ type: 'extra_card' })}>
        <CardIco size={34} />
        <span>{t.flags.extraDraw ? 'Carte en plus piochée' : 'Piocher une carte de plus'}</span>
        {!t.flags.extraDraw && <span className="pill">{keur(PARAMS.extraCardCost)}</span>}
      </button>

    </div>
  )
}

/** La main de l'équipe : toujours visible, chaque carte se joue à tout moment. */
/** Ratio estimé pour un contrat à plafond : ce que les usines émettent par brique, et ce qu'il reste pour l'argile. */
function CapHint({ cap, view }: { cap: number; view: View }) {
  const t = view.team
  if (!t.factories.length || !view.capacity) return null
  const fco2 = t.factories.reduce((a, f) => a + FACTORIES[f.type].co2, 0)
  const perBrick = fco2 / view.capacity
  const room = Math.round((cap - perBrick) * 100) / 100
  const clays = [...SUPPLIERS, BONUS_SUPPLIER, { name: 'Réemploi', t: 0.5 }, { name: 'BlueOn', t: 1 }]
    .filter(x => x.t <= room + 1e-9).sort((a, b) => b.t - a.t)
  const tone = room >= 4 ? 'ok' : room >= 0.5 ? 'warn' : 'bad'
  const label = room >= 4 ? 'Tenable avec toute argile' : room >= 0.5 ? `Tenable si argile ≤ ${fmt(room)} t` : 'Intenable avec vos usines'
  return (
    <p className="row" style={{ gap: 4, margin: 0 }}>
      <span className={`status ${tone === 'ok' ? 'ok' : 'wait'}`} style={tone === 'bad' ? { background: '#f6dcd8', color: '#8a2b1f' } : undefined}>{label}</span>
      <InfoTip label="Comment c'est calculé">
        Vos usines émettent {fmt(fco2)} t par an pour {view.capacity} briques au plus, soit {fmt(perBrick, 2)} t par brique.
        {room >= 0.5
          ? <> Il reste {fmt(room)} t par brique pour l'argile : {clays.map(x => `${x.name} (${fmt(x.t)} t)`).join(', ')}.</>
          : <> Il ne reste rien pour l'argile : il faut une usine électrique.</>}
        {' '}Usines pas pleines ou coup bas : le ratio monte.
      </InfoTip>
    </p>
  )
}

function FinancePanel({ view, send, sending }: { view: View; send: Send; sending: boolean }) {
  const t = view.team
  const debt = t.debt ?? 0
  const step = PARAMS.loanStep
  const done = !!t.plan.financeDone
  return (
    <div className="stack">
      <div className="card-row">
        <div className="gcard" style={{ position: 'relative' }}>
          {done && <Stamp>Validé</Stamp>}
          <h4 className="row" style={{ gap: 6 }}><span style={{ fontSize: 22 }}>🏦</span> Votre dette <InfoTip>{Math.round(view.prices.loanRate * 100)} % d'intérêts cette année, payés au début de chaque phase Finance. On ne rembourse qu'ici. Une équipe à découvert emprunte d'office.</InfoTip></h4>
          <b className="big-n">{keur(debt)}</b>
          <small className="muted">{debt ? `${keur(debt * view.prices.loanRate)} d'intérêts au taux actuel` : 'Aucun emprunt'}</small>
        </div>
        <div className="gcard">
          <h4 className="row" style={{ gap: 6 }}><Money /> Trésorerie</h4>
          <b className="big-n">{keur(t.cash)}</b>
        </div>
      </div>
      {done ? null : (
        <>
          <div className="actions">
            <button className="btn" disabled={sending} onClick={() => send({ type: 'loan', tranches: 1 })}>Emprunter {keur(step)}</button>
            <button className="btn ghost" disabled={sending || debt < step || t.cash < step} onClick={() => send({ type: 'loan', tranches: -1 })}>Rembourser {keur(step)}</button>
          </div>
          <button className="btn brick" disabled={sending} onClick={() => send({ type: 'finance_done' })}>{sending ? 'Envoi…' : 'Valider mes finances'}</button>
        </>
      )}
    </div>
  )
}

function Hand({ pv, view, send, sending, teamId }: { pv: PublicView; view: View; send: Send; sending: boolean; teamId: string }) {
  const t = view.team
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [qty, setQty] = useState(2)
  const others = pv.teams.filter(x => x.id !== teamId)
  if (!t.hand.length) return null
  return (
    <div className="stack">
      <h3 className="row" style={{ margin: 0, gap: 6 }}><CardIco size={24} /> Vos cartes ({t.hand.length})</h3>
      <div className="hand">
        {t.hand.map(c => {
          const d = cardDef(c.id)
          const blocked = view.cardsBlocked?.[c.uid] ?? null
          return (
            <PiocheCard key={c.uid} c={c} blocked={blocked}>
              {!blocked && d.needsTarget && (
                <select value={targets[c.uid] ?? ''} onChange={e => setTargets({ ...targets, [c.uid]: e.target.value })} aria-label="Équipe visée">
                  <option value="">Viser…</option>
                  {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              )}
              {!blocked && d.needsQty && <span className="row" style={{ gap: 6 }}><Clay size={18} /><Stepper value={qty} onChange={setQty} max={d.needsQty} label="argiles BlueOn" /></span>}
              {blocked ? <small className="muted">{blocked}</small> : (
                <button className={`btn small ${d.kind === 'coup' ? 'brick' : ''}`} disabled={sending || (d.needsTarget && !targets[c.uid])}
                  onClick={() => send({ type: 'play_card', card: c.uid, target: targets[c.uid], qty })}>
                  {d.kind === 'coup' ? 'Jouer le coup bas' : 'Jouer'}
                </button>
              )}
            </PiocheCard>
          )
        })}
      </div>
    </div>
  )
}

function FactoryPanel({ view, send, sending }: { view: View; send: Send; sending: boolean }) {
  const t = view.team
  const [gaz, setGaz] = useState(0)
  const [elec, setElec] = useState(0)
  const [sell, setSell] = useState<string[]>([])
  const runOf = (type: 'gaz' | 'elec') => (type === 'gaz' ? view.prices.runGaz : view.prices.runElec)
  if (t.plan.factoriesDone) {
    return (
      <div className="card-row">
        {t.factories.map(f => <FactorySchema key={f.id} type={f.type} bonus={t.flags.rd} run={runOf(f.type)}><Stamp>Validé</Stamp></FactorySchema>)}
      </div>
    )
  }
  const elecFull = view.prices.elecFull
  const cost = gaz * view.prices.gaz + (elec ? view.prices.elec + (elec - 1) * elecFull : 0)
  const back = sell.reduce((a, id) => a + FACTORIES[t.factories.find(f => f.id === id)!.type].price / 2, 0)
  const kept = t.factories.filter(f => !sell.includes(f.id))
  const run = kept.reduce((a, f) => a + runOf(f.type), 0) + gaz * view.prices.runGaz + elec * view.prices.runElec
  const co2 = kept.reduce((a, f) => a + FACTORIES[f.type].co2, 0) + gaz * FACTORIES.gaz.co2 + elec * FACTORIES.elec.co2
  const after = t.cash + back - cost
  return (
    <div className="stack">
      {t.factories.length > 0 && <b>Vos usines</b>}
      <div className="card-row">
        {t.factories.map(f => {
          const selling = sell.includes(f.id)
          return (
            <FactorySchema key={f.id} type={f.type} bonus={t.flags.rd} run={runOf(f.type)}>
              {selling && <Stamp tone="bad">Revendue</Stamp>}
              <button className={`btn small ${selling ? '' : 'ghost'}`} onClick={() => setSell(selling ? sell.filter(x => x !== f.id) : [...sell, f.id])}>
                {selling ? 'Garder' : `Revendre (+${keur(FACTORIES[f.type].price / 2)})`}
              </button>
            </FactorySchema>
          )
        })}
      </div>
      <b>Acheter</b>
      <div className="card-row">
        <FactorySchema type="gaz" run={view.prices.runGaz} label>
          <div className="row between"><span className="row" style={{ gap: 4 }} title="Prix d'achat">Achat <b>{keur(view.prices.gaz)}</b></span><Stepper value={gaz} onChange={setGaz} max={4} label="usines à gaz" /></div>
        </FactorySchema>
        <FactorySchema type="elec" run={view.prices.runElec} label>
          <div className="row between"><span className="row" style={{ gap: 4 }} title="Prix d'achat">Achat <b>{keur(view.prices.elec)}</b>{view.prices.elec < elecFull && <small className="muted"> (puis {keur(elecFull)})</small>}</span><Stepper value={elec} onChange={setElec} max={4} label="usines électriques" /></div>
        </FactorySchema>
      </div>
      <div className="note row" style={{ gap: 14, margin: 0 }}>
        <span className="row" style={{ gap: 4 }} title="Achats − reventes"><Money size={18} /> Achats {cost - back > 0 ? '−' : '+'}{keur(Math.abs(cost - back))} → <b>{keur(after)}</b></span>
        <span className="row" style={{ gap: 4 }} title="Payé en fin de phase"><Money size={18} /> Fonctionnement −{keur(run)}</span>
        <span className="row" style={{ gap: 4 }} title="Émissions des usines cette année"><Cloud size={18} /> +{co2} t</span>
      </div>
      {after - run < 0 && <p className="error" style={{ margin: 0 }}>Pas assez pour payer le fonctionnement : un emprunt sera pris d'office.</p>}
      <button className="btn brick" disabled={sending || after < 0} onClick={() => send({ type: 'factories', buyGaz: gaz, buyElec: elec, sell })}>{sending ? 'Envoi…' : 'Valider mes usines'}</button>
    </div>
  )
}

function BidPanel({ pv, view, send, sending }: { pv: PublicView; view: View; send: Send; sending: boolean }) {
  const t = view.team
  const min = (id: string) => view.minPrices.find(m => m.id === id)?.min ?? 0
  const [bids, setBids] = useState<Record<string, { price: number; qty: number }>>({})
  const get = (id: string) => bids[id] ?? { price: min(id), qty: 0 }
  const set = (id: string, patch: Partial<{ price: number; qty: number }>) => setBids({ ...bids, [id]: { ...get(id), ...patch } })
  const need = Math.max(0, t.contracts.reduce((a, c) => a + c.bricks, 0) - t.bricks)
  if (t.plan.bidsDone) {
    return (
      <div className="stack">
        <div className="card-row">
          {t.bids.length ? t.bids.map(b => (
            <div key={b.supplier} className="gcard"><Stamp>Envoyé</Stamp><h4>{pv.suppliers.find(x => x.id === b.supplier)?.name ?? b.supplier}</h4><span className="row" style={{ gap: 6 }}><b className="big-n">{b.qty}</b><Clay /> à <b>{keur(b.price)}</b></span></div>
          )) : <div className="gcard"><Stamp tone="wait">Rien</Stamp><h4>Pas d'achat cette année</h4></div>}
        </div>
        <CapacityGauge clay={view.clay} incoming={t.bids.reduce((a, b) => a + b.qty, 0)} capacity={view.capacity} need={need} bricks={t.bricks} mods={view.capacityMods} />
      </div>
    )
  }
  const total = pv.suppliers.reduce((a, s) => a + get(s.id).qty * (get(s.id).price + s.surcharge), 0)
  const incoming = pv.suppliers.reduce((a, s) => a + get(s.id).qty, 0)
  return (
    <div className="stack">
      <CapacityGauge clay={view.clay} incoming={incoming} capacity={view.capacity} need={need} bricks={t.bricks} mods={view.capacityMods} />
      <div className="bid-grid">
        {pv.suppliers.map(s => {
          const def = [...SUPPLIERS, BONUS_SUPPLIER].find(x => x.id === s.id)
          const b = get(s.id)
          return (
            <div className="bid" key={s.id}>
              <div className="stack" style={{ gap: 4 }}>
                <span><b>{s.name}</b> <small className="muted">· {s.origin}</small></span>
                <span className="meta">
                  <span className="row" style={{ gap: 3 }} title="Argiles proposées"><Clay size={18} />{s.qty}</span>
                  <span className="row" style={{ gap: 3 }} title="CO2 compté par argile"><Cloud size={18} />{fmt(s.t)} t</span>
                  {def && !def.data && <span className="status wait" title="Ce fournisseur ne publie pas sa donnée environnementale : on compte le pire">Sans donnée</span>}
                  {s.surcharge > 0 && <span className="status wait" title="Ajustement carbone aux frontières">+{keur(s.surcharge)} taxe</span>}
                </span>
              </div>
              <label><span>Prix / argile (min {keur(min(s.id))})</span><Stepper value={b.price} onChange={v => set(s.id, { price: v })} min={min(s.id)} max={min(s.id) + 10} step={0.25} label={`prix ${s.name}`} format={v => `${fmt(v, 2)} k€`} /></label>
              <label><span>Quantité (max {s.qty})</span><Stepper value={b.qty} onChange={q => set(s.id, { qty: q })} max={s.qty} label={`argiles ${s.name}`} /></label>
            </div>
          )
        })}
      </div>
      <p className="row" style={{ margin: 0, gap: 6 }} title="Vous payez le prix proposé pour chaque argile obtenue"><Money size={20} /> Engagement max : <b>{keur(total)}</b> / {keur(t.cash)}</p>
      <button className="btn brick" disabled={sending || total > t.cash + 1e-9}
        onClick={() => send({ type: 'bids', offers: pv.suppliers.map(s => ({ supplier: s.id, price: get(s.id).price, qty: get(s.id).qty })).filter(o => o.qty > 0) })}>
        {sending ? 'Envoi…' : total > 0 ? 'Envoyer mes offres' : 'Ne rien acheter'}
      </button>
    </div>
  )
}

function AuctionResults({ view }: { view: View }) {
  const lines = view.myAuction ?? []
  if (!lines.length) return null
  return (
    <div className="card stack" style={{ background: '#fffaf0' }}>
      <h3 style={{ margin: 0 }}>Vos achats aux enchères</h3>
      <div className="served">
        {lines.map(l => (
          <div key={l.supplier} className="served-row" title={`${l.served} obtenue(s) sur ${l.asked} demandée(s), à ${keur(l.price)}`}>
            <span><b>{l.name}</b> <small className="muted">à {keur(l.price)}</small></span>
            <span className="row" style={{ gap: 6 }}>
              <span className="pile">{Array.from({ length: l.asked }, (_, i) => <span key={i} style={{ opacity: i < l.served ? 1 : 0.25 }}><Clay size={18} /></span>)}</span>
              <b>{l.served}/{l.asked}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ProductionPanel({ pv, view, send, sending }: { pv: PublicView; view: View; send: Send; sending: boolean }) {
  const t = view.team
  const best = Math.min(view.clay, view.capacity)
  const [choice, setN] = useState<number | null>(null)
  const n = choice ?? best // par défaut : tout ce que les usines peuvent transformer
  const fake = { event: pv.event, round: pv.round, rounds: pv.rounds } as GameState // la manche compte : la canicule est plus forte en fin de partie
  const done = t.plan.clay != null
  const p = produce(fake, t, done ? t.plan.clay! : Math.min(n, best))
  const ratio = p.bricks ? (t.co2Round / p.bricks) : null
  const need = t.contracts.reduce((a, c) => a + c.bricks, 0)
  return (
    <div className="stack">
      <AuctionResults view={view} />
      <CapacityGauge clay={view.clay} capacity={view.capacity} need={need} bricks={t.bricks} mods={view.capacityMods} />
      {!done && (
        <div className="row">
          <span className="row" style={{ gap: 6 }}><Clay /> Argiles à transformer</span>
          <Stepper value={Math.min(n, best)} onChange={setN} max={best} label="argiles à transformer" />
        </div>
      )}
      {!done && view.clay > view.capacity && n >= best && <p className="note" style={{ margin: 0 }}><b>Stop, usines pleines :</b> {view.capacity} argiles max cette année. Les {view.clay - view.capacity} autres restent en stock.</p>}
      <div className="gcard">
        {done && <Stamp>Validé</Stamp>}
        <div className="row" style={{ gap: 8, fontFamily: 'Fredoka', fontSize: 20 }}>
          <b>{p.used}</b><Clay size={24} /><Arrow /><b>{p.bricks}</b><Brick size={24} />
          <span className="row" style={{ gap: 4, marginLeft: 12 }} title="CO2 de l'année divisé par les briques produites"><Cloud size={24} /> {ratio != null ? `${fmt(ratio, 2)} t / brique` : '—'}</span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {t.contracts.filter(c => c.cap != null).map(c => (
            <span key={c.uid} className={`status ${ratio != null && ratio <= c.cap! ? 'ok' : 'wait'}`} title={`Plafond de ${c.name}`}>{c.name} ≤ {fmt(c.cap!)} t {ratio != null && ratio <= c.cap! ? '✓' : '✗'}</span>
          ))}
          {need - t.bricks - p.bricks > 0 && <span className="status wait" title="Stock + production face à vos contrats">Il manquera {need - t.bricks - p.bricks} brique(s)</span>}
        </div>
      </div>
      {!done && <button className="btn brick" disabled={sending} onClick={() => send({ type: 'production', clay: Math.min(n, best) })}>{sending ? 'Envoi…' : 'Produire'}</button>}
    </div>
  )
}

function DeliveryPanel({ view, send, sending }: { view: View; send: Send; sending: boolean }) {
  const t = view.team
  const [sell, setSell] = useState(0)
  const left = t.contracts.filter(c => c.status !== 'delivered')
  const leftNeed = left.reduce((a, c) => a + c.bricks, 0)
  const sold = t.plan.sold
  return (
    <div className="stack">
      <div className="row" style={{ gap: 8 }}><Brick size={24} /><b>{t.bricks} brique{t.bricks > 1 ? 's' : ''} en stock</b><Pile n={t.bricks} icon={Brick} label="briques" /></div>
      {t.contracts.length > 0 && (
        <div className="card-row">
          {t.contracts.map(c => {
            const d = t.deliveries.find(x => x.contract === c.uid)
            const short = Math.max(0, c.bricks - t.bricks)
            const capKo = c.cap != null && (t.ratio == null || t.ratio > c.cap)
            return (
              <ContractCard key={c.uid} c={c} delivery={d}>
                {!d && (
                  <>
                    {capKo && <small className="error" style={{ margin: 0 }}>Ratio {t.ratio != null ? fmt(t.ratio, 2) : '—'} t : payé {keur(PARAMS.capOverPrice)} la brique</small>}
                    {!capKo && short > 0 && <small className="error" style={{ margin: 0 }}>Il manque {short} brique{short > 1 ? 's' : ''} (−{keur(short * c.missing)})</small>}
                    <button className="btn small brick" disabled={sending} onClick={() => send({ type: 'deliver', uid: c.uid })}>Livrer</button>
                  </>
                )}
              </ContractCard>
            )
          })}
        </div>
      )}
      {(sold != null || t.bricks > 0) && <div className="gcard">
        {sold != null && <Stamp tone={sold ? 'ok' : 'wait'}>{sold ? 'Vendu' : 'Stocké'}</Stamp>}
        <h4>Vente au marché · {keur(view.prices.market)} la brique</h4>
        {sold != null ? <p>{sold ? `${sold} brique(s) vendue(s), +${keur(sold * view.prices.market)}.` : 'Surplus stocké : vos briques restent pour l’an prochain.'}</p> : (
          <>
            <div className="row">
              <Stepper value={Math.min(sell, t.bricks)} onChange={setSell} max={t.bricks} label="briques à vendre" />
              <span className="row" style={{ gap: 4 }}><Money size={18} /> +{keur(Math.min(sell, t.bricks) * view.prices.market)}</span>
              <button className="btn" disabled={sending} onClick={() => send({ type: 'sell', qty: Math.min(sell, t.bricks) })}>{sell > 0 ? `Vendre ${Math.min(sell, t.bricks)}` : 'Stocker le surplus'}</button>
              {left.length > 0 && <InfoTip>Gardez {leftNeed} brique{leftNeed > 1 ? 's' : ''} pour vos contrats pas encore livrés.</InfoTip>}
            </div>
          </>
        )}
      </div>}
    </div>
  )
}
