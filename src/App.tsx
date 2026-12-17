import { useEffect, useState } from 'react'
import Home from './ui/Home'
import Host from './ui/Host'
import Backstage from './ui/Backstage'
import Team from './ui/Team'

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => { setHash(location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return hash
}

export default function App() {
  const [, route, id, sub] = useHash().replace(/^#\/?/, '/').split('/')
  if (route === 'animer' && id && sub === 'coulisses') return <Backstage key={id} gameId={id} />
  if (route === 'animer' && id) return <Host key={id} gameId={id} />
  if (route === 'equipe' && id) return <Team key={id} teamId={id} />
  if (route === 'rejoindre' && id) return <Home code={id.toUpperCase()} />
  return <Home />
}
