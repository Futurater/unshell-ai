import User from '../models/User.js';
import { generateToken } from '../middleware/auth.js';
import { audit } from '../services/audit.js';

function profile({ _id, name, email, role, createdAt }) {
  return { id: _id, name, email, role, createdAt };
}

function credentials(body) {
  const { email, password } = body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' ||
      !password || Buffer.byteLength(password) > 72 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return null;
  return { email: email.trim().toLowerCase(), password };
}

export async function register(req, res, next) {
  const values = credentials(req.body);
  const name = req.body?.name;
  if (!values || typeof name !== 'string' || !name.trim() || name.length > 100 ||
      values.password.length < 12) {
    return res.status(400).json({ error: 'Enter a name, valid email and a password of at least 12 characters (72 bytes maximum).' });
  }
  try {
    const user = await User.create({ ...values, name: name.trim() });
    await audit('account.created', user._id);
    res.status(201).json({ success: true, user: profile(user), token: generateToken(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Account already exists.' });
    next(error);
  }
}

export async function login(req, res, next) {
  const values = credentials(req.body);
  if (!values) return res.status(400).json({ error: 'Check your email and password.' });
  try {
    const user = await User.findOne({ email: values.email }).select('+password');
    if (!user || !(await user.matchPassword(values.password))) {
      return res.status(401).json({ error: 'Invalid investigator credentials.' });
    }
    await audit('account.login', user._id);
    res.json({ success: true, user: profile(user), token: generateToken(user) });
  } catch (error) {
    next(error);
  }
}

export function getMe(req, res) {
  res.json({ success: true, user: profile(req.user) });
}

export async function logout(req, res, next) {
  try {
    await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
    await audit('account.logout', req.user._id);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}
