'use strict';

// 会话：sha256(salt + ':' + 密码) 校验；登录后下发 b18_sid Cookie（HttpOnly / SameSite=Lax / 7 天）。
const crypto = require('node:crypto');

const COOKIE = 'b18_sid';
const TTL = 7 * 24 * 3600 * 1000;
// v1.7：会话只发给管理系统里的独立员工账号；客户系统的共用访客免登录，不走这里。
const STAFF_ROLES = ['sales', 'manager', 'admin'];

function hashPassword(salt, password) {
  return crypto.createHash('sha256').update(String(salt) + ':' + String(password)).digest('hex');
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

function login(db, username, password) {
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!row) return null;
  if (STAFF_ROLES.indexOf(row.role) < 0) return null;
  if (hashPassword(row.salt, password) !== row.password_hash) return null;
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions(token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(token, row.id, now, now + TTL);
  return { token, user: { id: row.id, username: row.username, role: row.role, name: row.name } };
}

function userByToken(db, token) {
  if (!token) return null;
  const row = db.prepare('SELECT u.id, u.username, u.role, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(String(token));
  if (!row) return null;
  if (Number(row.expires_at) < Date.now() || STAFF_ROLES.indexOf(row.role) < 0) { db.prepare('DELETE FROM sessions WHERE token = ?').run(String(token)); return null; }
  return { id: row.id, username: row.username, role: row.role, name: row.name };
}

function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(String(token));
}

function cookieHeader(token) {
  return COOKIE + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + Math.floor(TTL / 1000);
}

function clearCookieHeader() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

module.exports = { COOKIE, STAFF_ROLES, hashPassword, parseCookies, login, userByToken, logout, cookieHeader, clearCookieHeader };
