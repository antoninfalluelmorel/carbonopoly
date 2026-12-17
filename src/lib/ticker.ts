// Minuterie qui continue de battre quand l'onglet est en arrière-plan.
// Les navigateurs ralentissent fortement setInterval dans un onglet caché (jusqu'à une fois par
// minute) ; un Web Worker n'est presque pas freiné. Repli sur setInterval si les workers manquent.
export function startTicker(ms: number, fn: () => void): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${Math.max(100, Math.round(ms))})`
    const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))
    const w = new Worker(url)
    w.onmessage = () => fn()
    return () => { w.terminate(); URL.revokeObjectURL(url) }
  } catch {
    const t = setInterval(fn, ms)
    return () => clearInterval(t)
  }
}
