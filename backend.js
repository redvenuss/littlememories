import { createClient } from '@supabase/supabase-js'

const URL_ = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = URL_ && KEY ? createClient(URL_, KEY) : null

const seed = {
  letters: [{
    id: 'seed-eleven-letters', title: 'Eleven Letters, One Riad', letterDate: '2026-07-27',
    collection: 'Keepsakes', coverId: '', content: '', isPinned: true, locked: false, starter: true,
    created_at: '2026-07-27T00:00:00.000Z',
  }],
}

const downloads = {
  async save({ filename, data }) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]))
    const a = Object.assign(document.createElement('a'), { href: url, download: filename })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}

// Turns load/write/remove into the small db interface diary.js uses.
function makeDb(store) {
  const split = (path) => path.split('/')
  return {
    doc: (path) => {
      const [coll, id] = split(path)
      return {
        set: (data) => store.write(coll, id, data),
        delete: () => store.remove(coll, id),
        onSnapshot: (next, fail) => {
          store.load(coll).then((rows) => {
            const row = rows.find((r) => r.id === id)
            next({ exists: !!row, data: () => row })
          }, fail)
        },
      }
    },
    collection: (coll) => ({
      onSnapshot: (next, fail) => {
        store.load(coll).then((rows) => next({ docs: rows.map((r) => ({ id: r.id, data: () => r })) }), fail)
      },
    }),
  }
}

const must = ({ data, error }) => {
  if (error) throw error
  return data
}

function supabaseBackend() {
  const bucket = () => supabase.storage.from('photos')
  const store = {
    async load(coll) {
      const rows = []
      for (let from = 0; ; from += 1000) {
        const page = must(await supabase.from('records').select('id,data').eq('coll', coll).order('id').range(from, from + 999))
        rows.push(...page.map((r) => ({ ...r.data, id: r.id })))
        if (page.length < 1000) return rows
      }
    },
    write: async (coll, id, data) => must(await supabase.from('records').upsert({ coll, id, data })),
    remove: async (coll, id) => must(await supabase.from('records').delete().match({ coll, id })),
  }
  return {
    async init() {
      must(await supabase.from('records').select('id').limit(1))
    },
    db: makeDb(store),
    assets: {
      async upload(blob) {
        const id = `${crypto.randomUUID()}.${blob.type.split('/')[1] || 'jpg'}`
        must(await bucket().upload(id, blob, { contentType: blob.type }))
        return { id, url: bucket().getPublicUrl(id).data.publicUrl }
      },
      url: (id) => bucket().getPublicUrl(id).data.publicUrl,
      delete: async (id) => must(await bucket().remove([id])),
    },
    downloads,
  }
}

// No Supabase settings: keep everything in this browser (IndexedDB).
function localBackend() {
  let idb
  const urls = new Map()
  const run = (name, mode, fn) =>
    new Promise((resolve, reject) => {
      const tx = idb.transaction(name, mode)
      const req = fn(tx.objectStore(name))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  const store = {
    async load(coll) {
      const all = await run('records', 'readonly', (s) => s.getAll())
      const rows = all.filter((r) => r.coll === coll).map((r) => r.data)
      return rows.length ? rows : seed[coll] || []
    },
    write: (coll, id, data) => run('records', 'readwrite', (s) => s.put({ key: `${coll}/${id}`, coll, data: { ...data, id } })),
    remove: (coll, id) => run('records', 'readwrite', (s) => s.delete(`${coll}/${id}`)),
  }
  return {
    notice: 'Saved in this browser only. Export a backup now and then.',
    async init() {
      idb = await new Promise((resolve, reject) => {
        const req = indexedDB.open('little-memories', 1)
        req.onupgradeneeded = () => {
          req.result.createObjectStore('records', { keyPath: 'key' })
          req.result.createObjectStore('photos')
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const keys = await run('photos', 'readonly', (s) => s.getAllKeys())
      for (const k of keys) urls.set(k, URL.createObjectURL(await run('photos', 'readonly', (s) => s.get(k))))
    },
    db: makeDb(store),
    assets: {
      async upload(blob) {
        const id = crypto.randomUUID()
        await run('photos', 'readwrite', (s) => s.put(blob, id))
        urls.set(id, URL.createObjectURL(blob))
        return { id, url: '' }
      },
      url: (id) => urls.get(id),
      async delete(id) {
        await run('photos', 'readwrite', (s) => s.delete(id))
        urls.delete(id)
      },
    },
    downloads,
  }
}

export const createBackend = () => (supabase ? supabaseBackend() : localBackend())
