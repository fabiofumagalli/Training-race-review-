/* IQtraining team layer: Supabase login + shared data, used by iqtraining.html and sessione.html */
(function(){
'use strict';
const URL='https://vvqiauehmctktnkppgnc.supabase.co';
const KEY='sb_publishable_VaIbtpmKP-DCsIp9vqmTrw_szjjnpNs';
const IQ=window.IQ={sb:null,user:null,profile:null,role:null,db:null,ok:false};let booted=false;
let resolveReady;IQ.ready=new Promise(r=>resolveReady=r);

function init(){
  if(!window.supabase||!window.supabase.createClient){resolveReady(IQ);return;}
  const sb=IQ.sb=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true}});
  sb.auth.getSession().then(async({data})=>{await setUser(data&&data.session&&data.session.user);booted=true;resolveReady(IQ);}).catch(()=>{booted=true;resolveReady(IQ);});
  IQ.recovery=/type=recovery/.test(location.hash);
  sb.auth.onAuthStateChange((ev,session)=>{if(ev==='PASSWORD_RECOVERY'){IQ.recovery=true;if(booted&&IQ.showRecovery)IQ.showRecovery();return;}if(!booted)return;const id=session&&session.user&&session.user.id;if((ev==='SIGNED_IN'||ev==='SIGNED_OUT')&&id!==(IQ.user&&IQ.user.id))location.reload();});
}
async function setUser(u){IQ.user=u||null;IQ.profile=null;IQ.role=null;IQ.ok=false;IQ.db=null;if(!u)return;
  let p=null;for(let i=0;i<3&&!p;i++){const {data}=await IQ.sb.from('profiles').select('*').eq('id',u.id).maybeSingle();p=data;if(!p)await new Promise(r=>setTimeout(r,600));}
  IQ.profile=p;IQ.role=p?p.role:null;IQ.ok=!!p&&p.role!=='blocked'&&p.role!=='pending';if(IQ.ok)IQ.db=makeDb(IQ.sb);}

/* small document store on table "docs" (coll,id,data) with the shape the pages already use */
function makeDb(sb){
  const snapDoc=(id,data)=>({id,exists:data!=null,data:()=>data==null?undefined:data,metadata:{fromCache:false,hasPendingWrites:false}});
  const listeners={};
  function watch(coll,fn){
    if(!listeners[coll]){listeners[coll]=new Set();
      sb.channel('docs-'+coll).on('postgres_changes',{event:'*',schema:'public',table:'docs',filter:'coll=eq.'+coll},()=>{listeners[coll].forEach(f=>f());}).subscribe();}
    listeners[coll].add(fn);return ()=>listeners[coll].delete(fn);}
  function debounce(f,ms){let t=null;return ()=>{clearTimeout(t);t=setTimeout(f,ms);};}
  function D(coll,id){return {id,path:coll+'/'+id,
    async get(){const {data,error}=await sb.from('docs').select('data').eq('coll',coll).eq('id',id).maybeSingle();if(error)throw {code:'unavailable',message:error.message};return snapDoc(id,data?data.data:null);},
    async set(obj){const {error}=await sb.from('docs').upsert({coll,id,data:obj},{onConflict:'coll,id'});if(error)throw {code:/row-level|permission|policy/i.test(error.message)?'invalid_argument':'unavailable',message:error.message};},
    async update(patch){const cur=await this.get();if(!cur.exists)throw {code:'invalid_argument',message:'missing'};await this.set(Object.assign({},cur.data(),patch));},
    async delete(){const {error}=await sb.from('docs').delete().eq('coll',coll).eq('id',id);if(error)throw {code:'invalid_argument',message:error.message};},
    onSnapshot(next,err){const load=async()=>{try{next(await this.get());}catch(e){err&&err(e);}};load();const un=watch(coll,debounce(load,400));const iv=setInterval(load,60000);return ()=>{un();clearInterval(iv);};}};}
  function Q(coll){return {path:coll,orderBy(){return this;},limit(){return this;},where(){return this;},
    doc(id){return D(coll,id||((crypto.randomUUID&&crypto.randomUUID())||(Date.now().toString(36)+Math.random().toString(36).slice(2))));},
    async add(obj){const d=this.doc();await d.set(obj);return d;},
    async get(){const {data,error}=await sb.from('docs').select('id,data').eq('coll',coll);if(error)throw {code:'unavailable',message:error.message};const docs=(data||[]).map(r=>snapDoc(r.id,r.data));return {docs,size:docs.length,empty:!docs.length,metadata:{fromCache:false}};},
    onSnapshot(next,err){const load=async()=>{try{next(await this.get());}catch(e){err&&err(e);}};load();const un=watch(coll,debounce(load,500));const iv=setInterval(load,60000);return ()=>{un();clearInterval(iv);};}};}
  return {collection:Q,doc(path){const a=path.split('/');return D(a[0],a.slice(1).join('/'));}};
}

