import { useEffect, useRef, useState } from 'react'
import { PARAMS } from '../game/data'
import { CO2_KEYS, FLOW_KEYS, brickStats, brickTotals, emptyCo2, emptyFlows } from '../game/engine'
import type { Co2By, Flows, PublicView, RoundRecord, TeamView } from '../game/engine'
import { fmt, keur, tonnes } from './common'

// Tableau de bord d'une équipe : tout ce qu'elle possède, dépense, gagne et émet.

const FLOW_LABEL: Record<typeof FLOW_KEYS[number], string> = {
  ventes: 'Ventes aux clients', marche: 'Ventes au marché', argile: "Achats d'argile", usines: 'Achats et ventes d’usines',
  fonctionnement: 'Fonctionnement des usines', cartes: 'Cartes et contrats piochés', penalites: 'Pénalités et amendes', emprunts: 'Emprunts et remboursements', interets: 'Intérêts', autres: 'Corrections, remise à zéro',
}
// Trois origines du CO2 (palette catégorielle validée : 3 couleurs distinguables, daltonisme compris).
const CO2_GROUPS = [
  { key: 'usines', label: 'Usines', color: '#257de0', of: (c: Co2By) => c.usines },
  { key: 'argile', label: 'Argile achetée', color: '#f47230', of: (c: Co2By) => c.argile },
  { key: 'autres', label: 'Cartes et corrections', color: '#00b894', of: (c: Co2By) => c.cartes + c.autres },
] as const
const GOOD = '#3a6e23', BAD = '#b4532f', INK = '#2b2a2f', MUTED = '#6e6a66', GRID = '#e6dccb'
/** Largeur réelle du graphique : le texte du SVG reste lisible sur téléphone comme sur grand écran. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}
const shortL = (l: string, W: number) => (W < 460 ? l.replace(/^20(\d\d)/, '’$1').replace('Départ', 'Déb.').replace(' (en cours)', '*') : l.replace(' (en cours)', '*'))
const yearLabel = (round: number) => String(PARAMS.firstYear + round - 1)

type Col = { label: string; flows: Flows | null; co2: Co2By | null; current?: boolean }

export default function Dashboard({ view, pv }: { view: TeamView; pv: PublicView }) {
  const t = view.team
  const hist = t.history
  const sum = (f: Flows | null) => (f ? FLOW_KEYS.reduce((a, k) => a + f[k], 0) : null)
  const cols: Col[] = [
    ...hist.map(h => ({ label: yearLabel(h.round), flows: h.flows ?? null, co2: h.co2By ?? null })),
    ...(pv.finished || hist[hist.length - 1]?.round === pv.round ? [] : [{ label: `${pv.year} (en cours)`, flows: t.year?.flows ?? emptyFlows(), co2: t.year?.co2 ?? emptyCo2(), current: true }]),
  ]
  const cur = t.year?.flows ?? emptyFlows()
  const curIn = FLOW_KEYS.reduce((a, k) => a + Math.max(0, cur[k]), 0)
  const curOut = FLOW_KEYS.reduce((a, k) => a + Math.min(0, cur[k]), 0)
  const last = hist[hist.length - 1]
  const gaz = t.factories.filter(f => f.type === 'gaz').length, elec = t.factories.length - gaz
  const capped = t.contracts.filter(c => c.cap != null)

  return (
    <div className="stack">
      <div className="stats">
        <div className="stat"><span>Trésorerie</span><b>{keur(t.cash)}</b></div>
        <div className="stat"><span>Score si la partie s'arrêtait</span><b>{keur(view.score.total)}</b></div>
        <div className="stat"><span>CO2 cumulé</span><b>{tonnes(t.co2Total)}</b></div>
        <div className="stat"><span>Ratio {last ? yearLabel(last.round) : ''}</span><b>{last?.ratio != null ? `${fmt(last.ratio, 2)} t` : '—'}</b></div>
      </div>

      <div className="grid dash">
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ce que vous possédez</h3>
          <dl className="kv">
            <dt>Usines</dt><dd>{gaz} à gaz · {elec} électrique{elec > 1 ? 's' : ''} ({keur(view.score.factories)} à la revente)</dd>
            <dt>Capacité</dt><dd>{view.capacity} argiles utiles par an</dd>
            <dt>Argile en stock</dt><dd>{view.clay}{t.clay.length ? ` · ${fmt(t.clay.reduce((a, l) => a + l.qty * l.t, 0))} t de CO2 déjà comptées` : ''}</dd>
            <dt>Briques en stock</dt><dd>{t.bricks}</dd>
            <dt>Cartes en main</dt><dd>{t.hand.length}</dd>
            <dt>Contrats de l'année</dt><dd>{t.contracts.length ? t.contracts.map(c => `${c.name} (${c.bricks} briques${c.cap != null ? `, plafond ${fmt(c.cap)} t` : ''})`).join(' · ') : 'aucun'}</dd>
          </dl>
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Votre score, poste par poste</h3>
          <p className="muted" style={{ margin: 0 }}>Trésorerie + moitié du prix des usines − CO2 cumulé × prix du carbone ({pv.co2Price} €/t) − dette.</p>
          <ScoreBars cash={view.score.cash} factories={view.score.factories} carbon={view.score.carbon} debt={view.score.debt} total={view.score.total} />
        </div>
      </div>

      <div className="card stack">
        <div className="row between"><h3 style={{ margin: 0 }}>{pv.finished ? 'Dernière année' : `Année ${pv.year}, jusqu'ici`}</h3><small className="muted">+{keur(curIn)} reçus · {keur(curOut)} dépensés</small></div>
        <FlowBars flows={pv.finished && last?.flows ? last.flows : cur} />
      </div>

      <div className="grid dash">
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Trésorerie en fin d'année</h3>
          <Lines unit="k€" series={[{ name: t.name, color: INK, values: [PARAMS.startCash, ...hist.map(h => h.cash)] }]} labels={['Départ', ...hist.map(h => yearLabel(h.round))]} fmtV={keur} />
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Résultat de chaque année</h3>
          <NetBars cols={cols.map(c => ({ label: c.label, value: sum(c.flows) }))} />
        </div>
      </div>

      <div className="grid dash">
        <div className="card stack">
          <h3 style={{ margin: 0 }}>D'où vient votre CO2</h3>
          <Co2Bars cols={cols} />
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ratio carbone (t de CO2 par brique)</h3>
          {hist.some(h => h.ratio != null)
            ? <Lines unit="t/brique" series={[{ name: 'Ratio', color: INK, values: hist.map(h => h.ratio ?? NaN) }]} labels={hist.map(h => yearLabel(h.round))} fmtV={v => `${fmt(v, 2)} t`} refLines={capped.map(c => ({ v: c.cap!, label: `plafond ${c.name}` }))} />
            : <p className="muted">Le ratio apparaîtra après la première production.</p>}
          <small className="muted">CO2 de l'année (usines + argile achetée + cartes) divisé par les briques produites.</small>
        </div>
      </div>

      <BrickCard view={view} pv={pv} />

      <div className="card stack">
        <h3 style={{ margin: 0 }}>CO2 cumulé : vous et les autres</h3>
        <Lines unit="t" series={pv.teams.map(x => ({ name: x.name, color: x.color, values: [0, ...x.history.map(h => h.co2Total)], strong: x.id === t.id }))} labels={['Départ', ...hist.map(h => yearLabel(h.round))]} fmtV={tonnes} legend />
        <small className="muted">Le carbone est public. La trésorerie des autres reste secrète.</small>
      </div>

      <div className="card stack">
        <h3 style={{ margin: 0 }}>Compte de l'entreprise, année par année</h3>
        <div className="scroll">
          <table className="dash-table">
            <thead><tr><th>Poste</th>{cols.map(c => <th key={c.label} className="num">{c.label}</th>)}</tr></thead>
            <tbody>
              {FLOW_KEYS.map(k => (
                <tr key={k}><td>{FLOW_LABEL[k]}</td>{cols.map(c => <td key={c.label} className="num">{c.flows ? signed(c.flows[k]) : '—'}</td>)}</tr>
              ))}
              <tr><td><b>Résultat</b></td>{cols.map(c => { const v = sum(c.flows); return <td key={c.label} className="num"><b>{v == null ? '—' : signed(v)}</b></td> })}</tr>
              <tr><td>Trésorerie en fin d'année</td>{cols.map((c, i) => <td key={c.label} className="num">{c.current ? keur(t.cash) : hist[i] ? keur(hist[i].cash) : '—'}</td>)}</tr>
              {CO2_KEYS.map(k => (
                <tr key={k}><td>CO2 · {k === 'usines' ? 'usines' : k === 'argile' ? 'argile achetée' : k === 'cartes' ? 'cartes' : 'corrections'}</td>{cols.map(c => <td key={c.label} className="num">{c.co2 ? tonnes(c.co2[k]) : '—'}</td>)}</tr>
              ))}
              <tr><td>Briques produites</td>{cols.map((c, i) => <td key={c.label} className="num">{c.current ? t.produced : hist[i]?.bricks ?? '—'}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

const signed = (v: number) => (Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : '−'}${keur(Math.abs(v))}`)

function Tip({ text, x, y, W = 600 }: { text: string; x: number; y: number; W?: number }) {
  const w = Math.max(60, text.length * 7 + 16)
  const left = Math.min(Math.max(x - w / 2, 2), W - w - 2)
  return (
    <g pointerEvents="none">
      <rect x={left} y={Math.max(2, y - 34)} width={w} height={24} rx={6} fill={INK} />
      <text x={left + w / 2} y={Math.max(2, y - 34) + 16} fontSize="12" textAnchor="middle" fill="#fff">{text}</text>
    </g>
  )
}

/** Barres horizontales signées : recettes à droite (vert), dépenses à gauche (brique). */
function FlowBars({ flows }: { flows: Flows }) {
  const rows = FLOW_KEYS.filter(k => Math.abs(flows[k]) > 0.005)
  if (!rows.length) return <p className="muted" style={{ margin: 0 }}>Aucun mouvement pour l'instant.</p>
  const max = Math.max(1, ...rows.map(k => Math.abs(flows[k])))
  return (
    <div className="flows">
      {rows.map(k => {
        const v = flows[k], w = `${(Math.abs(v) / max) * 50}%`
        return (
          <div className="flow" key={k} title={`${FLOW_LABEL[k]} : ${signed(v)}`}>
            <span>{FLOW_LABEL[k]}</span>
            <div className="flow-track">
              <i style={v < 0 ? { right: '50%', width: w, background: BAD } : { left: '50%', width: w, background: GOOD }} />
            </div>
            <b className="num">{signed(v)}</b>
          </div>
        )
      })}
    </div>
  )
}

