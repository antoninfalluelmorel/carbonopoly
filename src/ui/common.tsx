import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { PHASES, eventLabel, regLabel } from './labels'
import { cardDef } from '../game/engine'
import type { Card, Contract, PublicView } from '../game/engine'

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
  return (
    <div>
      <div className="track">
        {PHASES.map((p, i) => (
          <div key={p.id} className={`ph ${i < phase ? 'done' : ''} ${i === phase ? 'on' : ''}`} title={p.name}>
            <b>{p.n}</b><span>{p.name}</span>
          </div>
        ))}
      </div>
      <div className="temps">
        <span>Début de tour</span><span>Appel d'offres</span><span>Achats</span><span>Production</span><span>Livraison</span>
      </div>
    </div>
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

export function ContractCard({ c }: { c: Contract }) {
  return (
    <div className={`gcard contract ${c.cap != null ? 'cap' : ''}`}>
      <span className="kind">{c.extra ? 'Contrat en plus' : 'Contrat'}</span>
      <h4>{c.name}</h4>
      <p><b>{c.bricks} briques</b> à {keur(c.price)} la brique</p>
      <p>{c.cap != null ? <>Plafond carbone : <b>{fmt(c.cap)} t par brique</b></> : 'Sans condition carbone'}</p>
      <p className="real">Brique manquante : {keur(c.missing)}{c.cap != null ? ' · plafond dépassé : contrat non payé, 2,5 k€ par brique' : ''}</p>
    </div>
  )
}

export function PiocheCard({ c, children }: { c: Card; children?: ReactNode }) {
  const d = cardDef(c.id)
  return (
    <div className={`gcard ${d.kind}`}>
      <span className="kind">{d.kind === 'coup' ? 'Coup bas' : `Outil · ${d.axis}`}</span>
      <h4>{d.name}</h4>
      <p>{d.effect}</p>
      <p className="real">{d.reality}</p>
      {children}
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

export function EventCard({ id }: { id: string }) {
  const e = eventLabel(id)
  return (
    <div className="gcard evt">
      <span className="kind">Événement · {e.nature}</span>
      <h4>{e.name}</h4>
      <p>{e.effect}</p>
    </div>
  )
}

export function Factories({ gaz, elec }: { gaz: number; elec: number }) {
  return (
    <div className="factories" aria-label={`${gaz} usine(s) à gaz, ${elec} électrique(s)`}>
      {Array.from({ length: gaz }, (_, i) => <span key={`g${i}`} className="fac gaz" title="Usine à gaz">GAZ</span>)}
      {Array.from({ length: elec }, (_, i) => <span key={`e${i}`} className="fac elec" title="Usine électrique">ÉLEC</span>)}
    </div>
  )
}

/** Piste carbone : publique, comme sur le plateau. */
export function Co2Track({ pv }: { pv: PublicView }) {
  const max = Math.max(20, ...pv.teams.map(t => t.co2Total + t.co2Round))
  return (
    <div className="co2-track">
      {pv.teams.map(t => (
        <div className="co2-row" key={t.id}>
          <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><span className="dot" style={{ background: t.color }} />{t.name}</span>
          <div className="co2-bar" title={`${tonnes(t.co2Total)} cumulées + ${tonnes(t.co2Round)} ce tour`}>
            <i style={{ width: `${((t.co2Total + t.co2Round) / max) * 100}%`, background: `linear-gradient(90deg, ${t.color} ${(t.co2Total / Math.max(1, t.co2Total + t.co2Round)) * 100}%, #9a9aa2 0)` }} />
          </div>
          <b style={{ textAlign: 'right' }}>{fmt(t.co2Total)} t</b>
        </div>
      ))}
      <small>Barre grise : CO2 de l'année en cours, ajouté à la piste au bilan.</small>
    </div>
  )
}

export function LineChart({ series, unit, height = 180 }: { series: { name: string; color: string; values: number[] }[]; unit: string; height?: number }) {
  const n = Math.max(1, ...series.map(s => s.values.length))
  const all = series.flatMap(s => s.values)
  const max = Math.max(1, ...all), min = Math.min(0, ...all)
  const W = 600, H = height, P = 34
  const x = (i: number) => P + (n === 1 ? 0 : (i * (W - P * 2)) / (n - 1))
  const y = (v: number) => H - 24 - ((v - min) / (max - min || 1)) * (H - 40)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Évolution par année (${unit})`}>
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="#e6dccb" />
      {Array.from({ length: n }, (_, i) => <text key={i} x={x(i)} y={H - 6} fontSize="12" textAnchor="middle" fill="#6e6a66">{2027 + i}</text>)}
      <text x={4} y={14} fontSize="12" fill="#6e6a66">{fmt(max, 0)} {unit}</text>
      {series.map(s => (
        <g key={s.name}>
          <polyline fill="none" stroke={s.color} strokeWidth="3" strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
          {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="4" fill={s.color} />)}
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

export function Stepper({ value, onChange, min = 0, max = 99, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <span className="stepper" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Moins (${label})`}>−</button>
      <output>{value}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Plus (${label})`}>+</button>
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
                <small>{keur(t.s.cash)} + usines {keur(t.s.factories)} − carbone {keur(t.s.carbon)} ({fmt(t.co2Total)} t × {pv.co2Price} €/t)</small>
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
