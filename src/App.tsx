import {useEffect,useRef,useState} from 'react';import type {BotView,BotConfig,LogEntry} from '../shared/types';
const api=async(p:string,m='GET',b?:unknown)=>{const r=await fetch('/api'+p,{method:m,credentials:'same-origin',headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||'Request failed'),{status:r.status});return j};
const dot:Record<string,string>={online:'bg-green-500',connecting:'bg-yellow-400 animate-pulse',reconnecting:'bg-yellow-400 animate-pulse',offline:'bg-zinc-500',crashed:'bg-red-500'};
const fmt=(ms:number)=>{const s=Math.floor(ms/1000);return `${Math.floor(s/3600)}h ${Math.floor(s%3600/60)}m ${s%60}s`};
const blank:Omit<BotConfig,'id'>={name:'',edition:'java',host:'',port:25565,username:'',version:'',auth:'offline',afk:{walk:true,jump:true,sneak:false,look:true,dig:false,minMs:5000,maxMs:20000},reconnect:{enabled:true,delayMs:10000,max:10}};
const btn='px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sm disabled:opacity-40';const inp='w-full bg-black/40 border border-zinc-700 rounded px-2 py-1.5 text-sm';
const Dot=({s}:{s:string})=><span className={`inline-block w-2.5 h-2.5 rounded-sm ${dot[s]}`}/>;

