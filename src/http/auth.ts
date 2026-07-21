import crypto from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import express from 'express';

/**
 * Feature-toggled Google OAuth.
 *
 * Auth is ONLY active when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are
 * present in the environment (.env). Without them the API and UI are open
 * and no auth routes or middleware logic run. With them, all /api routes
 * (except /api/me) require a signed session cookie obtained via
 * /auth/google.
 *
 * Optional:
 *   SESSION_SECRET         cookie-signing secret (random ephemeral if unset)
 *   GOOGLE_ALLOWED_EMAILS  comma-separated allowlist of Google emails
 *   BASE_URL               public origin for the OAuth callback
 */

export interface SessionUser {
  email: string;
  name: string;
  picture?: string;
}

export interface AuthContext {
  enabled: boolean;
  router: Router;
  /** Blocks unauthenticated /api requests when auth is enabled. */
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  /** Returns the logged-in user, if any. */
  userFrom: (req: Request) => SessionUser | undefined;
}

const SESSION_COOKIE = 'rm_session';
const STATE_COOKIE = 'rm_oauth_state';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface SessionPayload extends SessionUser {
  exp: number;
}

function b64url(data: string | Buffer): string {
  return Buffer.from(data).toString('base64url');
}

function sign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function encodeSession(user: SessionUser, secret: string): string {
  const payload = b64url(
    JSON.stringify({ ...user, exp: Date.now() + SESSION_TTL_MS } satisfies SessionPayload),
  );
  return payload + '.' + sign(payload, secret);
}

function decodeSession(token: string, secret: string): SessionUser | undefined {
  const dot = token.lastIndexOf('.');
  if (dot < 0) return undefined;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(payload, secret);
  if (
    sig.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  ) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return undefined;
    return { email: parsed.email, name: parsed.name, picture: parsed.picture };
  } catch {
    return undefined;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function setCookie(
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number,
): void {
  const secure = (process.env.BASE_URL ?? '').startsWith('https://');
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`,
  );
}

export function createAuth(port: number): AuthContext {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const enabled = Boolean(clientId && clientSecret);
  const router = express.Router();

  if (!enabled) {
    return {
      enabled,
      router,
      requireAuth: (_req, _res, next) => next(),
      userFrom: () => undefined,
    };
  }

  const secret = process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString('hex');
  if (!process.env.SESSION_SECRET) {
    console.error(
      'auth: SESSION_SECRET not set — using an ephemeral secret; sessions will not survive restarts.',
    );
  }
  const baseUrl = process.env.BASE_URL ?? `http://localhost:${port}`;
  const redirectUri = `${baseUrl.replace(/\/$/, '')}/auth/google/callback`;
  const allowedEmails = (process.env.GOOGLE_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const userFrom = (req: Request): SessionUser | undefined => {
    const token = parseCookies(req)[SESSION_COOKIE];
    return token ? decodeSession(token, secret) : undefined;
  };

  router.get('/auth/google', (_req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(res, STATE_COOKIE, state, 10 * 60 * 1000);
    const params = new URLSearchParams({
      client_id: clientId!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  router.get('/auth/google/callback', async (req, res) => {
    try {
      const { code, state } = req.query as { code?: string; state?: string };
      const expectedState = parseCookies(req)[STATE_COOKIE];
      if (!code || !state || !expectedState || state !== expectedState) {
        res.status(400).send('OAuth state mismatch. Try signing in again.');
        return;
      }

      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId!,
          client_secret: clientSecret!,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenResponse.ok) {
        throw new Error(`token exchange failed: ${tokenResponse.status}`);
      }
      const tokens = (await tokenResponse.json()) as { access_token?: string };
      if (!tokens.access_token) throw new Error('no access_token in response');

      const infoResponse = await fetch(
        'https://openidconnect.googleapis.com/v1/userinfo',
        { headers: { Authorization: `Bearer ${tokens.access_token}` } },
      );
      if (!infoResponse.ok) {
        throw new Error(`userinfo failed: ${infoResponse.status}`);
      }
      const info = (await infoResponse.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!info.email) throw new Error('Google account has no email');

      if (
        allowedEmails.length > 0 &&
        !allowedEmails.includes(info.email.toLowerCase())
      ) {
        res.status(403).send(`Access denied for ${info.email}.`);
        return;
      }

      setCookie(
        res,
        SESSION_COOKIE,
        encodeSession(
          { email: info.email, name: info.name ?? info.email, picture: info.picture },
          secret,
        ),
        SESSION_TTL_MS,
      );
      setCookie(res, STATE_COOKIE, '', 0);
      res.redirect('/');
    } catch (error) {
      console.error('auth: callback error:', error);
      res.status(500).send('Sign-in failed. Check server logs.');
    }
  });

  router.post('/auth/logout', (_req, res) => {
    setCookie(res, SESSION_COOKIE, '', 0);
    res.json({ ok: true });
  });

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    if (userFrom(req)) {
      next();
      return;
    }
    res.status(401).json({ error: 'authentication required' });
  };

  return { enabled, router, requireAuth, userFrom };
}
