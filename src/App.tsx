import React,{useCallback,useEffect,useState} from 'react';
import {AuthProvider,useAuth} from './context/AuthContext.js';
import {BotProvider} from './context/BotContext.js';
import {LoginPage} from './pages/LoginPage.js';
import {LandingPage} from './pages/LandingPage.js';
import {DashboardPage} from './pages/DashboardPage.js';
import {BotControlPanel} from './pages/BotControlPanel.js';
import {FeaturesPage} from './pages/FeaturesPage.js';
import {AdminDashboard} from './pages/AdminDashboard.js';
import {DocumentationPage} from './pages/DocumentationPage.js';
import {ToastProvider} from './context/ToastContext.js';
import {UIProvider} from './context/UIContext.js';
import {AppShell} from './components/shell/AppShell.js';
type Tab='login'|'landing'|'dashboard'|'control-panel'|'features'|'admin'|'docs';
const TABS:Tab[]=['login','landing','dashboard','control-panel','features','admin','docs'];
const readHash=():Tab=>{const h=window.location.hash.replace(/^#\/?/,'') as Tab;return TABS.includes(h)?h:'login';};
function MainApp(){const {currentUser,loading,isAdmin}=useAuth();const [requestedTab,setRequestedTab]=useState<Tab>(readHash);useEffect(()=>{const f=()=>setRequestedTab(readHash());window.addEventListener('hashchange',f);return()=>window.removeEventListener('hashchange',f);},[]);const setCurrentTab=useCallback((v:string)=>{const t=TABS.includes(v as Tab)?v as Tab:'dashboard';window.location.hash=`/${t}`;setRequestedTab(t);},[]);let tab=requestedTab;if(!loading){if(!currentUser)tab='login';else if(tab==='login')tab='dashboard';else if(tab==='admin'&&!isAdmin)tab='dashboard';}useEffect(()=>{if(!loading&&tab!==requestedTab)setCurrentTab(tab);},[loading,tab,requestedTab,setCurrentTab]);if(loading)return <div className="flex min-h-screen items-center justify-center bg-ground text-ink-3">Loading MineNode…</div>;if(!currentUser)return <LoginPage setCurrentTab={setCurrentTab}/>;const pages=<>{tab==='landing'&&<LandingPage setCurrentTab={setCurrentTab}/>}{tab==='dashboard'&&<DashboardPage setCurrentTab={setCurrentTab}/>}{tab==='control-panel'&&<BotControlPanel setCurrentTab={setCurrentTab}/>}{tab==='features'&&<FeaturesPage setCurrentTab={setCurrentTab}/>}{tab==='admin'&&isAdmin&&<AdminDashboard/>}{tab==='docs'&&<DocumentationPage/>}</>;return <AppShell currentTab={tab} setCurrentTab={setCurrentTab}>{pages}</AppShell>;}
export default function App(){return <AuthProvider><ToastProvider><UIProvider><BotProvider><MainApp/></BotProvider></UIProvider></ToastProvider></AuthProvider>;}