IQ.resetPassword=async email=>{const {error}=await IQ.sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});if(error)throw error;};
IQ.updatePassword=async pw=>{const {error}=await IQ.sb.auth.updateUser({password:pw});if(error)throw error;};
IQ.signIn=async(email,password)=>{const {error}=await IQ.sb.auth.signInWithPassword({email,password});if(error)throw error;};
IQ.signUp=async(email,password,name)=>{const {data,error}=await IQ.sb.auth.signUp({email,password,options:{data:{name}}});if(error)throw error;return !!(data&&data.session);};
IQ.signOut=async()=>{await IQ.sb.auth.signOut();location.reload();};
IQ.isStaff=()=>IQ.role==='admin'||IQ.role==='coach';
IQ.profiles=async ids=>{const out={};if(!ids.length)return out;const {data}=await IQ.sb.from('profiles').select('id,name').in('id',ids);(data||[]).forEach(p=>out[p.id]={name:p.name||''});return out;};
IQ.team=async()=>{const {data}=await IQ.sb.from('profiles').select('*').order('created_at');return data||[];};
IQ.setRole=async(id,role)=>{const {error}=await IQ.sb.from('profiles').update({role}).eq('id',id);if(error)throw error;};
IQ.setName=async name=>{const {error}=await IQ.sb.from('profiles').update({name}).eq('id',IQ.user.id);if(error)throw error;};

