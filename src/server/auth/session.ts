import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { parse, serialize } from "cookie";

const secret = process.env.SESSION_SECRET || "development-only-change-me";
const cookieName = "blockpilot_session";
function sign(value: string) { return crypto.createHmac("sha256", secret).update(value).digest("base64url"); }
export function setSession(res: Response) {
  const payload = `${Date.now() + 12 * 60 * 60 * 1000}`;
  const token = `${payload}.${sign(payload)}`;
  res.setHeader("Set-Cookie", serialize(cookieName, token, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 12 * 60 * 60
  }));
}
export function clearSession(res: Response) {
  res.setHeader("Set-Cookie", serialize(cookieName, "", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 }));
}
export function isAuthenticated(req: Request) {
  const token = parse(req.headers.cookie || "")[cookieName];
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || Number(expires) < Date.now()) return false;
  const supplied = Buffer.from(signature);
  const expected = Buffer.from(sign(expires));
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!isAuthenticated(req)) return res.status(401).json({ error: "Authentication required" });
  next();
}
