'use strict';

// 演示账号（密码统一 b18demo，README 写明）—— 仅演示用，不是真实账号体系。
// v1.7：管理系统只保留独立员工账号（sales / manager / admin）；客户系统是免登录的共用「访客」，
// 在 users 表里占一行 role = 'customer'、username = 'guest' 且密码不可校验的账号，不能登录。
const crypto = require('node:crypto');
const { hashPassword } = require('./auth');

const DEMO_PASSWORD = 'b18demo';
const USERS = [
  { username: 'sales', role: 'sales', name: '李顾问' },
  { username: 'manager', role: 'manager', name: '张工' },
  { username: 'admin', role: 'admin', name: '管理员' }
];
const GUEST = { username: 'guest', role: 'customer', name: '访客' };

// v1.6 旧库里 role = 'customer' 的那行（customer / 王女士）直接改造成共用访客：id 不动，名下订单原样保留。
// 多出来的客户账号先把订单并给访客再删；旧事件里的 actor 改成 guest。旧客户会话全部清掉。
function ensureGuest(db, now) {
  const LOCKED = '!locked';
  const rows = db.prepare("SELECT id, username FROM users WHERE role = 'customer' ORDER BY id").all();
  let guestId;
  if (!rows.length) {
    const info = db.prepare('INSERT INTO users(username, password_hash, salt, role, name, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(GUEST.username, LOCKED, crypto.randomBytes(8).toString('hex'), 'customer', GUEST.name, now);
    guestId = Number(info.lastInsertRowid);
  } else {
    guestId = rows[0].id;
    rows.slice(1).forEach((r) => {
      db.prepare('UPDATE orders SET owner_id = ? WHERE owner_id = ?').run(guestId, r.id);
      db.prepare('UPDATE events SET actor = ? WHERE actor = ?').run(GUEST.username, r.username);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(r.id);
    });
    db.prepare('UPDATE users SET username = ?, name = ?, password_hash = ?, salt = ? WHERE id = ?').run(GUEST.username, GUEST.name, LOCKED, crypto.randomBytes(8).toString('hex'), guestId);
    db.prepare('UPDATE events SET actor = ? WHERE actor = ?').run(GUEST.username, rows[0].username);
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(guestId);
  return guestId;
}

function seed(db) {
  const now = Date.now();
  const find = db.prepare('SELECT id FROM users WHERE username = ?');
  const insert = db.prepare('INSERT INTO users(username, password_hash, salt, role, name, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  USERS.forEach((u) => {
    if (find.get(u.username)) return;
    const salt = crypto.randomBytes(8).toString('hex');
    insert.run(u.username, hashPassword(salt, DEMO_PASSWORD), salt, u.role, u.name, now);
  });
  const guestId = ensureGuest(db, now);
  // 共用访客预置一张空订单（未下单时 code 为 null）
  const has = db.prepare('SELECT id FROM orders WHERE owner_id = ?').get(guestId);
  if (!has) db.prepare('INSERT INTO orders(code, owner_id, storage_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(null, guestId, '{}', now, now);
  return USERS.map((u) => Object.assign({ password: DEMO_PASSWORD }, u));
}

module.exports = { DEMO_PASSWORD, USERS, GUEST, seed };
