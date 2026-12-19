import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { handleMailRequest } from './api/mail'

/** Lokale variant van de Vercel-functie /api/mail (zelfde handler). */
function mailApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'mail-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/mail')) {
          next()
          return
        }
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        const raw = Buffer.concat(chunks).toString('utf8')
        const auth = req.headers.authorization
        const origin = req.headers.origin
        const result = await handleMailRequest(
          {
            method: req.method,
            authorization: Array.isArray(auth) ? auth[0] : auth,
            origin: Array.isArray(origin) ? origin[0] : origin,
            body: raw,
          },
          env,
        )
        res.statusCode = result.status
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result.body))
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      react(),
      tailwindcss(),
      mailApiPlugin(env),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  }
})
