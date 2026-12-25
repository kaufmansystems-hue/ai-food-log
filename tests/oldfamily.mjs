// A family from before Google sign-in, written straight into a test Worker's database the way the old app left it:
// PIN profiles, joined devices, the family code, shared foods and each person's diary. Made-up people only.
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto'

const sha = (t) => createHash('sha256').update(t).digest('hex')
const clean = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

export const OLD = {
  code: 'MAPLE-1234-RIVER',
  alex: { id: 'old-alex', name: 'Alex', pin: '1234', main: true },
  riley: { id: 'old-riley', name: 'Riley', pin: '5678' },
  drew: { id: 'old-drew', name: 'Drew', pin: '2468' },
  alexPhone: 'old-token-alex-phone',
  rileyPhone: 'old-token-riley-phone',
  removed: 'old-token-removed',
}

export function seedOldFamily(w, { records = true } = {}) {
  const db = w.db()
  const now = Date.now()
  db.prepare('INSERT OR REPLACE INTO family (id, code_hash, created_at, seq) VALUES (1, ?, ?, 100)').run(sha(clean(OLD.code)), now)
  for (const p of [OLD.alex, OLD.riley, OLD.drew]) {
    const salt = randomBytes(16).toString('hex')
    const hash = pbkdf2Sync(p.pin, salt, 10_000, 32, 'sha256').toString('hex')
    db.prepare('INSERT INTO profiles (id, name, pin_hash, pin_salt, is_main, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(p.id, p.name, hash, salt, p.main ? 1 : 0, now)
  }
  const dev = db.prepare('INSERT INTO devices (id, token_hash, name, is_main, removed, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
  dev.run('d-alex', sha(OLD.alexPhone), 'Alex phone', 1, 0, now, now)
  dev.run('d-riley', sha(OLD.rileyPhone), 'Riley phone', 0, 0, now, now)
  dev.run('d-gone', sha(OLD.removed), 'Old tablet', 0, 1, now, now)
  if (!records) return void db.close()
  const rec = db.prepare('INSERT INTO records (scope, kind, id, data, updated_at, updated_by, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
  let seq = 1
  rec.run('shared', 'foods', 'oats', JSON.stringify({ id: 'oats', name: 'Old oats', per100g: { calories: 380, protein: 13, carbs: 67, fat: 7 }, defaultServingGrams: 40, source: 'user' }), now - 5000, OLD.alex.id, seq++)
  rec.run(OLD.alex.id, 'entries', 'e-alex', JSON.stringify({ id: 'e-alex', date: '2026-11-20', meal: 'breakfast', name: 'Old oats', grams: 40, calories: 152, protein: 5, carbs: 27, fat: 3, createdAt: now - 5000 }), now - 5000, OLD.alex.id, seq++)
  rec.run(OLD.alex.id, 'settings', 'main', JSON.stringify({ id: 'main', calories: 2100, protein: 170, carbs: 200, fat: 70 }), now - 5000, OLD.alex.id, seq++)
  rec.run(OLD.riley.id, 'entries', 'e-riley', JSON.stringify({ id: 'e-riley', date: '2026-11-20', meal: 'lunch', name: 'Salad', grams: 200, calories: 180, protein: 6, carbs: 12, fat: 12, createdAt: now - 5000 }), now - 5000, OLD.riley.id, seq++)
  rec.run(OLD.riley.id, 'weights', 'w-riley', JSON.stringify({ id: 'w-riley', at: now - 5000, date: '2026-11-20', kg: 61 }), now - 5000, OLD.riley.id, seq++)
  db.close()
}
