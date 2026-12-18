import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { PHASES, eventLabel, regLabel } from './labels'
import { cardDef } from '../game/engine'
import type { Card, Contract, Delivery, PublicView } from '../game/engine'
import { FACTORIES, PARAMS } from '../game/data'
import { Arrow, Brick, Clay, Cloud, Doc, Factory, Money } from './icons'

export const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('fr-FR')
export const keur = (n: number) => `${fmt(n, 2)} k€`
export const tonnes = (n: number) => `${fmt(n)} t`

export function Logo() {
  return (
    <a className="logo" href="#/">
      <span className="c">CARBON</span><span className="o">O</span><span className="g">POLY</span>
    </a>
  )
}

export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="top">
      <div className="wrap">
        <Logo />
        <div className="row" style={{ marginLeft: 'auto' }}>{children}</div>
      </div>
    </header>
  )
}

export function PhaseTrack({ phase }: { phase: number }) {
  // Groupes de phases (« Début de tour », « Appel d'offres »…) calculés depuis les données.
  const groups: { name: string; n: number }[] = []
  for (const p of PHASES) {
    const g = groups[groups.length - 1]
    if (g && g.name === p.temps) g.n++; else groups.push({ name: p.temps, n: 1 })
  }
  return (
    <div>
      <div className="track" style={{ gridTemplateColumns: `repeat(${PHASES.length}, minmax(0, 1fr))` }}>
        {PHASES.map((p, i) => (
          <div key={p.id} className={`ph ${i < phase ? 'done' : ''} ${i === phase ? 'on' : ''}`} title={p.name}>
            <b>{p.n}</b><span>{p.name}</span>
          </div>
        ))}
      </div>
      <div className="temps" style={{ gridTemplateColumns: groups.map(g => `${g.n}fr`).join(' ') }}>
        {groups.map((g, i) => <span key={i}>{g.name}</span>)}
      </div>
    </div>
  )
}

/** Petit « i » : l'info secondaire apparaît au survol, au focus ou au toucher. */
export function InfoTip({ children, label = 'Plus d’infos' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <span className={`infotip ${open ? 'open' : ''}`} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-expanded={open} onClick={e => { e.stopPropagation(); setOpen(!open) }} onBlur={() => setOpen(false)}>i</button>
      <span className="infotip-pop" role="tooltip">{children}</span>
    </span>
  )
}

