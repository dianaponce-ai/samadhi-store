import { Router } from 'express';
import { all, get, run } from '../lib/db.js';
import { HttpError, digits } from '../lib/util.js';
import {
  checkPassword, setSession, clearSession, setCustomerSession, clearCustomerSession, registerCustomer,
  loginLimiter, staffFrom, customerFrom, requireCustomer, checkLength, hashPassword, linkLimiter, ROLES,
} from '../lib/auth.js';
import { publicOrder } from '../lib/orders.js';
import * as accounts from '../lib/accounts.js';
import { sendTemplate, savePromoChoice, isOptedOut } from '../lib/mail.js';

// Ingreso único desde la tienda: el equipo va al panel y las clientas a "Mi cuenta".
export const auth = Router();

auth.post('/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim();
  const password = String(req.body?.password || '');
  const staff = get('SELECT * FROM admin_users WHERE email = ?', email);
  if (staff && checkPassword(password, staff.password_hash)) {
    setSession(res, staff);
    return res.json({ type: 'staff', name: staff.name, role: staff.role, roleLabel: ROLES[staff.role], redirect: '/admin/' });
  }
  const c = get('SELECT * FROM customers WHERE email = ? AND password_hash IS NOT NULL', email);
  if (c && checkPassword(password, c.password_hash)) {
    setCustomerSession(res, c.id);
    return res.json({ type: 'customer', name: c.name });
  }
  throw new HttpError(401, 'El email o la contraseña no coinciden.');
});

auth.post('/register', loginLimiter, linkLimiter, (req, res) => {
  const b = req.body || {};
  const { id, pending } = registerCustomer({ name: b.name, email: b.email, password: b.password, phone: digits(b.phone), dni: digits(b.dni) });
  if (pending) {
    accounts.sendAccessLink('customer', pending).catch(() => {});
    return res.json({ type: 'activate', message: `Ya tenés una cuenta con ese email. Te mandamos un link a ${pending.email} para que elijas tu clave y entres.` });
  }
  savePromoChoice(id, b.promos);
  setCustomerSession(res, id);
  sendTemplate('account_welcome', String(b.email).toLowerCase().trim(), { name: String(b.name).trim(), links: { confirm: accounts.confirmLink(id) } }).catch(() => {});
  res.json({ type: 'customer', name: String(b.name).trim() });
});

// Olvidé mi contraseña o es la primera vez que entro: siempre responde lo mismo, exista o no la cuenta.
auth.post('/forgot', loginLimiter, linkLimiter, (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim();
  const staff = get('SELECT id, email, name, password_hash FROM admin_users WHERE email = ?', email);
  const cust = staff ? null : get('SELECT id, email, name, password_hash FROM customers WHERE email = ?', email);
  const who = staff || cust;
  if (who) accounts.sendAccessLink(staff ? 'staff' : 'customer', who).catch(() => {});
  res.json({ ok: true, message: 'Si hay una cuenta con ese email, te mandamos un link para elegir tu contraseña. Vence en una hora; si no lo ves, mirá en spam.' });
});
auth.post('/reset', loginLimiter, (req, res) => {
  const r = accounts.validToken(req.body?.token);
  if (!r) throw new HttpError(400, 'El link venció o ya se usó. Pedí uno nuevo desde "Olvidé mi contraseña".');
  checkLength(req.body?.password);
  if (r.kind === 'staff') { accounts.setStaffPassword(r.user_id, req.body.password); return res.json({ ok: true, type: 'staff' }); }
  accounts.setCustomerPassword(r.user_id, req.body.password);
  setCustomerSession(res, r.user_id);
  res.json({ ok: true, type: 'customer' });
});
// Link "Confirmar mi email". Sólo vale con la sesión de esa misma cuenta: si alguien creó una cuenta con un email ajeno
// y la dueña toca el link, no le abre sus compras a quien la creó; le pide elegir una clave nueva (y la otra persona queda afuera).
auth.post('/confirm', loginLimiter, (req, res) => {
  const r = accounts.validToken(req.body?.token);
  if (!r || r.kind !== 'confirm') throw new HttpError(400, 'El link venció o ya se usó. Podés pedir otro desde Mi cuenta.');
  if (customerFrom(req)?.id !== r.user_id) return res.json({ ok: false, choosePassword: true });
  accounts.markVerified(r.user_id);
  res.json({ ok: true });
});

auth.post('/logout', (req, res) => { clearSession(res); clearCustomerSession(res); res.json({ ok: true }); });

auth.get('/session', (req, res) => {
  const staff = staffFrom(req);
  const c = customerFrom(req);
  res.json({
    staff: staff ? { name: staff.name, email: staff.email, role: staff.role, roleLabel: ROLES[staff.role] } : null,
    customer: c ? { name: c.name, email: c.email, phone: c.phone, dni: c.dni, birthday: c.birthday, verified: !!c.email_verified_at, photo: accounts.photoAt(c.id), promosAnswered: c.marketing_consent != null || isOptedOut(c.email) } : null,
  });
});

// Mi cuenta
export const account = Router();
account.use(requireCustomer);
account.get('/orders', (req, res) => {
  // Sin confirmar el email sólo se ven los pedidos hechos con esta sesión: los demás podrían ser de otra persona.
  const c = req.customer;
  const rows = c.email_verified_at
    ? all('SELECT * FROM orders WHERE customer_id = ? OR email = ? ORDER BY created_at DESC, id DESC LIMIT 100', c.id, c.email)
    : all('SELECT * FROM orders WHERE by_account = ? ORDER BY id DESC LIMIT 100', c.id);
  res.json({ orders: rows.map((o) => ({ ...publicOrder(o), token: o.token })), needsConfirm: !c.email_verified_at });
});
account.put('/me', (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 3) throw new HttpError(422, 'Escribí tu nombre y apellido.');
  const birthday = accounts.parseBirthday(b.day, b.month);
  run('UPDATE customers SET name = ?, phone = ?, dni = ?, birthday = ? WHERE id = ?', name, digits(b.phone), digits(b.dni), birthday, req.customer.id);
  res.json({ ok: true });
});
account.post('/password', (req, res) => {
  const c = get('SELECT password_hash FROM customers WHERE id = ?', req.customer.id);
  if (!checkPassword(req.body?.current, c.password_hash)) throw new HttpError(400, 'La contraseña actual no coincide.');
  checkLength(req.body?.next);
  run('UPDATE customers SET password_hash = ? WHERE id = ?', hashPassword(req.body.next), req.customer.id);
  setCustomerSession(res, req.customer.id); // la sesión de este dispositivo sigue; las demás se cierran
  res.json({ ok: true });
});
account.post('/confirm-link', (req, res) => {
  if (!req.customer.email_verified_at) accounts.sendConfirmLink(req.customer).catch(() => {});
  res.json({ ok: true, message: `Te mandamos un link a ${req.customer.email}. Abrilo en este mismo dispositivo.` });
});

// Foto: la misma para verla en Mi cuenta y para el probador.
account.get('/photo', (req, res) => {
  const p = accounts.readPhoto(req.customer.id);
  if (!p) throw new HttpError(404, 'Todavía no guardaste una foto.');
  res.set('Cache-Control', 'private, no-store').json(p);
});
account.put('/photo', async (req, res, next) => {
  try { res.json({ at: await accounts.savePhoto(req.customer.id, req.body?.photo) }); } catch (e) { next(e); }
});
account.delete('/photo', (req, res) => { accounts.deletePhoto(req.customer.id); res.json({ ok: true }); });
