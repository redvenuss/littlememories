import { useEffect, useState } from 'react'
import { supabase } from './backend.js'

// Optional login. Active only with Supabase and VITE_REQUIRE_LOGIN=true.
const required = supabase && import.meta.env.VITE_REQUIRE_LOGIN === 'true'

export default function Gate({ children }) {
  const [session, setSession] = useState(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!required) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!required || session) return children
  if (session === undefined) return null

  async function login(e) {
    e.preventDefault()
    const form = new FormData(e.target)
    const { error } = await supabase.auth.signInWithPassword({
      email: form.get('email'),
      password: form.get('password'),
    })
    setError(error ? 'Email or password does not match.' : '')
  }

  return (
    <main className="wrap">
      <form className="card stack" onSubmit={login}>
        <h1>Little Memories</h1>
        <label>Email<input name="email" type="email" required /></label>
        <label>Password<input name="password" type="password" required /></label>
        <button className="btn primary">Open diary</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  )
}