export function Timer({ since, minutes }: { since: number; minutes: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const left = Math.round(minutes * 60 - (now - since) / 1000)
  const a = Math.abs(left)
  const txt = `${left < 0 ? '+' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`
  return <span className={`timer ${left < 0 ? 'late' : ''}`} title={left < 0 ? 'Temps dépassé' : 'Temps restant'}>{txt}</span>
}

/** Tampon posé sur une carte (« Accepté », « Livré »…) plutôt qu'un bandeau de texte. */
export function Stamp({ children, tone = 'ok' }: { children: ReactNode; tone?: 'ok' | 'bad' | 'wait' }) {
  return <span className={`stamp ${tone}`}>{children}</span>
}

export function ContractCard({ c, children, delivery }: { c: Contract; children?: ReactNode; delivery?: Delivery }) {
  const stamp = delivery
    ? <Stamp tone={delivery.status === 'livré' ? 'ok' : 'bad'}>{delivery.status}</Stamp>
    : c.status === 'accepted' ? <Stamp>Accepté</Stamp> : null
  return (
    <div className={`gcard contract ${c.cap != null ? 'cap' : ''} ${c.status === 'pending' ? 'pending' : ''}`}>
      {stamp}
      <span className="kind"><Doc size={16} /> {c.extra ? 'Contrat-cadre' : 'Contrat'}</span>
      <h4>{c.name}</h4>
      <div className="row" style={{ gap: 6 }}>
        <b className="big-n">{c.bricks}</b><Brick size={22} title="briques" />
        <span className="muted">×</span><b>{keur(c.price)}</b><small className="muted">la brique</small>
      </div>
      <p className="row" style={{ gap: 4 }}>
        {c.cap != null ? <><Cloud size={18} /> plafond <b>{fmt(c.cap)} t</b> / brique</> : <span className="muted">Sans plafond carbone</span>}
        <InfoTip>
          Brique non livrée : −{keur(c.missing)} par brique.
          {c.cap != null && <><br />Ratio de l'année au-dessus de {fmt(c.cap)} t : briques payées {keur(PARAMS.capOverPrice)} au lieu de {keur(c.price)}.</>}
        </InfoTip>
      </p>
      {delivery && <p className="real">{delivery.delivered}/{c.bricks} livrées · +{keur(delivery.income + delivery.bonus)}{delivery.penalty ? ` · −${keur(delivery.penalty)}` : ''}</p>}
      {children}
    </div>
  )
}

const AXIS_COLOR: Record<string, string> = {
  Achats: '#3a6ea5', 'Écoconception': '#2f8f6b', 'Économie circulaire': '#4f8f32', Production: '#c99a1a', Vente: '#b4532f', 'Réglementation': '#6a4ce2', 'Coup bas': '#3a3940',
}

/** Carte de la pioche, façon carte à jouer : bandeau coloré par axe, grand picto, effet, et ce qui existe en vrai. */
export function PiocheCard({ c, children, blocked }: { c: Card; children?: ReactNode; blocked?: string | null }) {
  const d = cardDef(c.id)
  const col = AXIS_COLOR[d.axis] ?? '#3a3940'
  return (
    <div className={`pcard ${d.kind} ${blocked ? 'blocked' : ''}`} style={{ ['--ax' as string]: col }} title={blocked ?? undefined}>
      <div className="pcard-head"><span>{d.kind === 'coup' ? 'Coup bas' : d.axis}</span></div>
      <div className="pcard-art" aria-hidden="true">{d.icon}</div>
      <h4>{d.name}</h4>
      <p className="pcard-fx">{d.effect}</p>
      <p className="pcard-real">{d.reality}</p>
      {children && <div className="pcard-act">{children}</div>}
    </div>
  )
}

export function RegCard({ id, fresh }: { id: string; fresh?: boolean }) {
  const r = regLabel(id)
  return (
    <div className="gcard reg">
      <span className="kind">Réglementation{fresh ? ' · nouvelle' : ''}</span>
      <h4>{r.name}</h4>
      <p>{r.effect}</p>
      <p className="real">Dans la réalité : {r.reality}</p>
    </div>
  )
}

export function EventCard({ id, text }: { id: string; text?: string }) {
  const e = eventLabel(id)
  return (
    <div className="gcard evt">
      <span className="kind">Événement · {e.nature}</span>
      <h4>{e.name}</h4>
      <p>{text || e.effect}</p>
    </div>
  )
}

export function Factories({ gaz, elec, size = 26 }: { gaz: number; elec: number; size?: number }) {
  return (
    <div className="factories" aria-label={`${gaz} usine(s) à gaz, ${elec} électrique(s)`}>
      {Array.from({ length: gaz }, (_, i) => <Factory key={`g${i}`} type="gaz" size={size} />)}
      {Array.from({ length: elec }, (_, i) => <Factory key={`e${i}`} type="elec" size={size} />)}
      {gaz + elec === 0 && <small className="muted">aucune usine</small>}
    </div>
  )
}

/** Schéma d'une usine : 4 argiles → usine → 4 briques, coût et émissions par an. */
export function FactorySchema({ type, cap = PARAMS.factoryCapacity, bonus = false, run, children, label }: { type: 'gaz' | 'elec'; cap?: number; bonus?: boolean; run: number; children?: ReactNode; label?: boolean }) {
  return (
    <div className={`fschema ${type}`}>
      {label && <b>{FACTORIES[type].name}</b>}
      <div className="flow-line" title={`Transforme jusqu'à ${cap} argiles en ${cap + (bonus ? 1 : 0)} briques par an`}>
        <b>{cap}</b><Clay /><Arrow /><Factory type={type} size={30} /><Arrow /><b>{cap + (bonus ? 1 : 0)}</b><Brick />
      </div>
      <div className="row" style={{ gap: 12 }}>
        <span className="row" style={{ gap: 4 }} title="Coût de fonctionnement par an"><Money size={18} /> {keur(run)}/an</span>
        <span className="row" style={{ gap: 4 }} title="Émissions par an, même à l'arrêt"><Cloud size={18} /> {FACTORIES[type].co2} t/an</span>
      </div>
      {children}
    </div>
  )
}

/** Suivi des émissions : public. Les barres sont à l'échelle de l'équipe qui émet le plus. */
export function Co2Track({ pv }: { pv: PublicView }) {
  const max = Math.max(1, ...pv.teams.map(t => t.co2Total + t.co2Round))
  const showYear = pv.teams.some(t => t.co2Round > 0) && pv.phaseId !== 'bilan'
  return (
    <div className="co2-track">
      {pv.teams.map(t => (
        <div className="co2-row" key={t.id}>
          <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><span className="dot" style={{ background: t.color }} />{t.name}</span>
          <div className="co2-bar" title={`${tonnes(t.co2Total)} les années passées${showYear ? ` + ${tonnes(t.co2Round)} cette année` : ''}`}>
            <i style={{ width: `${(t.co2Total / max) * 100}%`, background: t.color }} />
            {showYear && <i className="year" style={{ width: `${(t.co2Round / max) * 100}%`, ['--c' as string]: t.color }} />}
          </div>
          <b className="num">{fmt(t.co2Total + (showYear ? t.co2Round : 0))} t</b>
        </div>
      ))}
      {showYear && <small className="muted"><span className="swatch-year" /> cette année, en cours</small>}
    </div>
  )
}

/** Annonce de phase, plein écran et rapide, à chaque changement de phase. */
export function PhaseSplash({ round, phase, year }: { round: number; phase: number; year: number }) {
  const key = `${round}-${phase}`
  const first = useRef(true)
  const [show, setShow] = useState<string | null>(null)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setShow(key)
    const t = setTimeout(() => setShow(null), 1300)
    return () => clearTimeout(t)
  }, [key])
  if (!show) return null
  const p = PHASES[phase]
  return (
    <div className="splash" onClick={() => setShow(null)} role="status">
      <div className="splash-in">
        {phase === 0 && <small>Année {year}</small>}
        <b>{p.n}</b>
        <span>{p.name}</span>
      </div>
    </div>
  )
}

