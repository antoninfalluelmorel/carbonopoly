import { EVENTS, LAUNCH_EVENT, PHASES, REGULATIONS } from '../game/data'
export { PHASES }
export const regLabel = (id: string) => REGULATIONS.find(r => r.id === id) ?? { id, name: id, effect: '', reality: '' }
export const eventLabel = (id: string) => (id === LAUNCH_EVENT.id ? LAUNCH_EVENT : EVENTS.find(e => e.id === id)) ?? { id, name: id, nature: '', effect: '' }
