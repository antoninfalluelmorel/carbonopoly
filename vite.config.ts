import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relative : le site fonctionne aussi dans un sous-dossier (GitHub Pages, Netlify…)
export default defineConfig({
  base: './',
  plugins: [react()],
})