function ScoreBars({ cash, factories, carbon, debt, total }: { cash: number; factories: number; carbon: number; debt: number; total: number }) {
  return <FlowBarsRaw rows={[['Trésorerie', cash], ['Usines (moitié du prix)', factories], ['Carbone', -carbon], ...(debt ? [['Dette', -debt] as [string, number]] : []), ['Score', total]]} />
}
function FlowBarsRaw({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r[1])))
  return (
    <div className="flows">
      {rows.map(([label, v]) => (
        <div className="flow" key={label}>
          <span>{label}</span>
          <div className="flow-track"><i style={v < 0 ? { right: '50%', width: `${(-v / max) * 50}%`, background: BAD } : { left: '50%', width: `${(v / max) * 50}%`, background: label === 'Score' ? INK : GOOD }} /></div>
          <b className="num">{signed(v)}</b>
        </div>
      ))}
    </div>
  )
}

/** Résultat net par année (une barre par année, vert si positif, brique si négatif). */
function NetBars({ cols }: { cols: { label: string; value: number | null }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const vals = cols.map(c => c.value ?? 0)
  const max = Math.max(1, ...vals), min = Math.min(0, ...vals)
  const [ref, W] = useWidth()
  const H = 200, P = 34, bw = Math.max(10, Math.min(56, (W - P * 2) / Math.max(1, cols.length) - 12))
  const y = (v: number) => 16 + ((max - v) / (max - min || 1)) * (H - 48)
  const x = (i: number) => P + ((i + 0.5) * (W - P * 2)) / Math.max(1, cols.length)
  return (
    <div ref={ref}><svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Résultat net par année">
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke={MUTED} />
      <text x={4} y={y(0) + 4} fontSize="12" fill={MUTED}>0</text>
      {cols.map((c, i) => {
        const v = c.value ?? 0
        const top = Math.min(y(v), y(0)), h = Math.max(1, Math.abs(y(v) - y(0)))
        return (
          <g key={c.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect x={x(i) - bw / 2 - 8} y={8} width={bw + 16} height={H - 36} fill="transparent" />
            <rect x={x(i) - bw / 2} y={top} width={bw} height={h} rx={4} fill={v < 0 ? BAD : GOOD} opacity={c.label.includes('cours') ? 0.55 : 1} />
            <text x={x(i)} y={H - 8} fontSize="12" textAnchor="middle" fill={MUTED}>{shortL(c.label, W)}</text>
          </g>
        )
      })}
      {hover != null && <Tip W={W} x={x(hover)} y={y(Math.max(0, vals[hover]))} text={`${cols[hover].label} : ${cols[hover].value == null ? '—' : signed(vals[hover])}`} />}
    </svg></div>
  )
}

/** CO2 de chaque année, empilé par origine. */
function Co2Bars({ cols }: { cols: Col[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const tot = (c: Col) => (c.co2 ? CO2_GROUPS.reduce((a, g) => a + g.of(c.co2!), 0) : 0)
  const max = Math.max(1, ...cols.map(tot))
  const [ref, W] = useWidth()
  const H = 200, P = 34, bw = Math.max(10, Math.min(56, (W - P * 2) / Math.max(1, cols.length) - 12))
  const y = (v: number) => H - 28 - (v / max) * (H - 48)
  const x = (i: number) => P + ((i + 0.5) * (W - P * 2)) / Math.max(1, cols.length)
  return (
    <div className="stack" style={{ gap: 6 }} ref={ref}>
      <div className="legend">{CO2_GROUPS.map(g => <span key={g.key}><i style={{ background: g.color }} />{g.label}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="CO2 par année et par origine">
        <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke={GRID} />
        <text x={4} y={y(max) + 4} fontSize="12" fill={MUTED}>{fmt(max, 0)} t</text>
        {cols.map((c, i) => {
          let acc = 0
          return (
            <g key={c.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} opacity={c.current ? 0.6 : 1}>
              <rect x={x(i) - bw / 2 - 8} y={8} width={bw + 16} height={H - 36} fill="transparent" />
              {c.co2 && CO2_GROUPS.map(g => {
                const v = g.of(c.co2!)
                if (v <= 0) return null
                const y1 = y(acc + v), y0 = y(acc); acc += v
                // 2 px d'espace entre les segments
                return <rect key={g.key} x={x(i) - bw / 2} y={y1} width={bw} height={Math.max(1, y0 - y1 - 2)} rx={3} fill={g.color} />
              })}
              <text x={x(i)} y={H - 8} fontSize="12" textAnchor="middle" fill={MUTED}>{shortL(c.label, W)}</text>
            </g>
          )
        })}
        {hover != null && cols[hover].co2 && <Tip W={W} x={x(hover)} y={y(tot(cols[hover]))} text={`${cols[hover].label} : ${CO2_GROUPS.map(g => `${g.label.split(' ')[0]} ${fmt(g.of(cols[hover].co2!))}`).join(' · ')} t`} />}
      </svg>
      <small className="muted">* année en cours, pas encore ajoutée à la piste carbone.</small>
    </div>
  )
}

/** Courbes avec repère vertical et infobulle au survol. */
function Lines({ series, labels, unit, fmtV, legend, refLines = [] }: {
  series: { name: string; color: string; values: number[]; strong?: boolean }[]; labels: string[]; unit: string
  fmtV: (v: number) => string; legend?: boolean; refLines?: { v: number; label: string }[]
}) {
  const [hover, setHover] = useState<number | null>(null)
  const [ref, W] = useWidth()
  const n = Math.max(1, labels.length)
  const all = [...series.flatMap(s => s.values).filter(Number.isFinite), ...refLines.map(r => r.v)]
  const max = Math.max(1e-9, ...all) * 1.1, min = Math.min(0, ...all)
  const H = 200, P = 44
  const x = (i: number) => P + (n === 1 ? (W - P * 2) / 2 : (i * (W - P * 2)) / (n - 1))
  const y = (v: number) => H - 28 - ((v - min) / (max - min || 1)) * (H - 48)
  return (
    <div className="stack" style={{ gap: 6 }} ref={ref}>
      {legend && <div className="legend">{series.map(s => <span key={s.name} style={{ fontWeight: s.strong ? 800 : 500 }}><i style={{ background: s.color }} />{s.name}{s.strong ? ' (vous)' : ''}</span>)}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Évolution par année (${unit})`} onMouseLeave={() => setHover(null)}>
        <line x1={P} x2={W - P} y1={y(min)} y2={y(min)} stroke={GRID} />
        <text x={4} y={y(max / 1.1) + 4} fontSize="12" fill={MUTED}>{fmtV(max / 1.1)}</text>
        {refLines.map(r => (
          <g key={r.label}>
            <line x1={P} x2={W - P} y1={y(r.v)} y2={y(r.v)} stroke={BAD} strokeDasharray="5 4" />
            <text x={W - P} y={y(r.v) - 4} fontSize="11" textAnchor="end" fill={BAD}>{r.label} : {fmtV(r.v)}</text>
          </g>
        ))}
        {labels.map((l, i) => <text key={i} x={x(i)} y={H - 8} fontSize="12" textAnchor="middle" fill={MUTED}>{shortL(l, W)}</text>)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={10} y2={H - 28} stroke={GRID} strokeWidth={2} />}
        {series.map(s => {
          const pts = s.values.map((v, i) => [x(i), y(v), v] as const).filter(p => Number.isFinite(p[2]))
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={s.color} strokeWidth={s.strong === false ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" opacity={legend && !s.strong ? 0.75 : 1} points={pts.map(p => `${p[0]},${p[1]}`).join(' ')} />
              {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={4} fill={s.color} stroke="#fffdf8" strokeWidth={2} />)}
            </g>
          )
        })}
        {labels.map((_, i) => <rect key={i} x={x(i) - (W - P * 2) / n / 2} y={0} width={(W - P * 2) / n} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        {hover != null && <Tip W={W} x={x(hover)} y={40} text={`${labels[hover]} : ${series.filter(s => Number.isFinite(s.values[hover])).map(s => (series.length > 1 ? `${s.name.split(' ').pop()} ${fmtV(s.values[hover])}` : fmtV(s.values[hover]))).join(' · ') || '—'}`} />}
      </svg>
    </div>
  )
}

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)} %`)
const kOrDash = (v: number | null) => (v == null ? '—' : keur(Math.round(v * 100) / 100))

/** Argile achetée, briques produites et vendues, coût de revient et marge par brique. */
function BrickCard({ view, pv }: { view: TeamView; pv: PublicView }) {
  const t = view.team
  const hist = t.history
  const inProgress = !pv.finished && hist[hist.length - 1]?.round !== pv.round
  const curRec: RoundRecord | null = inProgress ? {
    round: pv.round, cash: t.cash, co2Round: 0, co2Total: 0, bricks: t.produced, ratio: t.ratio, income: 0, penalties: 0, market: 0,
    flows: t.year?.flows ?? emptyFlows(), clayIn: t.year?.clayIn ?? 0,
    soldContract: t.deliveries.reduce((a, d) => a + d.delivered, 0), soldMarket: t.plan.sold ?? 0, bricksStock: t.bricks,
  } : null
  const rows = [...hist, ...(curRec ? [curRec] : [])]
  const tot = brickTotals(hist)
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Vos briques</h3>
      <div className="stats">
        <div className="stat"><span>Argile achetée</span><b>{tot.clayIn}</b></div>
        <div className="stat"><span>Briques produites</span><b>{tot.bricks}</b></div>
        <div className="stat"><span>Vendues (contrats · marché)</span><b>{tot.soldContract} · {tot.soldMarket}</b></div>
        <div className="stat"><span>Marge par brique</span><b>{kOrDash(tot.margin)}</b></div>
        <div className="stat"><span>Taux de marge</span><b>{pct(tot.rate)}</b></div>
      </div>
      <div className="scroll">
        <table className="dash-table">
          <thead><tr><th>Année</th><th className="num">Argile achetée</th><th className="num">Produites</th><th className="num">Contrats</th><th className="num">Marché</th><th className="num">En stock</th><th className="num">Coût de revient</th><th className="num">Prix moyen</th><th className="num">Marge / brique</th><th className="num">Taux</th></tr></thead>
          <tbody>
            {rows.map(r => {
              const b = brickStats(r)
              return (
                <tr key={r.round}>
                  <td>{yearLabel(r.round)}{curRec === r ? ' (en cours)' : ''}</td>
                  <td className="num">{r.clayIn ?? '—'}</td><td className="num">{r.bricks}</td>
                  <td className="num">{r.soldContract ?? '—'}</td><td className="num">{r.soldMarket ?? '—'}</td><td className="num">{r.bricksStock ?? '—'}</td>
                  <td className="num">{kOrDash(b.unitCost)}</td><td className="num">{kOrDash(b.unitPrice)}</td>
                  <td className="num"><b>{kOrDash(b.margin)}</b></td><td className="num">{pct(b.rate)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <small className="muted">Coût de revient : argile achetée et fonctionnement des usines, divisés par les briques produites. Prix moyen : contrats et marché, divisés par les briques vendues. Hors achats d'usines, pénalités et carbone.</small>
    </div>
  )
}
