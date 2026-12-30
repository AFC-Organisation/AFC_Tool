import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { supabase, useAuth } from '../../context/Authcontext'

/**
 * Houdt niet-leden weg van de adminpagina's. Dit is enkel voor een duidelijke melding:
 * de echte beveiliging zit in de database (policy "AFC member gate" op elke tabel).
 */
export default function ProtectedRoute() {
  const { user, loading, logout } = useAuth()
  const userId = user?.id
  const [denied, setDenied] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase.rpc('is_afc_member').then(({ data, error }) => {
      if (!cancelled && !error && data === false) setDenied(userId)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  if (loading) return null // or a spinner

  if (!user) return <Navigate to="/login" replace />

  if (denied === user.id) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold text-[#041c3a]">Geen toegang</h1>
        <p className="max-w-md text-sm text-slate-500">
          {user.email} is geen AFC-account. Meld je aan met je @afcgent.be-account, of vraag een
          beheerder om toegang.
        </p>
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-lg bg-[#041c3a] px-4 py-2 text-sm font-medium text-white"
        >
          Afmelden
        </button>
      </main>
    )
  }

  return <Outlet />
}
