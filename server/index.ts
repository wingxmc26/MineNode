import express from 'express';import http from 'http';import path from 'path';import {createHmac,timingSafeEqual} from 'crypto';
import {WebSocketServer} from 'ws';import rateLimit from 'express-rate-limit';import {z} from 'zod';import {Manager} from './manager.js';
const prod=process.env.NODE_ENV==='production';const PASS=process.env.ADMIN_PASSWORD||'';const SECRET=process.env.SESSION_SECRET||'';
if(!PASS||SECRET.length<16){console.error('Set ADMIN_PASSWORD and SESSION_SECRET (16+ chars)');process.exit(1)}
const sig=(s:string)=>createHmac('sha256',SECRET).update(s).digest('hex');
const eq=(a:string,b:string)=>timingSafeEqual(Buffer.from(sig(a)),Buffer.from(sig(b)));
const mk=()=>{const e=String(Date.now()+7*864e5);return e+'.'+sig(e)};
const ok=(h?:string)=>{const t=/(?:^|; )sid=([^;]+)/.exec(h||'')?.[1];if(!t)return false;const[e,s]=t.split('.');return !!s&&Number(e)>Date.now()&&s===sig(e)};
const M=new Manager();const app=express();app.set('trust proxy',1);app.use(express.json({limit:'20kb'}));
app.get('/health',(_,r)=>{r.json({ok:true,bots:M.bots.size})});
app.use('/api',rateLimit({windowMs:60000,limit:300}));
app.post('/api/login',rateLimit({windowMs:15*60000,limit:10}),(q,r)=>{
 if(typeof q.body?.password!=='string'||!eq(q.body.password,PASS))return void r.status(401).json({error:'Invalid password'});
 r.setHeader('Set-Cookie',`sid=${mk()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${prod?'; Secure':''}`);r.json({ok:true})});
app.post('/api/logout',(_,r)=>{r.setHeader('Set-Cookie','sid=; HttpOnly; Path=/; Max-Age=0');r.json({ok:true})});
app.use('/api',(q,r,n)=>ok(q.headers.cookie)?n():void r.status(401).json({error:'Unauthorized'}));
const int=(a:number,b:number)=>z.number().int().min(a).max(b);
const Cfg=z.object({name:z.string().trim().min(1).max(32),edition:z.enum(['java','bedrock']),host:z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.\-]+$/),
 port:int(1,65535),username:z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9_ .\-@]+$/),version:z.string().max(16).regex(/^[0-9.]*$/),auth:z.enum(['offline','microsoft']),
 afk:z.object({walk:z.boolean(),jump:z.boolean(),sneak:z.boolean(),look:z.boolean(),dig:z.boolean(),minMs:int(1000,600000),maxMs:int(1000,600000)}),
 reconnect:z.object({enabled:z.boolean(),delayMs:int(1000,600000),max:int(0,100)})});
const h=(f:(q:express.Request)=>any)=>(q:express.Request,r:express.Response)=>{Promise.resolve().then(()=>f(q)).then(v=>r.json(v??{ok:true}),e=>r.status(400).json({error:e.message}))};
const id=(q:express.Request)=>String(q.params.id);
app.get('/api/bots',h(()=>M.list()));
app.post('/api/bots',h(q=>M.create(Cfg.parse(q.body))));
app.put('/api/bots/:id',h(q=>M.update(id(q),Cfg.parse(q.body))));
app.delete('/api/bots/:id',h(q=>M.remove(id(q))));
for(const a of['start','stop','restart'])app.post(`/api/bots/:id/${a}`,h(q=>{const b=M.get(id(q));if(a!=='start')b.stop();if(a!=='stop')b.start()}));
app.get('/api/bots/:id/logs',h(q=>M.get(id(q)).logs));
app.delete('/api/bots/:id/logs',h(q=>{M.get(id(q)).logs=[]}));
app.post('/api/bots/:id/chat',h(q=>M.get(id(q)).chat(z.string().min(1).max(256).parse(q.body.text))));
app.post('/api/bots/:id/command',h(q=>M.get(id(q)).command(z.string().min(1).max(64).parse(q.body.text))));
const dist=path.resolve('dist');app.use(express.static(dist));app.get('*',(_,r)=>r.sendFile(path.join(dist,'index.html')));
const srv=http.createServer(app);const wss=new WebSocketServer({noServer:true});
srv.on('upgrade',(q,s,hd)=>{if(!q.url?.startsWith('/ws')||!ok(q.headers.cookie))return void s.destroy();wss.handleUpgrade(q,s,hd,w=>wss.emit('connection',w))});
const bc=(o:object)=>{const m=JSON.stringify(o);wss.clients.forEach(c=>c.readyState===1&&c.send(m))};
M.on('state',()=>bc({type:'state',bots:M.list()}));M.on('log',(i,e)=>bc({type:'log',id:i,entry:e}));
setInterval(()=>bc({type:'state',bots:M.list()}),5000);
process.on('uncaughtException',e=>console.error('uncaught',e.message));process.on('unhandledRejection',e=>console.error('unhandled',e));
const quit=()=>{M.shutdown();srv.close();setTimeout(()=>process.exit(0),500)};process.on('SIGTERM',quit);process.on('SIGINT',quit);
srv.listen(Number(process.env.PORT||3001),'0.0.0.0',()=>console.log('listening'));
