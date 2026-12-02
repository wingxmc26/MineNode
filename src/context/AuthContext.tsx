import React,{createContext,useCallback,useContext,useEffect,useMemo,useState} from 'react';
import { PublicSettings } from '../types.js';
interface AuthContextType { currentUser:any; account:any; isAdmin:boolean; loading:boolean; accountError:string|null; publicSettings:PublicSettings; loginWithCode:(code:string)=>Promise<void>; resendVerification:()=>Promise<void>; logout:()=>Promise<void>; refreshAccount:()=>Promise<void>; getToken:()=>Promise<string|null>; authFetch:(url:string,options?:RequestInit)=>Promise<Response>; }
const C=createContext<AuthContextType|null>(null);
export function AuthProvider({children}:{children:React.ReactNode}){
 const [token,setToken]=useState(()=>localStorage.getItem('minenode_session')||''); const [account,setAccount]=useState<any>(null); const [loading,setLoading]=useState(true); const [accountError,setError]=useState<string|null>(null); const [publicSettings,setPublicSettings]=useState<any>({allowPublicSubmissions:true,supportEmail:'',maintenance:{enabled:false,message:''}});
 const authFetch=useCallback((url:string,options:RequestInit={})=>{const headers=new Headers(options.headers||{}); if(token)headers.set('Authorization',`Bearer ${token}`); if(typeof options.body==='string'&&!headers.has('Content-Type'))headers.set('Content-Type','application/json'); return fetch(url,{...options,headers});},[token]);
 const load=useCallback(async(t:string)=>{if(!t){setAccount(null);setLoading(false);return;} try{const r=await fetch('/api/access/me',{headers:{Authorization:`Bearer ${t}`}}); if(!r.ok)throw new Error('Access code is no longer active.'); const data=await r.json();setAccount(data);}catch(e:any){localStorage.removeItem('minenode_session');setToken('');setAccount(null);setError(e.message||'Session expired');}finally{setLoading(false);}},[]);
 useEffect(()=>{fetch('/api/settings/public').then(r=>r.ok?r.json():null).then(v=>v&&setPublicSettings(v)).catch(()=>{});load(token);},[]);
 const loginWithCode=async(code:string)=>{const r=await fetch('/api/access/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Access denied');localStorage.setItem('minenode_session',d.token);setToken(d.token);setAccount(d.account);setError(null);};
 const resendVerification=async()=>{};
 const logout=async()=>{localStorage.removeItem('minenode_session');setToken('');setAccount(null);};
 const getToken=useCallback(async()=>token||null,[token]); const refreshAccount=useCallback(async()=>load(token),[load,token]);
 const currentUser=useMemo(()=>account?{uid:account.uid,email:account.email||'',displayName:account.displayName||account.workspaceName||'Workspace'}:null,[account?.uid,account?.email,account?.displayName,account?.workspaceName]);
 return <C.Provider value={{currentUser,account,isAdmin:!!account?.isPrimaryAdmin,loading,accountError,publicSettings,loginWithCode,resendVerification,logout,refreshAccount,getToken,authFetch}}>{children}</C.Provider>;
}
export function useAuth(){const c=useContext(C);if(!c)throw new Error('useAuth must be used inside AuthProvider');return c;}
