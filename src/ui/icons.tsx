// Pictos du jeu, dessinés en SVG pour rester nets à toutes les tailles.
// Chaque ressource a le sien, comme dans un jeu de gestion : argile, brique, usine, argent, CO2, carte.

type P = { size?: number; title?: string; className?: string }
const svg = (size: number, title: string | undefined, className: string | undefined, children: React.ReactNode, vb = '0 0 24 24') => (
  <svg width={size} height={size} viewBox={vb} className={`ico ${className ?? ''}`} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
    {title && <title>{title}</title>}
    {children}
  </svg>
)

/** Motte d'argile */
export const Clay = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <path d="M3.5 16.5c-.8-3 1.2-6.6 4.6-7.6 1-2.6 4.8-3.6 7-1.6 2.9-.2 5.4 2.4 5.2 5.6.9 1.7.2 4.3-2.1 4.8-3.6.9-10.5 1-13.2.4-.8-.2-1.3-.8-1.5-1.6z" fill="#a8774e" stroke="#7a5233" strokeWidth="1.2" strokeLinejoin="round" />
  <path d="M8 12.5c1.2-.8 2.6-.9 3.8-.4M13.5 10.3c1-.5 2.1-.4 3 .2" fill="none" stroke="#c99a70" strokeWidth="1.3" strokeLinecap="round" />
</>)

/** Brique */
export const Brick = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <path d="M3 9l5-3h13l-5 3z" fill="#d0704a" stroke="#8e3d20" strokeWidth="1.1" strokeLinejoin="round" />
  <path d="M16 9l5-3v8l-5 3z" fill="#9c4526" stroke="#8e3d20" strokeWidth="1.1" strokeLinejoin="round" />
  <rect x="3" y="9" width="13" height="8" fill="#b4532f" stroke="#8e3d20" strokeWidth="1.1" strokeLinejoin="round" />
  <circle cx="7.2" cy="13" r="1.1" fill="#8e3d20" /><circle cx="11.8" cy="13" r="1.1" fill="#8e3d20" />
</>)

/** Usine (gaz : grise avec flamme ; électrique : verte avec éclair) */
export const Factory = ({ size = 22, title, className, type = 'gaz' }: P & { type?: 'gaz' | 'elec' }) => svg(size, title ?? (type === 'gaz' ? 'Usine à gaz' : 'Usine électrique'), className, <>
  <path d="M2.5 21V11l5 3V11l5 3V11l5 3V5h4v16z" fill={type === 'gaz' ? '#5b5a62' : '#4f8f32'} stroke={type === 'gaz' ? '#3a3940' : '#3a6e23'} strokeWidth="1.1" strokeLinejoin="round" />
  {type === 'gaz'
    ? <path d="M19.3 1.8c1.4 1.3 1.6 2.6.3 3.6-.7-.5-1.2-1.2-.9-2-.6.4-.8 1-.6 1.7-.9-.9-.5-2.4 1.2-3.3z" fill="#e0912c" />
    : <path d="M11 15.5l-2.2 3.3h2l-.7 2.5 2.8-3.7h-2l.9-2.1z" fill="#f4d23c" />}
  <rect x="5" y="17" width="2" height="2" fill="#fffdf8" opacity=".75" /><rect x="10" y="17" width="2" height="2" fill="#fffdf8" opacity=".75" /><rect x="15" y="17" width="2" height="2" fill="#fffdf8" opacity=".75" />
</>)

/** Billet */
export const Money = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <rect x="2" y="6" width="20" height="12" rx="2" fill="#7fb069" stroke="#3a6e23" strokeWidth="1.2" />
  <circle cx="12" cy="12" r="3" fill="none" stroke="#3a6e23" strokeWidth="1.3" />
  <path d="M5 9v6M19 9v6" stroke="#3a6e23" strokeWidth="1.2" strokeLinecap="round" />
</>)

/** Petit nuage de CO2 */
export const Cloud = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <path d="M6.5 18.5a4 4 0 01-.4-8 5.5 5.5 0 0110.6-1.2 3.8 3.8 0 01.8 7.5c-.3 1-1 1.7-2.1 1.7z" fill="#a7a7ad" stroke="#6e6e75" strokeWidth="1.2" strokeLinejoin="round" />
  <text x="11.6" y="15.6" fontSize="5.4" fontWeight="800" textAnchor="middle" fill="#fff" fontFamily="system-ui, sans-serif">CO2</text>
</>)

/** Dos de carte */
export const CardIco = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <rect x="5" y="3" width="13" height="18" rx="2" fill="#3a3940" stroke="#2b2a2f" strokeWidth="1.1" transform="rotate(-8 12 12)" />
  <rect x="7" y="3" width="13" height="18" rx="2" fill="#fbf5ea" stroke="#3a3940" strokeWidth="1.1" />
  <circle cx="13.5" cy="12" r="3" fill="#b4532f" />
</>)

/** Contrat */
export const Doc = ({ size = 20, title, className }: P) => svg(size, title, className, <>
  <path d="M6 2.5h8.5L19 7v14.5H6z" fill="#fffdf8" stroke="#3a3940" strokeWidth="1.2" strokeLinejoin="round" />
  <path d="M14.5 2.5V7H19M9 11h7M9 14h7M9 17h4" fill="none" stroke="#3a3940" strokeWidth="1.2" strokeLinecap="round" />
</>)

/** Flèche de transformation */
export const Arrow = ({ size = 16 }: { size?: number }) => svg(size, undefined, undefined, <path d="M3 12h15m-5-5l5 5-5 5" fill="none" stroke="#6e6a66" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />)

/** Une quantité, en chiffre et en pictos (jusqu'à `max` pictos, puis « +n »). */
export function Pile({ n, icon: Icon, max = 12, size = 18, label }: { n: number; icon: (p: P) => React.ReactElement; max?: number; size?: number; label: string }) {
  const shown = Math.min(n, max)
  return (
    <span className="pile" title={`${n} ${label}`} aria-label={`${n} ${label}`}>
      {Array.from({ length: shown }, (_, i) => <Icon key={i} size={size} />)}
      {n > max && <small>+{n - max}</small>}
    </span>
  )
}
