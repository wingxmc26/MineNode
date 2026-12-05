import path from 'path';import mineflayer from 'mineflayer';import bedrock from 'bedrock-protocol';
import type {BotConfig} from '../shared/types.js';
export interface Engine{caps:Set<string>;chat(m:string):void;act(a:string):Promise<void>;stop():void}
export interface Hooks{log(t:'system'|'chat'|'error',m:string):void;onUp():void;onDown(reason:string):void}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const msa=(h:Hooks)=>(r:any)=>h.log('system',`Microsoft sign-in: open ${r.verification_uri} and enter code ${r.user_code}`);

// JAVA (Mineflayer). Works for direct Java servers and Geyser (Geyser exposes a Java port).
function java(c:BotConfig,dir:string,h:Hooks):Engine{
 const b=mineflayer.createBot({host:c.host,port:c.port,username:c.username,version:c.version||undefined,
  auth:c.auth==='microsoft'?'microsoft':'offline',profilesFolder:path.join(dir,'auth',c.id),onMsaCode:msa(h)} as any);
 let ended=false;
 b.once('spawn',h.onUp);b.on('messagestr',m=>h.log('chat',m));
 b.on('error',e=>h.log('error',e.message));b.on('kicked',r=>h.log('error','Kicked: '+(typeof r==='string'?r:JSON.stringify(r))));
 b.once('end',r=>{if(!ended){ended=true;h.onDown(String(r))}});
 return{caps:new Set(['walk','jump','sneak','look','dig']),chat:m=>b.chat(m),
  async act(a){switch(a){
   case'walk':await b.look(Math.random()*6.28,0,true);b.setControlState('forward',true);await sleep(500+Math.random()*2500);b.setControlState('forward',false);break;
   case'jump':b.setControlState('jump',true);await sleep(150);b.setControlState('jump',false);break;
   case'sneak':b.setControlState('sneak',true);await sleep(800+Math.random()*2500);b.setControlState('sneak',false);break;
   case'look':await b.look(Math.random()*6.28,(Math.random()-.5)*1.2);break;
   case'dig':{const k=b.blockAtCursor(4);if(k&&b.canDigBlock(k))await b.dig(k);break}}},
  stop(){ended=true;try{b.clearControlStates()}catch{}b.removeAllListeners();b.on('error',()=>{});try{b.quit()}catch{}}};
}
// BEDROCK (bedrock-protocol). Native Bedrock protocol; no movement packets implemented, so AFK actions are unsupported.
function bed(c:BotConfig,dir:string,h:Hooks):Engine{
 const cl:any=bedrock.createClient({host:c.host,port:c.port,username:c.username,offline:c.auth==='offline',
  version:c.version||undefined,profilesFolder:path.join(dir,'auth',c.id),onMsaCode:msa(h)} as any);
 let ended=false;const down=(r:string)=>{if(!ended){ended=true;h.onDown(r)}};
 cl.once('spawn',h.onUp);cl.on('text',(p:any)=>{if(p.message)h.log('chat',`${p.source_name?'<'+p.source_name+'> ':''}${p.message}`)});
 cl.on('error',(e:Error)=>h.log('error',e.message));cl.on('disconnect',(p:any)=>down(p?.reason||p?.message||'disconnected'));cl.on('close',()=>down('connection closed'));
 return{caps:new Set(),chat:m=>cl.queue('text',{type:'chat',needs_translation:false,source_name:cl.username,xuid:'',platform_chat_id:'',filtered_message:'',message:m}),
  async act(){},stop(){ended=true;cl.removeAllListeners();cl.on('error',()=>{});try{cl.close()}catch{}}};
}
export const connect=(c:BotConfig,dir:string,h:Hooks):Engine=>c.edition==='java'?java(c,dir,h):bed(c,dir,h);