/* sign-in box: IQ.mountAuth(container, lang) */
IQ.mountAuth=function(el,lang){const it=lang==='it';const T=(en,i)=>it?i:en;
  const css=`.iqa{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.iqa button{font:inherit;cursor:pointer}
.iqa-dlg{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.iqa-box{width:100%;max-width:380px;background:var(--panel,#182029);color:var(--fg,#E9F3F9);border:1px solid var(--line,#2A3540);border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:10px;font-family:inherit}
.iqa-box h3{margin:0;font-size:20px}.iqa-box input{font:inherit;color:inherit;background:var(--bg2,#151B22);border:1px solid var(--line,#2A3540);border-radius:10px;padding:10px 12px;width:100%;box-sizing:border-box}
.iqa-box .row{display:flex;gap:8px}.iqa-box .row button{flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line,#2A3540);background:var(--bg2,#151B22);color:inherit}
.iqa-box .row button.p{background:#4C9AFF;color:#fff;border:0;font-weight:700}
.iqa-box .m{font-size:13px;min-height:18px;color:var(--warn,#F7B740)}.iqa-box .n{font-size:12px;opacity:.75;line-height:1.4}
.iqa .who{font-size:13px}.iqa .who b{font-weight:700}.iqa .rl{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:rgba(61,214,245,.18);color:#3DD6F5}`;
  if(!document.getElementById('iqa-css')){const s=document.createElement('style');s.id='iqa-css';s.textContent=css;document.head.appendChild(s);}
  el.classList.add('iqa');
  if(!IQ.sb){el.innerHTML='';return;}
  if(IQ.user){const nm=(IQ.profile&&IQ.profile.name)||IQ.user.email;
    el.innerHTML=`<span class="who"><b></b></span><span class="rl">${IQ.role||'?'}</span><button class="coachhd" type="button">${T('Sign out','Esci')}</button>`;
    el.querySelector('b').textContent=nm;el.querySelector('button').onclick=()=>IQ.signOut();
    if(IQ.role==='blocked'){const s=document.createElement('span');s.className='who';s.textContent=T('Access blocked by the admin','Accesso bloccato dall’amministratore');el.appendChild(s);}
    return;}
  el.innerHTML=`<button class="coachhd" type="button" style="border-color:#3DD6F5">${T('Sign in','Accedi')}</button>`;
  el.querySelector('button').onclick=()=>{
    const d=document.createElement('div');d.className='iqa-dlg';
    d.innerHTML=`<form class="iqa-box"><h3>${T('Sign in to IQtraining','Accedi a IQtraining')}</h3>
      <input type="email" name="e" placeholder="Email" autocomplete="email" required>
      <input type="password" name="p" placeholder="${T('Password (min. 6 characters)','Password (min. 6 caratteri)')}" autocomplete="current-password" minlength="6" required>
      <input type="text" name="n" placeholder="${T('Your name (only for a new account)','Il tuo nome (solo per un account nuovo)')}" autocomplete="name">
      <div class="m"></div>
      <div class="row"><button class="p" type="submit" name="in">${T('Sign in','Accedi')}</button><button type="button" name="up">${T('Create account','Crea account')}</button></div>
      <div class="row"><button type="button" name="x">${T('Cancel','Annulla')}</button></div>
      <div class="n">${T('Your password stays with Supabase, the team’s secure login service. The team admin decides each person’s role.','La password resta su Supabase, il servizio di login del team. L’amministratore decide il ruolo di ciascuno.')}</div></form>`;
    document.body.appendChild(d);const f=d.querySelector('form'),m=d.querySelector('.m');
    const busy=b=>f.querySelectorAll('button').forEach(x=>x.disabled=b);
    f.onsubmit=async ev=>{ev.preventDefault();busy(true);m.textContent='';try{await IQ.signIn(f.e.value.trim(),f.p.value);}catch(e){m.textContent=T('Sign-in failed: ','Accesso non riuscito: ')+(e.message||e);busy(false);}};
    f.querySelector('[name=up]').onclick=async()=>{if(!f.reportValidity())return;busy(true);m.textContent='';
      try{const ok=await IQ.signUp(f.e.value.trim(),f.p.value,f.n.value.trim());if(!ok){m.textContent=T('Account created: confirm it from the email you received, then sign in.','Account creato: confermalo dalla mail che hai ricevuto, poi accedi.');busy(false);}}
      catch(e){m.textContent=T('Could not create the account: ','Account non creato: ')+(e.message||e);busy(false);}};
    f.querySelector('[name=x]').onclick=()=>d.remove();f.e.focus();};
};

