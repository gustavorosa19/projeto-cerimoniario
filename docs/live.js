'use strict';

let passwordFlow=null;
function passwordScreen(){
  const {mode,activation,recoveryCode}=passwordFlow;
  if (recoveryCode) return '<section class="card login-grid"><h1>Senha salva</h1><p>Guarde este código em um lugar privado. Você vai precisar dele se esquecer sua senha.</p><p><strong>'+safeText(recoveryCode)+'</strong></p>'+btn('Guardei o código. Entrar','password-back')+'</section>';
  const title={setup:'Crie sua senha pessoal',change:'Alterar senha',recover:'Recuperar senha'}[mode];
  const field=(label,input)=>'<label>'+label+'<input required '+input+'></label>';
  return '<section class="card login-grid"><h1>'+title+'</h1><form id="password-form" class="stack">'+
    (mode==='recover' ? field('Nome completo','name="name" autocomplete="username" maxlength="99"') : '<p>'+safeText(passwordFlow.name)+'</p>')+
    (mode==='setup' ? field('Confirme seu nome completo para os próximos acessos','name="fullName" autocomplete="name" maxlength="99"') : '')+
    (activation || mode==='recover' ? field(activation ? 'Código de ativação entregue pela coordenação' : 'Código de recuperação guardado ao criar sua senha','name="code" autocomplete="off" maxlength="64"') : '')+
    (mode==='change' ? field('Senha atual','type="password" name="current" autocomplete="current-password"') : '')+
    field('Nova senha (4 a 128 caracteres)','type="password" name="new" autocomplete="new-password" minlength="4" maxlength="128"')+
    field('Repita a nova senha','type="password" name="confirm" autocomplete="new-password" maxlength="128"')+
    '<p id="login-feedback" role="alert"></p><div class="tools"><button class="btn primary">Salvar senha</button><button type="button" class="btn" data-action="password-back">Voltar</button></div></form></section>';
}
let token='';
let account=null;
let busy=false;
let directory=[];
let selectedRole='';
function setScope(){
  const role=user==='admin' ? selectedRole : account.role;
  people=directory.filter(person=>person.role===role);
  masses=period.masses.map(mass=>({...mass,limit:period.limits?.[role] ?? mass.limit}));
  byId=Object.fromEntries(masses.map(mass=>[mass.id,mass]));
}

async function request(path,body){
  const base=window.CERIMONIAIS_API?.replace(/\/$/,'');
  if (!base || !/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)){
    throw new Error('A configuração da planilha ainda não foi concluída pela coordenação.');
  }
  const appsScript=/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(base);
  let response;
  let data;
  try {
    response=appsScript ? await fetch(base,{
      method:'POST',
      credentials:'omit',
      redirect:'follow',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({path,token,body:body ?? null}),
      signal:AbortSignal.timeout(30000)
    }) : await fetch(base+path,{
      method:body===undefined ? 'GET' : 'POST',
      cache:'no-store',
      headers:{...(token ? {Authorization:`Bearer ${token}`} : {}),...(body!==undefined ? {'Content-Type':'application/json'} : {})},
      body:body===undefined ? undefined : JSON.stringify(body),
      signal:AbortSignal.timeout(30000)
    });
    data=await response.json();
  } catch { throw new Error('Falha na conexão com a planilha. Tente novamente.'); }
  if (!response.ok || appsScript && !data?.data){
    const error=new Error(data?.error || 'Não foi possível concluir a ação.');
    error.status=appsScript ? data?.status || response.status : response.status;
    throw error;
  }
  return appsScript ? data.data : data;
}

function applySnapshot(snapshot){
  const monthChanged=period.id!==snapshot.period.id;
  account=snapshot.account;
  directory=snapshot.people.map(person=>({role:'Cerimoniários',...person}));
  account={role:'Cerimoniários',manages:['Cerimoniários'],...account};
  period=snapshot.period;
  masses=period.masses;
  byId=Object.fromEntries(masses.map(mass=>[mass.id,mass]));
  state=snapshot.state;
  setScope();
  if (monthChanged || !state.signupOpen){
    draft=new Set(selected(account.name));
    showReceipt=false;
  }
  if (monthChanged){
    day=Math.min(period.days,Math.max(1,Math.floor(now()/1440)+1));
    message='';
  }
}

