import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// The React plugin lets Vite transform JSX and update components during development.
export default defineConfig({
  plugins: [react()],
})
