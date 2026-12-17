import { createClient } from '@supabase/supabase-js'

// Clé « publishable » : faite pour être publique. La sécurité repose sur les
// fonctions de la base, qui vérifient le jeton secret de l'animateur ou de l'équipe.
const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://aryduqfnfprhuqioythx.supabase.co'
const key = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_HFlp4iYsNkZEifnrXpmzCg_LsESrm7M'

// worker : le battement de la connexion temps réel tourne dans un Web Worker, pour que la
// connexion tienne quand l'onglet est en arrière-plan (sinon le navigateur la laisse tomber).
export const supabase = createClient(url, key, { auth: { persistSession: false }, realtime: { worker: true } })

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export interface GameRow { id: string; code: string; name: string; status: 'lobby' | 'playing' | 'finished'; public_state: unknown; version: number }
export interface TeamRow { id: string; game_id: string; name: string; players: string[]; seat: number; color: string }

export async function fetchGame(id: string) {
  const { data, error } = await supabase.from('games').select('id,code,name,status,public_state,version').eq('id', id).single()
  if (error) throw new Error(error.message)
  return data as GameRow
}
export async function fetchGameByCode(code: string) {
  const { data, error } = await supabase.from('games').select('id,code,name,status,public_state,version').eq('code', code.trim().toUpperCase()).maybeSingle()
  if (error) throw new Error(error.message)
  return data as GameRow | null
}
export async function fetchTeams(gameId: string) {
  const { data, error } = await supabase.from('teams').select('id,game_id,name,players,seat,color').eq('game_id', gameId).order('seat')
  if (error) throw new Error(error.message)
  return (data ?? []) as TeamRow[]
}

/** Canal temps réel d'une partie : « state » quand l'animateur enregistre, « action » quand une équipe décide. */
export function gameChannel(gameId: string, on: (event: 'state' | 'action') => void) {
  const ch = supabase.channel(`game-${gameId}`, { config: { broadcast: { self: false } } })
  ch.on('broadcast', { event: 'state' }, () => on('state'))
  ch.on('broadcast', { event: 'action' }, () => on('action'))
  ch.subscribe()
  return {
    send: (event: 'state' | 'action') => ch.send({ type: 'broadcast', event, payload: {} }),
    close: () => { supabase.removeChannel(ch) },
  }
}
