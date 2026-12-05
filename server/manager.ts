import fs from 'fs';import path from 'path';import {EventEmitter} from 'events';import {randomUUID} from 'crypto';
import type {BotConfig,BotView,LogEntry,State} from '../shared/types.js';
import {connect,Engine} from './engines.js';
export const DIR=process.env.DATA_DIR||path.resolve('data');
const rnd=(a:number,b:number)=>a+Math.random()*(b-a);
const ACTS=['walk','jump','sneak','look','dig'] as const;
class Runtime{state:State='offline';logs:LogEntry[]=[];eng?:Engine;afkT?:NodeJS.Timeout;recT?:NodeJS.Timeout;since=0;acc=0;tries=0;want=false;busy=false;
 constructor(public cfg:BotConfig,private m:Manager){}
 set(s:State){this.state=s;this.m.emit('state')}
 log(type:LogEntry['type'],msg:string){const e={t:Date.now(),type,msg:msg.slice(0,2000)};this.logs.push(e);if(this.logs.length>500)this.logs.shift();this.m.emit('log',this.cfg.id,e)}
 unsupported(){return ACTS.filter(k=>this.cfg.afk[k]&&this.cfg.edition==='bedrock')as string[]}
 start(){if(this.eng||this.recT)return;this.want=true;this.set('connecting');this.log('system',`Connecting to ${this.cfg.host}:${this.cfg.port} (${this.cfg.edition}, ${this.cfg.auth})`);
  try{this.eng=connect(this.cfg,DIR,{log:(t,m)=>this.log(t,m),onUp:()=>this.up(),onDown:r=>this.down(r)})}catch(e:any){this.log('error',e.message);this.end();this.retry()}}
 up(){this.since=Date.now();this.tries=0;this.set('online');this.log('system','Connected');
  const u=this.unsupported();if(u.length)this.log('system',`AFK unsupported on Bedrock engine (no movement packets implemented): ${u.join(', ')}`);this.afk()}
 down(r:string){this.log('system','Disconnected: '+r);this.end();this.want?this.retry():this.set('offline')}
 end(){clearTimeout(this.afkT);this.afkT=undefined;if(this.since){this.acc+=Date.now()-this.since;this.since=0}const e=this.eng;this.eng=undefined;this.busy=false;try{e?.stop()}catch{}}
 retry(){const r=this.cfg.reconnect;if(r.enabled&&this.tries<r.max){this.tries++;this.set('reconnecting');this.log('system',`Reconnect ${this.tries}/${r.max} in ${r.delayMs}ms`);
  this.recT=setTimeout(()=>{this.recT=undefined;this.start()},r.delayMs)}else{this.want=false;this.set('crashed')}}
 stop(){this.want=false;clearTimeout(this.recT);this.recT=undefined;this.end();this.set('offline');this.log('system','Stopped')}
 afk(){const a=this.cfg.afk;const next=()=>{this.afkT=setTimeout(async()=>{if(this.state!=='online'||!this.eng)return;
  if(!this.busy){const o=ACTS.filter(k=>a[k]&&this.eng!.caps.has(k));if(o.length){this.busy=true;try{await this.eng.act(o[Math.floor(Math.random()*o.length)])}catch(e:any){this.log('error','AFK: '+e.message)}finally{this.busy=false}}}
  next()},rnd(a.minMs,Math.max(a.minMs,a.maxMs)))};next()}
 async command(line:string){const[c]=line.trim().split(/\s+/);this.log('command','> '+line);const e=this.eng;
  if(c==='help')return this.log('system','Commands: help, status, walk, jump, sneak, look, dig');
  if(c==='status')return this.log('system',`${this.state}, uptime ${Math.round(this.view().uptimeMs/1000)}s`);
  if(!(ACTS as readonly string[]).includes(c))return this.log('error','Unknown command. Try help');
  if(!e||this.state!=='online')return this.log('error','Bot is not online');if(!e.caps.has(c))return this.log('error',`'${c}' unsupported on ${this.cfg.edition}`);
  if(this.busy)return this.log('error','Bot is busy');this.busy=true;try{await e.act(c)}catch(err:any){this.log('error',err.message)}finally{this.busy=false}}
 chat(m:string){if(!this.eng||this.state!=='online')throw new Error('Bot is not online');this.eng.chat(m);this.log('chat','[you] '+m)}
 view():BotView{return{...this.cfg,state:this.state,uptimeMs:this.acc+(this.since?Date.now()-this.since:0),tries:this.tries,unsupported:this.unsupported()}}}
export class Manager extends EventEmitter{bots=new Map<string,Runtime>();file=path.join(DIR,'bots.json');
 constructor(){super();fs.mkdirSync(DIR,{recursive:true});try{for(const c of JSON.parse(fs.readFileSync(this.file,'utf8')))this.bots.set(c.id,new Runtime(c,this))}catch{}}
 save(){const t=this.file+'.tmp';fs.writeFileSync(t,JSON.stringify([...this.bots.values()].map(r=>r.cfg),null,1),{mode:0o600});fs.renameSync(t,this.file)}
 list(){return[...this.bots.values()].map(r=>r.view())}
 get(id:string){const r=this.bots.get(id);if(!r)throw new Error('Bot not found');return r}
 create(c:Omit<BotConfig,'id'>){if(this.bots.size>=Number(process.env.MAX_BOTS||10))throw new Error('Bot limit reached');
  const r=new Runtime({...c,id:randomUUID()},this);this.bots.set(r.cfg.id,r);this.save();this.emit('state');return r.view()}
 update(id:string,c:Omit<BotConfig,'id'>){const r=this.get(id);const was=r.want;r.stop();r.cfg={...c,id};this.save();if(was)r.start();this.emit('state');return r.view()}
 remove(id:string){this.get(id).stop();this.bots.delete(id);this.save();fs.rmSync(path.join(DIR,'auth',id),{recursive:true,force:true});this.emit('state')}
 shutdown(){for(const r of this.bots.values())try{r.stop()}catch{}}}
