import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dataDir = process.env.DATA_DIR || (process.env.NODE_ENV === 'production' ? '/data' : path.resolve(process.cwd(), '.data'));
const dbFile = path.join(dataDir, 'minenode-store.json');
const filesDir = path.join(dataDir, 'uploads');
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(filesDir, { recursive: true });
let state: Record<string, Record<string, any>> = {};
try { state = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch { state = {}; }
let saveChain = Promise.resolve();
function persist() { saveChain = saveChain.then(() => fs.promises.writeFile(dbFile, JSON.stringify(state, null, 2))).catch(e => console.error('[Store] persist failed', e)); return saveChain; }
const clone = (v:any) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const getPath = (o:any, p:string) => p.split('.').reduce((v,k)=>v?.[k],o);
class DocRef {
  constructor(public collectionName:string, public id:string) {}
  async get() { const v=state[this.collectionName]?.[this.id]; return { id:this.id, exists:!!v, data:()=>clone(v), ref:this }; }
  async set(value:any, opts?:any) { state[this.collectionName] ||= {}; state[this.collectionName][this.id] = opts?.merge ? {...(state[this.collectionName][this.id]||{}),...clone(value)} : clone(value); await persist(); }
  async update(patch:any) { const old=state[this.collectionName]?.[this.id]; if(!old) throw new Error(`Document ${this.id} does not exist`); for(const [k,v] of Object.entries(patch)) { if(v && (v as any).__delete) delete old[k]; else old[k]=clone(v); } await persist(); }
  async delete() { if(state[this.collectionName]) delete state[this.collectionName][this.id]; await persist(); }
}
class Query {
  filters:Array<[string,string,any]>=[]; max=Infinity; sortField=''; sortDir:'asc'|'desc'='asc';
  constructor(public name:string) {}
  where(field:string,op:string,value:any) { const q=this.copy(); q.filters.push([field,op,value]); return q; }
  limit(n:number) { const q=this.copy(); q.max=n; return q; }
  orderBy(field:string,dir:'asc'|'desc'='asc') { const q=this.copy(); q.sortField=field; q.sortDir=dir; return q; }
  select(_fields:string) { return this.copy(); }
  count() { const self=this; return { get:async()=>{ const snap=await self.get(); return {data:()=>({count:snap.size})}; } }; }
  private copy() { const q=new Query(this.name); q.filters=[...this.filters]; q.max=this.max; q.sortField=this.sortField; q.sortDir=this.sortDir; return q; }
  async get() { let rows=Object.entries(state[this.name]||{}).map(([id,data])=>({id,data})); rows=rows.filter(({data})=>this.filters.every(([f,op,v])=>{const x=getPath(data,f); if(op==='==')return x===v; if(op==='array-contains')return Array.isArray(x)&&x.includes(v); if(op==='in')return Array.isArray(v)&&v.includes(x); return false;})); if(this.sortField) rows.sort((a,b)=>String(getPath(a.data,this.sortField)||'').localeCompare(String(getPath(b.data,this.sortField)||''))*(this.sortDir==='desc'?-1:1)); rows=rows.slice(0,this.max); const docs=rows.map(r=>({id:r.id,ref:new DocRef(this.name,r.id),data:()=>clone(r.data)})); return {docs,size:docs.length,empty:!docs.length,forEach:(fn:(d:any)=>void)=>docs.forEach(fn)}; }
  doc(id?:string) { return new DocRef(this.name,id||crypto.randomUUID()); }
}
export const db = { collection:(name:string)=>new Query(name), getAll:async(...refs:DocRef[])=>Promise.all(refs.map(r=>r.get())) };
export const FieldValue = { delete:()=>({__delete:true}) };
export const storage = { bucket:()=>({file:(key:string)=>{ const safe=path.basename(key); const target=path.join(filesDir,safe); return {save:async(buf:Buffer,_opts?:any)=>fs.promises.writeFile(target,buf),delete:async(_opts?:any)=>fs.promises.rm(target,{force:true}),download:async()=>[await fs.promises.readFile(target)],getSignedUrl:async()=>[`/uploads/${safe}`]}; }}) };
export function workspaceIdFor(code:string) { return crypto.createHmac('sha256', process.env.WORKSPACE_ID_SECRET || 'local-development-only').update(code).digest('hex').slice(0,24); }