const statePath=()=>period.id===state.nextMonth ? '/state/'+period.id : '/state';

function switchRole(asAdmin){
  user=asAdmin && account.admin ? 'admin' : account.name;
  activeCoordinator=asAdmin ? account.name : '';
  selectedRole=account.manages[0];
  setScope();
  tab=user==='admin' ? 'report' : canSignup() ? 'availability' : 'calendar';
  day=Math.min(period.days,Math.max(1,Math.floor(now()/1440)+1));
  if (!dayMasses(day).length) day=masses.find(mass=>mass.day>=day)?.day || masses.at(-1).day;
  draft=new Set(selected(account.name));
  reportView='upcoming';
  attendanceReviewOnly=false;
  whatsappPendingOnly=false;
  message='';
  showReceipt=false;
  render();
}

function clearSession(){
  if (!passwordFlow?.recoveryCode) passwordFlow=null;
  token=''; account=null; user=null; activeCoordinator=''; people=[]; state={}; draft=new Set();
  showReceipt=false; message=''; render();
}

function focusStatus(){
  const status=root.querySelector('[role="status"]');
  status?.setAttribute('tabindex','-1');
  status?.focus();
}

function feedback(error,isLogin=false){
  if (error.status===401 && !isLogin) clearSession();
  if (!user || passwordFlow){
    const field=document.querySelector('#login-feedback');
    if (field) field.textContent=error.message;
    return;
  }
  message=error.message;
  showReceipt=false;
  render();
  root.querySelector('.notice')?.classList.add('error');
  focusStatus();
}

async function run(action,isLogin=false,control=null){
  if (busy) return;
  busy=true;
  if (control) control.disabled=true;
  try { await action(); } catch (error) { feedback(error,isLogin); }
  finally { busy=false; if (control) control.disabled=false; }
}

function change(action,payload,control=null){
  return run(async()=>{
    let snapshot;
    try { snapshot=await request('/action',{action,payload:{...payload,periodId:period.id}}); }
    catch(error){
      if (error.status===409) applySnapshot(await request(statePath()));
      throw error;
    }
    applySnapshot(snapshot);
    if (['availability','join-mass','leave-mass'].includes(action)) draft=new Set(selected(account.name));
    message=snapshot.message;
    showReceipt=action==='availability';
    render();
    focusStatus();
  },false,control);
}

document.addEventListener('submit',event=>{
  event.preventDefault();
  const {target}=event;
  const data=new FormData(target);
  const control=event.submitter;
  if (target.id==='login-form'){
    return run(async()=>{
      const snapshot=await request('/login',{name:data.get('person'),password:data.get('pin')});
      if (snapshot.setup){
        passwordFlow={mode:'setup',activation:snapshot.activation,name:data.get('person'),password:data.get('pin')};
        render();
        root.querySelector('[name="fullName"]').value=passwordFlow.name;
        return;
      }
      applySnapshot(snapshot);
      token=snapshot.token;
      switchRole(account.admin);
    },true,control);
  }
  if (target.id==='password-form') return run(async()=>{
    if (data.get('new')!==data.get('confirm')) throw new Error('As duas senhas precisam ser iguais.');
    const result=await request('/password',{mode:passwordFlow.mode,name:passwordFlow.name || data.get('name'),
      password:passwordFlow.password || data.get('current'),code:data.get('code'),newPassword:data.get('new'),fullName:data.get('fullName')});
    passwordFlow={recoveryCode:result.recoveryCode};
    clearSession();
  },true,control);
  if (!user) return;
  if (target.id==='signup-window') return change('signup-window',{role:selectedRole,start:data.get('start'),days:Number(data.get('days'))},control);
  if (target.dataset.scheduleMass) return change('assign',{id:target.dataset.scheduleMass,name:data.get('person'),current:false},control);
  if (target.id==='registration-form'){
    const role=data.get('role');
    return run(async()=>{
      try {
        const snapshot=await request('/action',{action:'register',payload:{...Object.fromEntries(data),periodId:period.id}});
        applySnapshot(snapshot);
        message=snapshot.message+' Entregue este código de ativação em particular: '+snapshot.activationCode+'. Uma cópia está na coluna E da planilha da pastoral.';
        render();
        const form=root.querySelector('#registration-form');
        form.elements.role.value=role;
        form.elements.name.focus();
      } catch(error){
        if (error.status===401) throw error;
        root.querySelector('#registration-error').textContent=error.message;
      }
    },false,control);
  }
  if (Object.hasOwn(target.dataset,'reportNotice')){
    return change('notice-add',{visibility:data.get('visibility'),day:Number(data.get('day')),endDay:Number(data.get('endDay') || data.get('day')),time:String(data.get('time') || ''),place:String(data.get('place') || ''),text:String(data.get('text') || '')},control);
  }
  if (target.dataset.contact) return change('contact',{name:target.dataset.contact,phone:String(data.get('phone') || '').trim()},control);
  if (target.dataset.justify) return change('justify',{id:target.dataset.justify,reason:data.get('reason'),text:data.get('explanation')},control);
});

