import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';

const secret = process.env.JWT_SECRET?.trim();
if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
  throw new Error('Set JWT_SECRET to at least 32 random characters.');
}
const signingKey = secret?.length >= 32 ? secret : randomBytes(32);
const issuer = 'unshell-api';

export function generateToken(user) {
  return jwt.sign({ version: user.sessionVersion ?? 0 }, signingKey, {
    subject: String(user._id), issuer, expiresIn: '8h', algorithm: 'HS256',
  });
}

export function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'Account storage unavailable. Try again later.' });
  }
  next();
}

export async function protect(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Please sign in.' });
  if (mongoose.connection.readyState !== 1) return requireDatabase(req, res, next);
  try {
    const claims = jwt.verify(token, signingKey, { issuer, algorithms: ['HS256'] });
    const user = await User.findById(claims.sub);
    if (user && user.sessionVersion === claims.version) {
      req.user = user;
      return next();
    }
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) return next(error);
  }
  return res.status(401).json({ error: 'Session expired. Please sign in again.' });
}

export function optionalProtect(req, res, next) {
  return req.get('authorization') ? protect(req, res, next) : next();
}
