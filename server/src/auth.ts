import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { SignJWT, jwtVerify } from "jose";
import type { Express, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Database } from "./db/database.ts";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(8).max(128);
const login = z.strictObject({ email, password });
const signup = login.extend({
  name: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^\p{Cc}]+$/u),
});
export type User = {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
};

export function signingKey(value?: string) {
  if (!value && process.env.NODE_ENV !== "production") return randomBytes(32);
  if (!value || !/^[0-9a-f]{64}$/i.test(value))
    throw Error("JWT_SECRET must be 32 random bytes encoded as hex");
  return Buffer.from(value, "hex");
}
export function issueToken(id: string, key: Uint8Array, expires = "12h") {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("krikbuzz")
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);
}
export async function subject(header: string | undefined, key: Uint8Array) {
  const token = /^Bearer ([^\s]+)$/i.exec(header ?? "")?.[1];
  if (!token) return;
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: "krikbuzz",
      requiredClaims: ["sub", "exp"],
    });
    return z.uuid().safeParse(payload.sub).data;
  } catch {
    return;
  }
}

// Offline operator action only. Never promote a public account by matching email.
export async function createAdmin(
  pool: Database,
  address: string,
  secret: string,
) {
  const input = login.safeParse({ email: address, password: secret });
  if (!input.success) throw Error("Invalid admin configuration");
  const result = await pool.query(
    `INSERT INTO users(email,name,password_hash,role) VALUES($1,'Match admin',$2,'admin')
 ON CONFLICT(email) DO NOTHING`,
    [input.data.email, await hash(input.data.password)],
  );
  if (!result.rowCount) throw Error("Email already registered");
}

export function registerAuth(app: Express, pool: Database, key: Uint8Array) {
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in a minute." },
  });
  app.use("/api/auth", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.post("/api/auth/signup", limit, async (req, res) => {
    const parsed = signup.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({
          error: "Use a valid email, name and 8–128 character password.",
        });
      return;
    }
    const { email, password, name } = parsed.data;
    const {
      rows: [user],
    } = await pool.query<User>(
      `INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3)
   ON CONFLICT(email) DO NOTHING RETURNING id,email,name,role`,
      [email, name, await hash(password)],
    );
    if (!user) {
      res.status(409).json({ error: "Email already registered." });
      return;
    }
    res.status(201).json({ token: await issueToken(user.id, key), user });
  });
  let dummy: Promise<string> | undefined;
  app.post("/api/auth/login", limit, async (req, res) => {
    const parsed = login.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid login fields." });
      return;
    }
    const { email, password } = parsed.data;
    const {
      rows: [row],
    } = await pool.query<User & { password_hash: string }>(
      "SELECT id,email,name,role,password_hash FROM users WHERE email=$1",
      [email],
    );
    const digest =
      row?.password_hash ?? (await (dummy ??= hash(randomBytes(32))));
    if (!(await verify(digest, password)) || !row) {
      res.status(401).json({ error: "Incorrect email or password." });
      return;
    }
    const { password_hash, ...user } = row;
    res.json({ token: await issueToken(user.id, key), user });
  });
  const authenticate: RequestHandler = async (req, res, next) => {
    const id = await subject(req.get("authorization"), key);
    const user = id
      ? (
          await pool.query<User>(
            "SELECT id,email,name,role FROM users WHERE id=$1",
            [id],
          )
        ).rows[0]
      : undefined;
    if (!user) {
      res
        .set("WWW-Authenticate", "Bearer")
        .status(401)
        .json({ error: "Sign in again." });
      return;
    }
    res.locals.user = user;
    next();
  };
  app.get("/api/auth/me", authenticate, (_req, res) => {
    res.json({ user: res.locals.user });
  });
  return authenticate;
}

export function role(required: User["role"]): RequestHandler {
  return (_req, res, next) => {
    if (res.locals.user.role !== required) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }
    next();
  };
}
