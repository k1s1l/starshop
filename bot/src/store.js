import { DatabaseSync } from 'node:sqlite';

export const OPEN = ['new', 'claimed', 'paid'];

export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        buyer TEXT,
        kind TEXT NOT NULL,
        amount INTEGER NOT NULL,
        recipient TEXT NOT NULL,
        price INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        admin_msgs TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, status);
      CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
    `);
  }

  create({ userId, buyer, kind, amount, recipient, price }) {
    const now = Date.now();
    for (let i = 0; i < 20; i++) {
      const code = 'S' + String(Math.floor(10000 + Math.random() * 90000));
      try {
        const r = this.db
          .prepare('INSERT INTO orders (code, user_id, buyer, kind, amount, recipient, price, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(code, userId, buyer ?? null, kind, amount, recipient, price, now, now);
        return this.get(Number(r.lastInsertRowid));
      } catch (e) {
        if (!String(e.message).includes('UNIQUE')) throw e;
      }
    }
    throw new Error('no free order code');
  }

  get(id) {
    return this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id) ?? null;
  }

  /** Moves an order only from one of the expected statuses; returns the updated order or null. */
  move(id, from, to) {
    const marks = from.map(() => '?').join(', ');
    const r = this.db.prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status IN (${marks})`).run(to, Date.now(), id, ...from);
    return r.changes ? this.get(id) : null;
  }

  setAdminMessages(id, list) {
    this.db.prepare('UPDATE orders SET admin_msgs = ? WHERE id = ?').run(JSON.stringify(list), id);
  }

  openCount(userId) {
    return this.db.prepare("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN ('new', 'claimed')").get(userId).n;
  }

  byUser(userId, limit = 5) {
    return this.db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit);
  }

  /** What the admin still has to do: payments to check, then stars to send. */
  todo() {
    return this.db.prepare("SELECT * FROM orders WHERE status IN ('claimed', 'paid') ORDER BY CASE status WHEN 'claimed' THEN 0 ELSE 1 END, id").all();
  }

  close() {
    this.db.close();
  }
}