/** Briques possibles : stock + argiles attendues, face à la capacité et aux contrats. */
export function CapacityGauge({ clay, incoming = 0, capacity, need, bricks = 0, mods }: {
  clay: number; incoming?: number; capacity: number; need: number; bricks?: number
  mods?: { base: number; mods: { label: string; delta: number }[] }
}) {
  const lost = mods?.mods.length ? Math.max(0, mods.base - capacity) : 0
  const rows = [
    { label: 'Argiles', icon: <Clay size={18} />, a: clay, b: incoming, lost: 0, tip: incoming ? `${clay} en stock + ${incoming} dans vos offres` : `${clay} en stock` },
    { label: 'Capacité', icon: <Factory size={18} />, a: capacity, b: 0, lost, tip: `Vos usines transforment ${capacity} argiles au plus cette année` },
    { label: 'Contrats', icon: <Doc size={18} />, a: need, b: 0, lost: 0, tip: `${need} briques à livrer${bricks ? ` (${bricks} déjà en stock)` : ''}` },
  ]
  const max = Math.max(1, ...rows.map(r => r.a + r.b + r.lost))
  return (
    <div className="gauge">
      {rows.map(r => (
        <div className="gauge-row" key={r.label} title={r.lost ? undefined : r.tip}>
          <span className="row" style={{ gap: 6 }}>
            {r.icon}{r.label}
            {r.lost > 0 && mods && (
              <InfoTip label="Pourquoi la capacité baisse">
                <b>{mods.base}</b> argiles en temps normal ({mods.base / 4} usine{mods.base > 4 ? 's' : ''} × 4)
                {mods.mods.map(m => <span key={m.label} style={{ display: 'block' }}>{m.label} : <b>{m.delta}</b></span>)}
                <span style={{ display: 'block' }}>= <b>{capacity}</b> cette année</span>
              </InfoTip>
            )}
          </span>
          <div className="gauge-bar">
            <i style={{ width: `${(r.a / max) * 100}%` }} />
            {r.b > 0 && <i className="inc" style={{ width: `${(r.b / max) * 100}%` }} />}
            {r.lost > 0 && <i className="lost" style={{ width: `${(r.lost / max) * 100}%` }} title={`−${r.lost} : ${mods!.mods.map(m => m.label).join(', ')}`} />}
          </div>
          <b className="num">{r.lost > 0 && <span className="cracked" aria-hidden>⚡</span>}{r.a + r.b}</b>
        </div>
      ))}
    </div>
  )
}

/** Cours de bourse des briqueteries : public, montré au bilan. */
export function ShareChart({ pv }: { pv: PublicView }) {
  const series = pv.teams.map(t => ({ name: t.name, color: t.color, values: [100, ...t.history.map(h => h.share ?? NaN)] }))
  if (!pv.teams.some(t => t.history.some(h => h.share != null))) return null
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="legend">{pv.teams.map(t => {
        const last = t.history[t.history.length - 1]?.share
        const prev = t.history[t.history.length - 2]?.share ?? 100
        const up = last != null && last >= prev
        return <span key={t.id}><i style={{ background: t.color }} />{t.name} <b className={up ? 'up' : 'down'}>{last != null ? `${fmt(last, 0)} ${up ? '▲' : '▼'}` : ''}</b></span>
      })}</div>
      <LineChart unit="pts" series={series} first="Départ" />
    </div>
  )
}