root.addEventListener('change',event=>{
  const {target}=event;
  if (target.dataset.choice && target.checked && tab==='availability'){
    const mass=byId[target.dataset.choice];
    if (mass.day!==day || choiceBlock(mass,user)) return;
    for (const option of dayMasses(day)) draft.delete(option.id);
    draft.add(mass.id);
    message=''; showReceipt=false;
    render(); root.querySelector(`[data-choice="${mass.id}"]`)?.focus();
  }
  if (target.dataset.attendance && target.value && user==='admin'){
    const {attendance:id,name,current}=target.dataset;
    return change('attendance',{id,name,current,value:target.value},target);
  }
});

function openView(destination,focus){
  tab=destination; message=''; showReceipt=false; render();
  if (focus) root.querySelector(focus)?.focus();
}

document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');
  if (!button || button.disabled || busy) return;
  if (button.dataset.action==='recover' || button.dataset.action==='change-password'){
    passwordFlow=user ? {mode:'change',name:account.loginName || account.name} : {mode:'recover'};
    render();
    return;
  }
  if (button.dataset.action==='password-back'){
    passwordFlow=null;
    render();
    return;
  }
  if (!user) return;
  const {action,id,name,target,mode}=button.dataset;
  switch(action){
    case 'month': return run(async()=>{
      applySnapshot(await request('/state/'+button.dataset.month));
      render();
    },false,button);
    case 'logout':
      return run(async()=>{await request('/logout',{}); clearSession();},false,button);
    case 'toggle-role':
      if (account.admin) switchRole(user!=='admin');
      return;
    case 'scope':
      selectedRole=button.dataset.scope;
      setScope();
      render();
      return;
    case 'tab':
      attendanceReviewOnly=false; whatsappPendingOnly=false;
      if (button.dataset.tab==='report') reportView='upcoming';
      return openView(button.dataset.tab);
    case 'report-shortcut':
      if (target==='attendance') { attendanceReviewOnly=true; return openView('attendance','#coord-attendance'); }
      if (target==='whatsapp') { whatsappPendingOnly=true; return openView('whatsapp','#coord-whatsapp'); }
      if (target==='responses') return openView('report','#report-responses');
      reportView=target; return openView('report','#report-upcoming');
    case 'report-mass':
      day=byId[id].day; return openView('schedule',`#schedule-${id}`);
    case 'coord-filter':
      if (target==='attendance') attendanceReviewOnly=mode==='pending';
      if (target==='whatsapp') whatsappPendingOnly=mode==='pending';
      break;
    case 'day':
      day=Number(button.dataset.day); break;
    case 'clear-day':
      if (!assignedOnDay(day,user)) for (const mass of dayMasses(day)) draft.delete(mass.id);
      message=''; showReceipt=false; break;
    case 'save': return change('availability',{ids:[...draft]},button);
    case 'confirm':
    case 'join-mass':
    case 'leave-mass': return change(action,{id},button);
    case 'assign': return change(action,{id,name,current:button.dataset.current==='true'},button);
    case 'whatsapp-sent': return change(action,{name,mode,signature:decodeURIComponent(button.dataset.confirmation)},button);
    case 'remove-report-notice': return change('notice-remove',{id:Number(id)},button);
    case 'csv':
    case 'xlsx': return downloadReport(action);
  }
  render();
});

setInterval(()=>{
  if (!token || passwordFlow || busy || tab==='register' || document.hidden || document.activeElement?.closest('form, select') || root.querySelector('details[open]')) return;
  run(async()=>{applySnapshot(await request(statePath()));render();});
},30000);

render();
