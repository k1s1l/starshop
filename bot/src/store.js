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
      CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,            -- expense | income
        amount INTEGER NOT NULL,       -- kopiykas
        category TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS leads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        contact TEXT NOT NULL,
        subscribers TEXT NOT NULL DEFAULT '',
        stars TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'new', -- new | talking | deal | declined
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Columns added after the first version (ignored if they already exist).
    for (const sql of ['ALTER TABLE orders ADD COLUMN cost INTEGER', 'ALTER TABLE orders ADD COLUMN done_at INTEGER', 'ALTER TABLE orders ADD COLUMN receipt TEXT']) {
      try {
        this.db.exec(sql);
      } catch {
        /* already there */
      }
    }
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

  setReceipt(id, file) {
    this.db.prepare('UPDATE orders SET receipt = ? WHERE id = ?').run(file, id);
  }

  /** Marks the order done and remembers what it cost (kopiykas). */
  finish(id, cost) {
    const now = Date.now();
    const r = this.db.prepare("UPDATE orders SET status = 'done', done_at = ?, cost = ?, updated_at = ? WHERE id = ? AND status = 'paid'").run(now, cost, now, id);
    return r.changes ? this.get(id) : null;
  }

  setCost(id, cost) {
    this.db.prepare('UPDATE orders SET cost = ? WHERE id = ?').run(cost, id);
    return this.get(id);
  }

  orders({ status, limit = 100 } = {}) {
    if (status === 'open') return this.db.prepare("SELECT * FROM orders WHERE status IN ('claimed', 'paid') ORDER BY id DESC LIMIT ?").all(limit);
    if (status) return this.db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit);
    return this.db.prepare("SELECT * FROM orders WHERE status != 'new' OR created_at > ? ORDER BY id DESC LIMIT ?").all(Date.now() - 2 * 864e5, limit);
  }

  /** Money since a moment (ms). Revenue/cost count done orders by the time they were done. */
  summary(since = 0) {
    const sales = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS revenue, COALESCE(SUM(cost), 0) AS cost, SUM(cost IS NULL) AS nocost, COALESCE(SUM(CASE WHEN kind = 'stars' THEN amount END), 0) AS stars FROM orders WHERE status = 'done' AND done_at >= ?").get(since);
    const e = this.db.prepare("SELECT COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expenses, COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income FROM entries WHERE at >= ?").get(since);
    const counts = Object.fromEntries(this.db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all().map((r) => [r.status, r.n]));
    const newLeads = this.db.prepare("SELECT COUNT(*) AS n FROM leads WHERE status = 'new'").get().n;
    const revenue = sales.revenue * 100; // kopiykas
    const profit = revenue - sales.cost;
    return {
      orders: sales.n, stars: sales.stars, noCost: sales.nocost ?? 0,
      revenue, cost: sales.cost, profit,
      income: e.income, expenses: e.expenses,
      net: profit + e.income - e.expenses,
      waiting: { check: counts.claimed ?? 0, send: counts.paid ?? 0 },
      newLeads,
    };
  }

  addEntry({ type, amount, category, note, at }) {
    const r = this.db.prepare('INSERT INTO entries (type, amount, category, note, at) VALUES (?, ?, ?, ?, ?)').run(type, amount, category, note ?? '', at ?? Date.now());
    return this.db.prepare('SELECT * FROM entries WHERE id = ?').get(Number(r.lastInsertRowid));
  }

  entries(limit = 200) {
    return this.db.prepare('SELECT * FROM entries ORDER BY at DESC, id DESC LIMIT ?').all(limit);
  }

  deleteEntry(id) {
    return this.db.prepare('DELETE FROM entries WHERE id = ?').run(id).changes > 0;
  }

  addLead({ channel, contact, subscribers, stars, note }) {
    const r = this.db.prepare('INSERT INTO leads (channel, contact, subscribers, stars, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(channel, contact, subscribers ?? '', stars ?? '', note ?? '', Date.now());
    return this.db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(r.lastInsertRowid));
  }

  leads(limit = 200) {
    return this.db.prepare("SELECT * FROM leads ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'talking' THEN 1 ELSE 2 END, id DESC LIMIT ?").all(limit);
  }

  setLeadStatus(id, status) {
    this.db.prepare('UPDATE leads SET status = ? WHERE id = ?').run(status, id);
    return this.db.prepare('SELECT * FROM leads WHERE id = ?').get(id) ?? null;
  }

  getSetting(key, fallback) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  }

  setSetting(key, value) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }

  close() {
    this.db.close();
  }
}
