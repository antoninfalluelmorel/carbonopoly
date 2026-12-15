// Jetons gardés dans le navigateur, pour revenir dans une partie après un rechargement.
export interface HostSession { kind: 'host'; gameId: string; code: string; name: string; token: string; at: number }
export interface TeamSession { kind: 'team'; gameId: string; teamId: string; code: string; name: string; token: string; at: number }
export type Saved = HostSession | TeamSession

const KEY = 'carbonopoly.sessions'

export function loadSessions(): Saved[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
export function saveSession(s: Saved) {
  const list = loadSessions().filter(x => !(x.kind === s.kind && (x.kind === 'host' ? x.gameId === s.gameId : (x as TeamSession).teamId === (s as TeamSession).teamId)))
  list.unshift(s)
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 12))) } catch { /* stockage indisponible */ }
}
export function forget(s: Saved) {
  const list = loadSessions().filter(x => x !== s && !(x.kind === s.kind && x.gameId === s.gameId && x.token === s.token))
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* */ }
}
export const hostSession = (gameId: string) => loadSessions().find((s): s is HostSession => s.kind === 'host' && s.gameId === gameId)
export const teamSession = (teamId: string) => loadSessions().find((s): s is TeamSession => s.kind === 'team' && s.teamId === teamId)
