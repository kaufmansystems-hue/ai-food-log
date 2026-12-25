// Lets the older tests seed and read the new storage as if it were the single old database.
export const COMPAT = `(()=>{
const realOpen = IDBFactory.prototype.open
const HABITS = ['lastUsedAt','useCount','favorite','usualGrams','pendingGrams','pendingCount']
const DEVICE = ['workerUrl','appSecret','lastBackupAt','backupSnoozedAt']
const PROFILE = 'food-log-profile-test', SHARED = 'food-log-shared'
const bare = (v) => { if (!v) return v; const { updatedAt, updatedBy, shared, ...rest } = v; return rest }
const rq = () => ({ onsuccess: null, onerror: null })
const done = (r, result) => { r.result = result; r.onsuccess && r.onsuccess({ target: r }) }
const openReal = (name) => new Promise((res, rej) => { const q = realOpen.call(indexedDB, name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
const both = (a, b, cb) => { let x, y, n = 2; const go = () => { if (!--n) cb(x, y) }; a.onsuccess = () => { x = a.result; go() }; b.onsuccess = () => { y = b.result; go() } }
const mergeFood = (f, h) => { const m = { ...f }; if (h) for (const k of HABITS) if (h[k] !== undefined) m[k] = h[k]; return m }
function makeDb(sd, pd) {
  return {
    version: 20,
    objectStoreNames: ['entries', 'foods', 'meals', 'recipes', 'settings'],
    close() { sd.close(); pd.close() },
    transaction(names, mode = 'readonly') {
      const list = Array.isArray(names) ? names : [...(names.length !== undefined && typeof names !== 'string' ? names : [names])]
      const st = new Set(), pt = new Set()
      for (const n of list) {
        if (n === 'foods') { st.add('foods'); pt.add('habits') }
        else if (n === 'recipes') st.add('recipes')
        else if (n === 'settings') { pt.add('settings'); st.add('device') }
        else pt.add(n)
      }
      const parts = []
      if (st.size) parts.push(sd.transaction([...st], mode))
      if (pt.size) parts.push(pd.transaction([...pt], mode))
      const S = parts.find((x) => x.db === sd), P = parts.find((x) => x.db === pd)
      const t = { oncomplete: null, onerror: null, error: null }
      let left = parts.length
      for (const x of parts) { x.oncomplete = () => { if (!--left && t.oncomplete) t.oncomplete() }; x.onerror = () => { t.error = x.error; t.onerror && t.onerror() } }
      const need = (v) => { if (v.id === undefined) v.id = crypto.randomUUID(); return v }
      t.objectStore = (n) => {
        if (n === 'foods') {
          const fo = S.objectStore('foods'), ha = P.objectStore('habits')
          return {
            getAll() { const r = rq(); both(fo.getAll(), ha.getAll(), (a, b) => { const m = new Map(b.map((h) => [h.foodId, h])); done(r, [...a].sort((x, y) => (x.updatedAt ?? 0) - (y.updatedAt ?? 0)).map((f) => bare(mergeFood(f, m.get(f.id))))) }); return r },
            get(id) { const r = rq(); both(fo.get(id), ha.get(id), (a, b) => done(r, bare(a && mergeFood(a, b)))); return r },
            put(v) { const f = need({ ...v }); const h = { foodId: f.id }; let any = false; for (const k of HABITS) if (f[k] !== undefined) { h[k] = f[k]; delete f[k]; any = true } fo.put(f); if (any) ha.put(h); else ha.delete(f.id); return rq() },
            add(v) { return this.put(v) },
            delete(id) { fo.delete(id); ha.delete(id); return rq() },
            clear() { fo.clear(); ha.clear(); return rq() },
          }
        }
        if (n === 'settings') {
          const se = P.objectStore('settings'), de = S.objectStore('device')
          const read = (cb) => both(se.get('main'), de.get('main'), (own, dev) => { if (!own && !dev) return cb(undefined); const v = { ...bare(own), id: 'main' }; if (dev) for (const k of DEVICE) if (dev[k] !== undefined) v[k] = dev[k]; cb(v) })
          return {
            get() { const r = rq(); read((v) => done(r, v)); return r },
            getAll() { const r = rq(); read((v) => done(r, v ? [v] : [])); return r },
            put(v) { const own = { ...v }, dev = { id: 'main' }; for (const k of DEVICE) { if (own[k] !== undefined) dev[k] = own[k]; delete own[k] } const write = (db, store, tx, name, v) => { try { store.put(v) } catch { db.transaction(name, 'readwrite').objectStore(name).put(v) } }; write(pd, se, P, 'settings', own); write(sd, de, S, 'device', dev); return rq() },
            clear() { se.clear(); de.clear(); return rq() },
          }
        }
        const real = (n === 'recipes' ? S : P).objectStore(n)
        return { getAll() { const r = rq(); const g = real.getAll(); g.onsuccess = () => done(r, g.result.map(bare)); return r }, get(k) { const r = rq(); const g = real.get(k); g.onsuccess = () => done(r, bare(g.result)); return r }, put: (v) => real.put(need({ ...v })), add: (v) => real.put(need({ ...v })), delete: (k) => real.delete(k), clear: () => real.clear(), count: () => real.count() }
      }
      return t
    },
  }
}
IDBFactory.prototype.open = function (name, version) {
  if (name !== 'ai-food-log') return realOpen.call(this, name, version)
  const r = { onsuccess: null, onerror: null }
  Promise.all([openReal(SHARED), openReal(PROFILE)]).then(([sd, pd]) => done(r, makeDb(sd, pd)), (e) => { r.error = e; r.onerror && r.onerror() })
  return r
}
})();`
