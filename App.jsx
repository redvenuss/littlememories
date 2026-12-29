import { useEffect } from 'react'
import { startDiary } from './diary.js'
import { createBackend } from './backend.js'

export default function App() {
  useEffect(() => {
    startDiary(createBackend())
  }, [])

  return (
    <>
      <header>
        <div className="wrap">
          <span className="brand">Little Memories</span>
          <nav className="main" aria-label="Main" />
          <button className="btn small" data-a="search">Search</button>
          <button className="btn small" data-a="settings">Settings</button>
        </div>
      </header>
      <main className="wrap">
        <div className="stack">
          <div className="skel" />
          <div className="skel" />
        </div>
      </main>
      <div id="toast" role="status" hidden />
    </>
  )
}