export function LineChart({ series, unit, height = 180, first }: { series: { name: string; color: string; values: number[] }[]; unit: string; height?: number; first?: string }) {
  const n = Math.max(1, ...series.map(s => s.values.length))
  const all = series.flatMap(s => s.values).filter(Number.isFinite)
  const max = Math.max(1, ...all), min = Math.min(0, ...all)
  const W = 600, H = height, P = 34
  const x = (i: number) => P + (n === 1 ? 0 : (i * (W - P * 2)) / (n - 1))
  const y = (v: number) => H - 24 - ((v - min) / (max - min || 1)) * (H - 40)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Évolution par année (${unit})`}>
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="#e6dccb" />
      {Array.from({ length: n }, (_, i) => <text key={i} x={x(i)} y={H - 6} fontSize="12" textAnchor="middle" fill="#6e6a66">{first ? (i === 0 ? first : 2026 + i) : 2027 + i}</text>)}
      <text x={4} y={14} fontSize="12" fill="#6e6a66">{fmt(max, 0)} {unit}</text>
      {series.map(s => (
        <g key={s.name}>
          <polyline fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" points={s.values.map((v, i) => [x(i), y(v), v]).filter(p => Number.isFinite(p[2])).map(p => `${p[0]},${p[1]}`).join(' ')} />
          {s.values.map((v, i) => Number.isFinite(v) && <circle key={i} cx={x(i)} cy={y(v)} r="4" fill={s.color} stroke="#fffdf8" strokeWidth="2"><title>{`${s.name} : ${fmt(v, 1)} ${unit}`}</title></circle>)}
        </g>
      ))}
    </svg>
  )
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="card modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">{children}</div>
    </div>
  )
}

export function Stepper({ value, onChange, min = 0, max = 99, step = 1, label, format }: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; label: string; format?: (n: number) => string }) {
  const r = (n: number) => Math.round(n * 100) / 100
  return (
    <span className="stepper" aria-label={label}>
      <button type="button" disabled={value <= min + 1e-9} onClick={() => onChange(r(Math.max(min, value - step)))} aria-label={`Moins (${label})`}>−</button>
      <output>{format ? format(value) : value}</output>
      <button type="button" disabled={value >= max - 1e-9} onClick={() => onChange(r(Math.min(max, value + step)))} aria-label={`Plus (${label})`}>+</button>
    </span>
  )
}

export function Ranking({ pv }: { pv: PublicView }) {
  const rows = pv.teams.filter(t => t.score).map(t => ({ ...t, s: t.score! }))
  const byCash = [...rows].sort((a, b) => b.s.cash - a.s.cash)
  const byScore = [...rows].sort((a, b) => b.s.total - a.s.total)
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
      <div className="stack">
        <h3>Classement à la seule trésorerie</h3>
        <div className="rank">
          {byCash.map((t, i) => (
            <div className="rank-row" key={t.id}>
              <span className="pos">{i + 1}</span>
              <span className="row" style={{ gap: 8 }}><span className="dot" style={{ background: t.color }} />{t.name}</span>
              <b>{keur(t.s.cash)}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="stack">
        <h3>Classement une fois le carbone compté</h3>
        <div className="rank">
          {byScore.map((t, i) => (
            <div className={`rank-row ${i === 0 ? 'first' : ''}`} key={t.id}>
              <span className="pos">{i + 1}</span>
              <span>
                <span className="row" style={{ gap: 8 }}><span className="dot" style={{ background: t.color }} /><b>{t.name}</b></span>
                <small>{keur(t.s.cash)} + usines {keur(t.s.factories)} − carbone {keur(t.s.carbon)} ({fmt(t.co2Total)} t × {pv.co2Price} €/t){t.s.debt ? ` − dette ${keur(t.s.debt)}` : ''}</small>
              </span>
              <b>{keur(t.s.total)}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function EndCharts({ pv }: { pv: PublicView }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))' }}>
      <div className="card">
        <h3>Trésorerie en fin d'année</h3>
        <LineChart unit="k€" series={pv.teams.map(t => ({ name: t.name, color: t.color, values: t.cashHistory ?? [] }))} />
      </div>
      <div className="card">
        <h3>CO2 cumulé</h3>
        <LineChart unit="t" series={pv.teams.map(t => ({ name: t.name, color: t.color, values: t.history.map(h => h.co2Total) }))} />
      </div>
    </div>
  )
}
