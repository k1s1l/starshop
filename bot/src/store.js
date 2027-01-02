import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * Order statuses:
 *  new      created on the site, waiting for the receipt
 *  claimed  receipt uploaded, the admin checks the payment
 *  paid     payment confirmed, the admin sends the stars
 *  done     stars sent
 *  rejected payment not found (the buyer can upload a receipt again)
 */
export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        token TEXT NOT NULL,
        kind TEXT NOT NULL,
        amount INTEGER NOT NULL,
        recipient TEXT NOT NULL,
        price INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        receipts INTEGER NOT NULL DEFAULT 0,
        admin_msgs TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
    `);
  }

  create({ kind, amount, recipient, price }) {
    const now = Date.now();
    const token = randomBytes(16).toString('hex');
    for (let i = 0; i < 20; i++) {
      const code = 'S' + String(Math.floor(10000 + Math.random() * 90000));
      try {
        const r = this.db
          .prepare('INSERT INTO orders (code, token, kind, amount, recipient, price, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(code, token, kind, amount, recipient, price, now, now);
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

  byCode(code) {
    return this.db.prepare('SELECT * FROM orders WHERE code = ?').get(String(code).toUpperCase()) ?? null;
  }

  /** Moves an order only from one of the expected statuses; returns the updated order or null. */
  move(id, from, to) {
    const marks = from.map(() => '?').join(', ');
    const r = this.db.prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status IN (${marks})`).run(to, Date.now(), id, ...from);
    return r.changes ? this.get(id) : null;
  }

  /** Receipt accepted: the order goes to the admin. Allowed once per check, and again after "not found". */
  claim(id) {
    const r = this.db
      .prepare("UPDATE orders SET status = 'claimed', receipts = receipts + 1, updated_at = ? WHERE id = ? AND status IN ('new', 'rejected')")
      .run(Date.now(), id);
    return r.changes ? this.get(id) : null;
  }

  setAdminMessages(id, list) {
    this.db.prepare('UPDATE orders SET admin_msgs = ? WHERE id = ?').run(JSON.stringify(list), id);
  }

  /** What the admin still has to do: payments to check, then stars to send. */
  todo() {
    return this.db.prepare("SELECT * FROM orders WHERE status IN ('claimed', 'paid') ORDER BY CASE status WHEN 'claimed' THEN 0 ELSE 1 END, id").all();
  }

  close() {
    this.db.close();
  }
}
