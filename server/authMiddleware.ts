import { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { db, workspaceIdFor } from './localStore.js';

const secret = process.env.SESSION_SECRET || process.env.MASTER_ADMIN_CODE || 'CHANGE_ME_SESSION_SECRET_BEFORE_DEPLOY';
export interface AuthenticatedUser { uid:string; email:string; role:'admin'|'user'; botLimit:number; featureLimit:number; emailVerified:boolean; isPrimaryAdmin:boolean; workspaceId:string; workspaceName:string; accessCodeId:string; }
declare global { namespace Express { interface Request { user?: AuthenticatedUser } } }
export class AuthError extends Error { constructor(public status:number,message:string){super(message);} }
const b64=(v:string|Buffer)=>Buffer.from(v).toString('base64url');
export function issueSession(user:AuthenticatedUser) { const head=b64(JSON.stringify({alg:'HS256',typ:'JWT'})); const body=b64(JSON.stringify({...user,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+60*60*24*7})); const sig=crypto.createHmac('sha256',secret).update(`${head}.${body}`).digest('base64url'); return `${head}.${body}.${sig}`; }
function verify(token:string):AuthenticatedUser { const p=token.split('.'); if(p.length!==3)throw new AuthError(401,'Invalid session'); const expected=crypto.createHmac('sha256',secret).update(`${p[0]}.${p[1]}`).digest(); const actual=Buffer.from(p[2],'base64url'); if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))throw new AuthError(401,'Invalid session signature'); const payload=JSON.parse(Buffer.from(p[1],'base64url').toString()); if(payload.exp<Date.now()/1000)throw new AuthError(401,'Session expired'); return payload; }
function activeCodes(){return (process.env.ACCESS_CODES||'').split(',').map(x=>x.trim()).filter(Boolean);}
function masterCode(){return (process.env.MASTER_ADMIN_CODE||'').trim();}
export async function authenticateToken(token:string):Promise<AuthenticatedUser> { const user=verify(token); const master=masterCode(); const codes=activeCodes(); if(user.isPrimaryAdmin){ if(!master||user.accessCodeId!==workspaceIdFor(master))throw new AuthError(401,'Master access has been revoked'); } else if(!codes.some(c=>workspaceIdFor(c)===user.accessCodeId)) throw new AuthError(401,'This access code has been disabled or revoked'); const workspace=await db.collection('workspaces').doc(user.workspaceId).get(); if(workspace.exists && workspace.data()?.active===false) throw new AuthError(403,'This workspace has been disabled by the administrator'); return user; }
export async function verifyAuthToken(req:Request,res:Response,next:NextFunction){ const h=req.headers.authorization||''; const token=h.startsWith('Bearer ')?h.slice(7):''; if(!token)return res.status(401).json({error:'Enter your access code to continue.'}); try{req.user=await authenticateToken(token); next();}catch(e:any){res.status(e.status||401).json({error:e.message||'Invalid session'});} }
export function requireAdmin(req:Request,res:Response,next:NextFunction){ if(!req.user?.isPrimaryAdmin)return res.status(403).json({error:'Master administrator access required.'}); next(); }
export function invalidateUserCache(_uid?:string){}
export const isListedAdmin=(_email?:string,_verified?:boolean)=>false;