/* full-screen gate: nothing of the page is shown until the person is signed in with an active profile */
IQ.gate=async function(lang,opts){const it=lang==='it';const T=(en,i)=>it?i:en;
  const st=document.createElement('style');st.textContent=`body.iq-locked>*:not(.iq-gate):not(.iq-gate *){display:none!important}
  .iq-gate{position:fixed;inset:0;overflow:auto;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(360px,.9fr);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif;color:#E8EEF6;
    background:radial-gradient(45vw 45vw at 8% 10%,rgba(76,140,255,.32),transparent 60%),radial-gradient(40vw 40vw at 95% 20%,rgba(155,110,255,.28),transparent 62%),radial-gradient(55vw 45vw at 55% 115%,rgba(30,210,230,.16),transparent 60%),#070A11}
  .iq-gate .side{padding:56px 64px;display:flex;flex-direction:column;justify-content:space-between;gap:40px}
  .iq-gate .wm{font-weight:800;letter-spacing:.16em;font-size:15px}.iq-gate .wm b{font-weight:400;background:linear-gradient(90deg,#5AA8FF,#9B7BFF);-webkit-background-clip:text;background-clip:text;color:transparent}
  .iq-gate h1{font-size:clamp(30px,3.4vw,46px);line-height:1.08;letter-spacing:-.8px;margin:0 0 16px;font-weight:700}
  .iq-gate h1 span{background:linear-gradient(90deg,#8CC4FF,#B9A3FF);-webkit-background-clip:text;background-clip:text;color:transparent}
  .iq-gate .lead{color:#A7B4C4;font-size:16px;line-height:1.55;max-width:520px;margin:0}
  .iq-gate .feat{display:grid;grid-template-columns:repeat(2,minmax(0,220px));gap:12px;margin-top:30px}
  .iq-gate .feat div{padding:14px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(170,200,255,.12);backdrop-filter:blur(14px);font-size:13px;color:#A7B4C4;line-height:1.4}
  .iq-gate .feat b{display:block;color:#E8EEF6;font-size:14px;margin-bottom:3px}
  .iq-gate .foot{color:#6F7E90;font-size:12px}
  .iq-gate .pane{display:flex;align-items:center;justify-content:center;padding:32px}
  .iq-gate .card{width:100%;max-width:400px;padding:30px;border-radius:18px;background:rgba(20,28,44,.42);border:1px solid rgba(170,200,255,.16);backdrop-filter:blur(26px) saturate(170%);-webkit-backdrop-filter:blur(26px) saturate(170%);box-shadow:0 1px 0 rgba(255,255,255,.08) inset,0 24px 60px rgba(0,0,0,.4)}
  .iq-gate .tabs{display:flex;gap:4px;padding:4px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(170,200,255,.1);margin-bottom:22px}
  .iq-gate .tabs button{flex:1;min-height:36px;border:0;border-radius:7px;background:transparent;color:#A7B4C4;font:600 14px inherit;font-family:inherit;cursor:pointer}
  .iq-gate .tabs button[aria-selected=true]{background:linear-gradient(135deg,#5AA8FF,#9B7BFF);color:#fff}
  .iq-gate h2{margin:0 0 6px;font-size:20px;letter-spacing:-.2px}.iq-gate .sub{color:#93A1B2;font-size:13.5px;line-height:1.5;margin:0 0 18px}
  .iq-gate label{display:block;font-size:12px;font-weight:600;color:#A7B4C4;margin:12px 0 6px;letter-spacing:.02em}
  .iq-gate input{width:100%;box-sizing:border-box;font:15px inherit;font-family:inherit;color:#E8EEF6;background:rgba(255,255,255,.05);border:1px solid rgba(170,200,255,.16);border-radius:10px;padding:12px 13px;outline:none}
  .iq-gate input:focus{border-color:#7BA8FF;box-shadow:0 0 0 3px rgba(90,140,255,.25)}
  .iq-gate .go{width:100%;margin-top:18px;min-height:46px;border:0;border-radius:10px;background:linear-gradient(135deg,#5AA8FF,#9B7BFF);color:#fff;font:700 15px inherit;font-family:inherit;cursor:pointer;box-shadow:0 8px 24px rgba(110,100,255,.35)}
  .iq-gate .go:disabled{opacity:.6;cursor:wait}
  .iq-gate .link{background:none!important;border:0!important;color:#8CC4FF;font:13px inherit;font-family:inherit;cursor:pointer;padding:0}
  .iq-gate .row{display:flex;justify-content:space-between;align-items:center;margin-top:12px}
  .iq-gate .msg{min-height:18px;font-size:13px;margin-top:12px;line-height:1.45}.iq-gate .msg.err{color:#FF9A8A}.iq-gate .msg.ok{color:#7FE0A8}
  .iq-gate .note{font-size:12px;color:#7D8A9B;line-height:1.5;margin-top:18px}
  .iq-gate .state{text-align:center}.iq-gate .state .ic{width:54px;height:54px;border-radius:50%;margin:0 auto 16px;display:grid;place-items:center;background:linear-gradient(135deg,rgba(90,168,255,.25),rgba(155,123,255,.25));border:1px solid rgba(170,200,255,.25);font-size:22px}
  @media(max-width:880px){.iq-gate{grid-template-columns:1fr}.iq-gate .side{padding:28px 24px 0;gap:18px}.iq-gate .feat,.iq-gate .foot{display:none}.iq-gate h1{font-size:28px}.iq-gate .pane{padding:20px 16px 32px;align-items:flex-start}}`;
  document.head.appendChild(st);
  document.body.classList.add('iq-locked');await IQ.ready;
  if(IQ.ok&&!IQ.recovery){document.body.classList.remove('iq-locked');return true;}
  const wantLogin=/[?&]login\b/.test(location.search);
  if(opts&&opts.public&&!IQ.user&&IQ.sb&&!wantLogin){IQ.viewer=true;IQ.role='viewer';IQ.ok=true;IQ.db=makeDb(IQ.sb);document.body.classList.remove('iq-locked');return true;}
  const g=document.createElement('div');g.className='iq-gate';
  g.innerHTML=`<section class="side"><div class="wm">IQ<b>TRAINING</b></div>
      <div><h1>${T('Performance analysis<br><span>for foiling athletes</span>','Analisi della prestazione<br><span>per atleti di foil</span>')}</h1>
      <p class="lead">${T('Every session of your training group in one place: replay, speed and VMG by leg, manoeuvres, wind shifts and pressure read from the tracks, and AI insight on what to work on.','Tutte le sessioni del tuo gruppo in un unico posto: replay, velocità e VMG per bordo, manovre, salti e pressione del vento letti dalle tracce, e indicazioni AI su cosa allenare.')}</p>
      <div class="feat"><div><b>Replay</b>${T('All riders on the water, second by second.','Tutti i rider in acqua, secondo per secondo.')}</div><div><b>Legs &amp; VMG</b>${T('Upwind and downwind compared.','Bolina e poppa a confronto.')}</div><div><b>Wind map</b>${T('Shifts and pressure from the fleet.','Salti e pressione dalla flotta.')}</div><div><b>AI insight</b>${T('What each athlete should work on.','Su cosa lavorare, atleta per atleta.')}</div></div></div>
      <div class="foot">${T('Private platform for the coach and the athletes of the group.','Piattaforma privata per il coach e gli atleti del gruppo.')}</div></section>
    <section class="pane"><div class="card" id="iqgBody"></div></section>`;
  document.body.appendChild(g);const B=g.querySelector('#iqgBody');
  const msg=(el,t,ok)=>{el.textContent=t;el.className='msg '+(ok?'ok':'err');};
  if(!IQ.sb){B.innerHTML=`<div class="state"><div class="ic">!</div><h2>${T('Service unavailable','Servizio non raggiungibile')}</h2><p class="sub">${T('Check the connection and reload.','Controlla la connessione e ricarica.')}</p></div>`;return false;}
  // password recovery (link from the email)
  IQ.showRecovery=()=>{B.innerHTML=`<form><h2>${T('Choose a new password','Scegli una nuova password')}</h2><p class="sub">${T('At least 8 characters.','Almeno 8 caratteri.')}</p>
      <label>${T('New password','Nuova password')}</label><input type="password" name="p" minlength="8" required autocomplete="new-password">
      <button class="go" type="submit">${T('Save password','Salva password')}</button><div class="msg"></div></form>`;
    const f=B.querySelector('form'),m=f.querySelector('.msg');f.onsubmit=async ev=>{ev.preventDefault();f.querySelector('.go').disabled=true;
      try{await IQ.updatePassword(f.p.value);msg(m,T('Password saved. Opening…','Password salvata. Apro…'),true);history.replaceState(null,'',location.pathname);setTimeout(()=>location.reload(),900);}
      catch(e){msg(m,e.message||String(e));f.querySelector('.go').disabled=false;}};};
  if(IQ.recovery&&IQ.user){IQ.showRecovery();return false;}
  if(IQ.user){const pend=IQ.role==='pending'||!IQ.profile;
    B.innerHTML=`<div class="state"><div class="ic">${pend?'◷':'!'}</div><h2>${pend?T('Waiting for approval','In attesa di approvazione'):T('Access disabled','Accesso disattivato')}</h2>
      <p class="sub">${pend?T('Your request has been sent to the coach. You will be able to sign in as soon as it is approved.','La tua richiesta è arrivata al coach. Potrai entrare appena viene approvata.'):T('Your access has been disabled by the coach.','Il tuo accesso è stato disattivato dal coach.')}</p>
      <p class="sub" style="margin-top:-6px">${(IQ.user.email||'')}</p>
      ${pend?`<button class="go" name="chk">${T('Check again','Controlla di nuovo')}</button>`:''}<div class="row" style="justify-content:center;margin-top:16px"><button class="link" name="out">${T('Sign out','Esci')}</button></div></div>`;
    const c=B.querySelector('[name=chk]');if(c)c.onclick=()=>location.reload();B.querySelector('[name=out]').onclick=()=>IQ.signOut();return false;}
  let mode='in';
  const render=()=>{
    if(mode==='forgot'){B.innerHTML=`<form><h2>${T('Reset your password','Recupera la password')}</h2><p class="sub">${T('We will email you a link to choose a new one.','Ti mandiamo per email un link per sceglierne una nuova.')}</p>
      <label>Email</label><input type="email" name="e" required autocomplete="email"><button class="go" type="submit">${T('Send link','Invia link')}</button><div class="msg"></div>
      <div class="row"><button type="button" class="link" name="back">← ${T('Back to sign in','Torna all’accesso')}</button></div></form>`;
      const f=B.querySelector('form'),m=f.querySelector('.msg');f.querySelector('[name=back]').onclick=()=>{mode='in';render();};
      f.onsubmit=async ev=>{ev.preventDefault();f.querySelector('.go').disabled=true;try{await IQ.resetPassword(f.e.value.trim());msg(m,T('If the address is registered, the email is on its way. Check also the spam folder.','Se l’indirizzo è registrato, l’email è in arrivo. Controlla anche lo spam.'),true);}catch(e){msg(m,e.message||String(e));}f.querySelector('.go').disabled=false;};f.e.focus();return;}
    const up=mode==='up';
    B.innerHTML=`<div class="tabs" role="tablist"><button type="button" role="tab" data-m="in" aria-selected="${!up}">${T('Sign in','Accedi')}</button><button type="button" role="tab" data-m="up" aria-selected="${up}">${T('Request access','Richiedi accesso')}</button></div>
      <form><h2>${up?T('Request access','Richiedi l’accesso'):T('Welcome back','Bentornato')}</h2>
      <p class="sub">${up?T('Create your account: the coach will approve it, then you can sign in.','Crea il tuo account: il coach lo approva e poi puoi entrare.'):T('Sign in with your email and password.','Entra con la tua email e password.')}</p>
      ${up?`<label>${T('Full name','Nome e cognome')}</label><input name="n" required autocomplete="name" placeholder="${T('as on the start list','come in classifica')}">`:''}
      <label>Email</label><input type="email" name="e" required autocomplete="email">
      <label>Password</label><input type="password" name="p" minlength="${up?8:6}" required autocomplete="${up?'new-password':'current-password'}">
      ${up?'':`<div class="row"><span></span><button type="button" class="link" name="fg">${T('Forgot password?','Password dimenticata?')}</button></div>`}
      <button class="go" type="submit">${up?T('Send request','Invia richiesta'):T('Sign in','Accedi')}</button><div class="msg"></div>
      <div class="note">${up?T('Use your full name so the coach can match your GPS tracks to you. Password: at least 8 characters.','Usa nome e cognome: così il coach abbina le tue tracce GPS. Password: almeno 8 caratteri.'):T('Private platform: access is approved by the coach.','Piattaforma privata: l’accesso è approvato dal coach.')}</div></form>`;
    B.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{mode=b.dataset.m;render();});
    const f=B.querySelector('form'),m=f.querySelector('.msg'),go=f.querySelector('.go');const fg=f.querySelector('[name=fg]');if(fg)fg.onclick=()=>{mode='forgot';render();};
    f.onsubmit=async ev=>{ev.preventDefault();go.disabled=true;m.textContent='';
      try{if(up){const ok=await IQ.signUp(f.e.value.trim(),f.p.value,f.n.value.trim());if(ok)location.reload();else{msg(m,T('Request sent. Confirm your email if asked, then wait for the coach’s approval.','Richiesta inviata. Conferma l’email se richiesto, poi attendi l’approvazione del coach.'),true);go.disabled=false;}}
          else{await IQ.signIn(f.e.value.trim(),f.p.value);location.reload();}}
      catch(e){const t=String(e.message||e);msg(m,/invalid login/i.test(t)?T('Wrong email or password.','Email o password errate.'):/already registered/i.test(t)?T('This email already has an account: sign in instead.','Questa email ha già un account: usa Accedi.'):t);go.disabled=false;}};
    (up?f.n:f.e).focus();};
  render();return false;};

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