export default function App(){
 const[authed,setAuthed]=useState<boolean|null>(null);const[pw,setPw]=useState('');const[err,setErr]=useState('');
 const[bots,setBots]=useState<BotView[]>([]);const[tab,setTab]=useState<'dash'|'bots'|'console'>('dash');const[sel,setSel]=useState('');
 const[logs,setLogs]=useState<Record<string,LogEntry[]>>({});const[edit,setEdit]=useState<(Omit<BotConfig,'id'>&{id?:string})|null>(null);const[toast,setToast]=useState('');
 const fail=(e:any)=>{if(e.status===401)setAuthed(false);setToast(e.message);setTimeout(()=>setToast(''),4000)};
 const load=()=>api('/bots').then(b=>{setBots(b);setAuthed(true)}).catch(()=>setAuthed(false));
 useEffect(()=>{load()},[]);
 useEffect(()=>{if(!authed)return;let ws:WebSocket,t:any,dead=false;const open=()=>{ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws`);
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='state')setBots(m.bots);else setLogs(l=>({...l,[m.id]:[...(l[m.id]||[]),m.entry].slice(-500)}))};
  ws.onclose=()=>{if(!dead)t=setTimeout(open,2000)}};open();return()=>{dead=true;clearTimeout(t);ws?.close()}},[authed]);
 useEffect(()=>{if(sel)api(`/bots/${sel}/logs`).then(l=>setLogs(x=>({...x,[sel]:l}))).catch(fail)},[sel]);
 const act=(id:string,a:string)=>api(`/bots/${id}/${a}`,'POST').catch(fail);
 if(authed===null)return <div className="min-h-screen text-zinc-400 grid place-items-center">Loading…</div>;
 if(!authed)return <div className="min-h-screen grid place-items-center bg-[#0d1210] text-zinc-100 p-4"><form className="w-full max-w-sm bg-[#141c18] border border-green-900/50 rounded-lg p-6 space-y-3"
  onSubmit={e=>{e.preventDefault();api('/login','POST',{password:pw}).then(()=>{setErr('');load()}).catch(x=>setErr(x.message))}}>
  <h1 className="text-xl font-bold text-green-400">BlockHost</h1><input type="password" className={inp} placeholder="Admin password" value={pw} onChange={e=>setPw(e.target.value)}/>
  {err&&<p className="text-red-400 text-sm">{err}</p>}<button className="w-full py-2 rounded bg-green-600 hover:bg-green-500 font-medium">Sign in</button></form></div>;
 const n=(s:string)=>bots.filter(b=>b.state===s).length;const cur=bots.find(b=>b.id===sel);
 const Ctl=({b}:{b:BotView})=><div className="flex gap-1.5 flex-wrap"><button className={btn} onClick={()=>act(b.id,'start')}>Start</button><button className={btn} onClick={()=>act(b.id,'stop')}>Stop</button><button className={btn} onClick={()=>act(b.id,'restart')}>Restart</button></div>;
 return <div className="min-h-screen bg-[#0d1210] text-zinc-100 md:flex">
  <nav className="md:w-56 md:min-h-screen bg-[#101713] border-b md:border-r border-green-900/40 p-3 flex md:flex-col gap-2 items-center md:items-stretch overflow-x-auto">
   <div className="font-bold text-green-400 text-lg md:mb-4 mr-auto md:mr-0">▣ BlockHost</div>
   {(['dash','bots','console'] as const).map(t=><button key={t} onClick={()=>setTab(t)} className={`px-3 py-2 rounded text-sm text-left whitespace-nowrap ${tab===t?'bg-green-700/30 text-green-300':'hover:bg-zinc-800'}`}>{{dash:'Dashboard',bots:'Bots & Settings',console:'Console'}[t]}</button>)}
   <button className="px-3 py-2 text-sm text-zinc-400 md:mt-auto text-left whitespace-nowrap" onClick={()=>api('/logout','POST').then(()=>setAuthed(false))}>Sign out</button></nav>
  <main className="flex-1 p-4 md:p-6 min-w-0">
   {toast&&<div className="fixed top-3 right-3 bg-red-900/90 px-3 py-2 rounded text-sm z-50">{toast}</div>}
   {tab==='dash'&&<><h2 className="text-xl font-semibold mb-4">Dashboard</h2>
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">{[['Total',bots.length],['Online',n('online')],['Offline',n('offline')],['Crashed',n('crashed')],['Total uptime',fmt(bots.reduce((a,b)=>a+b.uptimeMs,0))]].map(([k,v])=>
     <div key={k as string} className="bg-[#141c18] border border-zinc-800 rounded-lg p-4"><div className="text-xs text-zinc-400">{k}</div><div className="text-lg text-green-400 font-semibold">{v}</div></div>)}</div>
    <h3 className="mb-2 text-zinc-300">Bots by uptime</h3>{bots.length===0&&<p className="text-zinc-500">No bots yet. Create one under Bots & Settings.</p>}
    <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{[...bots].sort((a,b)=>b.uptimeMs-a.uptimeMs).map(b=><div key={b.id} className="bg-[#141c18] border border-zinc-800 rounded-lg p-4 space-y-2">
     <div className="flex items-center gap-2"><Dot s={b.state}/><b>{b.name}</b><span className="text-xs text-zinc-500 ml-auto">{b.state}</span></div><div className="text-xs text-zinc-400">{b.host}:{b.port} · {fmt(b.uptimeMs)}</div><Ctl b={b}/></div>)}</div></>}
   {tab==='bots'&&<><div className="flex items-center mb-4"><h2 className="text-xl font-semibold">Bots & Settings</h2><button className="ml-auto px-3 py-1.5 rounded bg-green-600 hover:bg-green-500 text-sm" onClick={()=>setEdit({...blank})}>+ New bot</button></div>
    {bots.length===0&&<p className="text-zinc-500">No bots yet.</p>}
    <div className="grid md:grid-cols-2 gap-3">{bots.map(b=><div key={b.id} className="bg-[#141c18] border border-zinc-800 rounded-lg p-4 space-y-2">
     <div className="flex items-center gap-2"><Dot s={b.state}/><b>{b.name}</b><span className="text-xs text-zinc-500 ml-auto">{b.edition} · {b.auth}</span></div>
     <div className="text-xs text-zinc-400">{b.host}:{b.port} as {b.username}{b.tries?` · retry ${b.tries}`:''}</div>
     {b.unsupported.length>0&&<div className="text-xs text-yellow-500">Unsupported on Bedrock: {b.unsupported.join(', ')}</div>}
     <Ctl b={b}/><div className="flex gap-1.5"><button className={btn} onClick={()=>{setSel(b.id);setTab('console')}}>Console</button><button className={btn} onClick={()=>setEdit(b)}>Edit</button>
     <button className={btn+' text-red-400'} onClick={()=>confirm('Delete bot?')&&api('/bots/'+b.id,'DELETE').catch(fail)}>Delete</button></div></div>)}</div></>}
   {tab==='console'&&<><div className="flex gap-2 mb-3 items-center"><h2 className="text-xl font-semibold">Console</h2><select className={inp+' max-w-xs ml-auto'} value={sel} onChange={e=>setSel(e.target.value)}><option value="">Select bot…</option>{bots.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
    {cur?<Console bot={cur} logs={logs[cur.id]||[]} fail={fail} clear={()=>api(`/bots/${cur.id}/logs`,'DELETE').then(()=>setLogs(l=>({...l,[cur.id]:[]}))).catch(fail)}/>:<p className="text-zinc-500">Select a bot to view its console.</p>}</>}
  </main>
  {edit&&<Editor init={edit} close={()=>setEdit(null)} fail={fail}/>}</div>}

function Console({bot,logs,fail,clear}:{bot:BotView;logs:LogEntry[];fail:(e:any)=>void;clear:()=>void}){
 const[mode,setMode]=useState<'chat'|'command'>('chat');const[txt,setTxt]=useState('');const end=useRef<HTMLDivElement>(null);const[auto,setAuto]=useState(true);
 useEffect(()=>{if(auto)end.current?.scrollIntoView()},[logs,auto]);
 const col={system:'text-sky-400',chat:'text-zinc-200',error:'text-red-400',command:'text-green-400'};
 return <div className="space-y-2"><div className="flex items-center gap-2 text-sm"><Dot s={bot.state}/>{bot.name} · {bot.state}<label className="ml-auto flex gap-1"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/>Auto-scroll</label><button className={btn} onClick={clear}>Clear</button></div>
  <div className="h-[55vh] overflow-y-auto bg-black rounded-lg border border-zinc-800 p-3 font-mono text-xs space-y-0.5">{logs.length===0&&<span className="text-zinc-600">No output yet.</span>}
   {logs.map((l,i)=><div key={i} className={col[l.type]}><span className="text-zinc-600">{new Date(l.t).toLocaleTimeString()} </span>{l.msg}</div>)}<div ref={end}/></div>
  <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(!txt)return;api(`/bots/${bot.id}/${mode}`,'POST',{text:txt}).then(()=>setTxt('')).catch(fail)}}>
   <select className={inp+' !w-28'} value={mode} onChange={e=>setMode(e.target.value as any)}><option value="chat">Chat</option><option value="command">Command</option></select>
   <input className={inp} value={txt} onChange={e=>setTxt(e.target.value)} placeholder={mode==='chat'?'Message sent to the Minecraft server':'Bot command (try: help)'}/><button className="px-4 rounded bg-green-600">Send</button></form></div>}

function Editor({init,close,fail}:{init:Omit<BotConfig,'id'>&{id?:string};close:()=>void;fail:(e:any)=>void}){
 const[c,setC]=useState<any>(init);const set=(k:string,v:any)=>setC((o:any)=>({...o,[k]:v}));const sub=(g:string,k:string,v:any)=>setC((o:any)=>({...o,[g]:{...o[g],[k]:v}}));
 const L=({t,children}:any)=><label className="block text-xs text-zinc-400 space-y-1"><span>{t}</span>{children}</label>;
 const save=()=>{const{id,state,uptimeMs,tries,unsupported,...body}=c;api(id?`/bots/${id}`:'/bots',id?'PUT':'POST',body).then(close).catch(fail)};
 return <div className="fixed inset-0 bg-black/70 z-40 overflow-y-auto p-3"><div className="max-w-xl mx-auto bg-[#141c18] border border-zinc-700 rounded-lg p-4 space-y-3">
  <h3 className="font-semibold">{c.id?'Edit':'New'} bot</h3><div className="grid grid-cols-2 gap-3">
   <L t="Name"><input className={inp} value={c.name} onChange={e=>set('name',e.target.value)}/></L><L t="Username"><input className={inp} value={c.username} onChange={e=>set('username',e.target.value)}/></L>
   <L t="Edition"><select className={inp} value={c.edition} onChange={e=>set('edition',e.target.value)}><option value="java">Java (Mineflayer)</option><option value="bedrock">Bedrock (native)</option></select></L>
   <L t="Auth"><select className={inp} value={c.auth} onChange={e=>set('auth',e.target.value)}><option value="offline">Offline</option><option value="microsoft">Microsoft</option></select></L>
   <L t="Server IP"><input className={inp} value={c.host} onChange={e=>set('host',e.target.value)}/></L><L t="Port"><input type="number" className={inp} value={c.port} onChange={e=>set('port',+e.target.value)}/></L>
   <L t="Version (blank = auto)"><input className={inp} value={c.version} onChange={e=>set('version',e.target.value)}/></L></div>
  {c.edition==='bedrock'&&<p className="text-xs text-yellow-500">Bedrock engine supports chat only; AFK movement is disabled.</p>}
  <div className="text-sm font-medium">AFK activities</div><div className="flex flex-wrap gap-3 text-sm">{['walk','jump','sneak','look','dig'].map(k=><label key={k} className="flex gap-1"><input type="checkbox" checked={c.afk[k]} onChange={e=>sub('afk',k,e.target.checked)}/>{k==='dig'?'break blocks':k}</label>)}</div>
  <div className="grid grid-cols-2 gap-3"><L t="Min interval (ms)"><input type="number" className={inp} value={c.afk.minMs} onChange={e=>sub('afk','minMs',+e.target.value)}/></L><L t="Max interval (ms)"><input type="number" className={inp} value={c.afk.maxMs} onChange={e=>sub('afk','maxMs',+e.target.value)}/></L>
   <L t="Reconnect delay (ms)"><input type="number" className={inp} value={c.reconnect.delayMs} onChange={e=>sub('reconnect','delayMs',+e.target.value)}/></L><L t="Max attempts"><input type="number" className={inp} value={c.reconnect.max} onChange={e=>sub('reconnect','max',+e.target.value)}/></L></div>
  <label className="flex gap-2 text-sm"><input type="checkbox" checked={c.reconnect.enabled} onChange={e=>sub('reconnect','enabled',e.target.checked)}/>Auto reconnect</label>
  <p className="text-xs text-zinc-500">Saving restarts the bot if it is running. Only enable block breaking where the server allows it.</p>
  <div className="flex gap-2 justify-end"><button className={btn} onClick={close}>Cancel</button><button className="px-3 py-1.5 rounded bg-green-600 text-sm" onClick={save}>Save</button></div></div></div>}
