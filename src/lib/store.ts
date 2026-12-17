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

// Robots ajoutés dans le salon (avant le lancement, ils ne vivent que dans ce navigateur ;
// une fois la partie lancée, ils font partie de l'état de la partie).
export interface LobbyBot { id: string; name: string; level: 'facile' | 'moyen' | 'expert' }
const botsKey = (gameId: string) => `carbonopoly.bots.${gameId}`
export function loadBots(gameId: string): LobbyBot[] {
  try { return JSON.parse(localStorage.getItem(botsKey(gameId)) ?? '[]') } catch { return [] }
}
export function saveBots(gameId: string, bots: LobbyBot[]) {
  try { localStorage.setItem(botsKey(gameId), JSON.stringify(bots)) } catch { /* stockage indisponible */ }
}

// Partie solo (contre des robots) : tout l'état est gardé dans ce navigateur.
export const SOLO_KEY = 'carbonopoly.solo'
export const hasSoloGame = () => { try { return !!JSON.parse(localStorage.getItem(SOLO_KEY) ?? 'null')?.teams } catch { return false } }
