import { randomBytes } from 'node:crypto';
import { activationPattern, personalPattern, secretCode, registrationHeadings, hashPassword, validPassword, validAccountName, limits, digest, normalize, parseAccounts, verifyPassword, whatsappNumber } from './accounts.mjs';

const monday = [];
const weekday = [['19:00','Matriz']];
const saturday = [['17:00','Capela'],['19:00','Matriz']];
const sunday = [['07:30','Matriz'],['08:00','Capela'],['09:30','Matriz'],['17:00','Capela'],['19:00','Matriz']];
const sessionAge = 12*60*60*1000;
const timezone = 'America/Sao_Paulo';
const pad = n=>String(n).padStart(2,'0');
const keyFor = (id,name)=>`${id}|${name}`;
const emptyState = ()=>({availability:{},assignments:{},attendance:{},alerts:{},replies:{},sentConfirmations:{},reportNotices:[],coordinatorLog:{}});

export class UserError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
const require = (condition,message,status)=>{if (!condition) throw new UserError(message,status);};

export function createPeriod(period){
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(period)) throw new Error('Configure APP_PERIOD no formato AAAA-MM.');
  const [year,month] = period.split('-').map(Number);
  const days = new Date(Date.UTC(year,month,0)).getUTCDate();
  const label = new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(year,month-1,1)));
  const masses = Array.from({length:days},(_,index)=>{
    const day=index+1;
    const dayOfWeek=new Date(Date.UTC(year,month-1,day)).getUTCDay();
    const schedule=[sunday,monday,weekday,weekday,weekday,weekday,saturday][dayOfWeek];
    return schedule.map(([time,place],index)=>{
      const [hour,minute]=time.split(':').map(Number);
      return {id:`${day}-${index}`,day,time,place,limit:limits['Cerimoniários'],start:(day-1)*1440+hour*60+minute};
    });
  }).flat();
  return {id:period,year,month,days,label,masses,limits};
}

function localParts(timestamp){
  const pieces=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(timestamp));
  const parts=Object.fromEntries(pieces.map(({type,value})=>[type,Number(value)]));
  return parts;
}

function clock(period,parts){
  const elapsed=(Date.UTC(parts.year,parts.month-1,parts.day)-Date.UTC(period.year,period.month-1,1))/86400000;
  return elapsed*1440+parts.hour*60+parts.minute;
}

export function createApp({store,periodId,now=Date.now}){
  let period=createPeriod(periodId);
  let byId;
  let today,currentMonth,nextMonth;
  // Called within the request lock, including for sessions spanning midnight.
  function selectMonth(requested,writing=false){
    const parts=localParts(now());
    const localMonth=parts.year+'-'+pad(parts.month);
    today=localMonth+'-'+pad(parts.day);
    currentMonth=localMonth<periodId ? periodId : localMonth;
    const [year,month]=currentMonth.split('-').map(Number);
    nextMonth=new Date(Date.UTC(year,month,1)).toISOString().slice(0,7);
    if (writing) require(requested===currentMonth || requested===nextMonth,'A escala mudou de mês. Atualize a página antes de continuar.',409);
    const id=requested===nextMonth ? nextMonth : currentMonth;
    if (period.id!==id) period=createPeriod(id);
    byId=new Map(period.masses.map(mass=>[mass.id,mass]));
    return clock(period,parts);
  }
  const isOpen=window=>Boolean(window && today>=window.start && today<=window.end);
  const pastoral=role=>['Coroinhas','Acólitos'].includes(role) ? 'Coroinhas e Acólitos' : role;
  const signupFor=(state,role)=>role ? state.signupWindows?.[pastoral(role)] ?? state.signupWindow ?? null : null;
  let accountCache;
  let accountExpiry=0;
  let database;
  let lock=Promise.resolve();
  const attempts=new Map();
  const runExclusive = callback=>{
    const result=lock.then(callback);
    lock=result.catch(()=>{});
    return result;
  };
  const assigned=(state,id)=>state.assignments[id] || [];
  const selected=(state,name)=>state.availability[name] || [];
  const hasHistory=(state,id,name)=>Boolean(state.attendance[keyFor(id,name)] || state.replies[keyFor(id,name)] || state.alerts[keyFor(id,name)]);
  const massFor=id=>{
    const mass=byId.get(id);
    require(mass,'Missa inválida.');
    return mass;
  };
  const monthState=db=>db.periods[period.id] || (db.periods[period.id]=emptyState());
  const alertStatus=(state,mass,name,time)=>{
    const key=keyFor(mass.id,name);
    return state.attendance[key] || (state.replies[key] ? 'review' : state.alerts[key] || time>=mass.start+135 ? 'overdue' : time>=mass.start+90 ? 'pending' : 'waiting');
  };
  function populateAlerts(state,time){
    for (const mass of period.masses){
      if (time < mass.start+135) continue;
      for (const name of assigned(state,mass.id)){
        const key=keyFor(mass.id,name);
        if (!hasHistory(state,mass.id,name)) state.alerts[key]={id:mass.id,name,at:mass.start+135};
      }
    }
  }
  async function accounts(force=false){
    if (force || !accountCache || now()>=accountExpiry){
      accountCache=parseAccounts(await store.accounts());
      accountExpiry=now()+120000;
    }
    return accountCache;
  }
  function confirmationKey(state,account){
    return JSON.stringify([account.phone,period.masses.filter(mass=>assigned(state,mass.id).includes(account.name)).map(mass=>mass.id)]);
  }
  const registrationRoles=account=>account.generalAdmin ? Object.keys(limits) : account.manages;
  function project(state,account,all,time){
    const ownEntries=values=>Object.fromEntries(Object.entries(values).filter(([key])=>key.endsWith(`|${account.name}`)));
    const visible=new Set(all.filter(person=>account.manages.includes(person.role) || person.key===account.key).map(person=>person.name));
    const filterRecords=values=>Object.fromEntries(Object.entries(values).filter(([key])=>visible.has(key.split('|').pop())));
    const canRead=notice=>!notice.audience || notice.audience.some(role=>account.manages.includes(role) || account.role===role);
    const reportNotices=state.reportNotices.filter(canRead);
    const coordinatorLog=Object.fromEntries(Object.entries(state.coordinatorLog).filter(([,entry])=>!entry.audience || entry.audience.some(role=>account.manages.includes(role))));
    const signupWindow=signupFor(state,account.role);
    const signupByRole=Object.fromEntries(account.manages.map(role=>{
      const window=signupFor(state,role);
      return [role,{window,open:isOpen(window),pastoral:pastoral(role)}];
    }));
    const common={currentMonth,nextMonth,signupWindow,signupOpen:isOpen(signupWindow),signupByRole,assignmentRoles:state.assignmentRoles || {},reportNotices,availability:state.availability,assignments:state.assignments,serverTime:time};
    return {period,account:{generalAdmin:account.generalAdmin,pastoralNotices:true,loginName:account.loginName,name:account.name,admin:account.admin,role:account.role,manages:account.manages,registrationRoles:registrationRoles(account)},people:all.map(({name,role,admin})=>({name,role,...(account.generalAdmin ? {admin} : {})})),state:account.admin ? {...state,...common,coordinatorLog,attendance:filterRecords(state.attendance),alerts:filterRecords(state.alerts),replies:filterRecords(state.replies),sentConfirmations:filterRecords(state.sentConfirmations),contacts:Object.fromEntries(all.filter(person=>account.generalAdmin || account.manages.includes(person.role)).map(({name,phone})=>[name,phone]))} : {
      ...common,attendance:ownEntries(state.attendance),alerts:ownEntries(state.alerts),replies:ownEntries(state.replies),contacts:{},sentConfirmations:{},coordinatorLog:{}
    }};
  }
  function enforceSelection(state,mass,name,role,all){
    const others=new Set(assigned(state,mass.id));
    for (const person of Object.keys(state.availability)) if (selected(state,person).includes(mass.id)) others.add(person);
    others.delete(name);
    require([...others].filter(person=>(all.find(item=>item.name===person)?.role ?? state.assignmentRoles?.[person] ?? 'Cerimoniários')===role).length<limits[role],'Sem vagas para esta missa.',409);
    require(!period.masses.some(item=>item.day===mass.day && item.id!==mass.id && assigned(state,item.id).includes(name)),'Você já está na escala de outra missa neste dia.',409);
  }
  function record(state,kind,id,name,actor,detail){
    state.coordinatorLog[`${kind}|${id}|${name}`]={actor,at:new Date(now()).toISOString(),detail};
  }
  function massText(mass){return `${pad(mass.day)}/${pad(period.month)} · ${mass.time} · ${mass.place}`;}
  async function mutate(state,account,all,action,p,time){
    const {name}=account;
    if (action==='signup-window'){
      require(account.admin,'Acesso reservado à coordenação.',403);
      const role=p.role ?? account.manages[0];
      require(account.manages.includes(role),'Prazo reservado à coordenação desta pastoral.',403);
      const start=new Date(p.start+'T00:00:00Z');
      require(/^20\d\d-\d\d-\d\d$/.test(p.start) && Number.isFinite(start.getTime()) && start.toISOString().slice(0,10)===p.start,'Escolha uma data de abertura válida.');
      const days=p.days===undefined ? 4 : p.days;
      const remainingDays=(Date.UTC(period.year,period.month,0)-start.getTime())/86400000+1;
      require(Number.isInteger(days) && days>=1,'Informe uma quantidade inteira de dias a partir de 1.');
      require(days<=remainingDays,'O prazo deve terminar até o último dia da escala.');
      start.setUTCDate(start.getUTCDate()+days-1);
      const end=start.toISOString().slice(0,10);
      state.signupWindows ||= {};
      state.signupWindows[pastoral(role)]={start:p.start,end};
      return 'Prazo de disponibilidade salvo.';
    }
    const adminActions=['attendance','assign','contact','whatsapp-sent','notice-add','notice-remove'];
    if (adminActions.includes(action)) require(account.admin,'Acesso reservado à coordenação.',403);
    const target=all.find(item=>item.name===p.name);
    const targetName=target?.name;
    if (['confirm','justify'].includes(action))
      require(['Cerimoniários','Guardiãs'].includes(account.role),'Este perfil tem acesso de consulta.',403);
    if (target && adminActions.includes(action))
      require(account.manages.includes(target.role),'Esta pessoa pertence a outra pastoral.',403);
    if (['availability','join-mass','leave-mass'].includes(action)){
      require(Object.keys(limits).includes(account.role),'Este perfil tem acesso de consulta.',403);
      require(isOpen(signupFor(state,account.role)),'A disponibilidade está fechada para sua pastoral.',409);
    }
    if (action==='availability'){
      require(Array.isArray(p.ids) && p.ids.length<=period.days,'Horários inválidos.');
      const ids=[...new Set(p.ids)];
      const chosen=ids.map(massFor);
      require(new Set(chosen.map(mass=>mass.day)).size===chosen.length,'Escolha uma missa por dia.');
      for (const mass of chosen){
        if (selected(state,name).includes(mass.id) && (assigned(state,mass.id).includes(name) || time>=mass.start)) continue;
        require(time<mass.start,'As inscrições para esta missa já encerraram.',409);
        enforceSelection(state,mass,name,account.role,all);
      }
      state.availability[name]=Array.from(new Set([...ids,...period.masses.filter(mass=>assigned(state,mass.id).includes(name)).map(mass=>mass.id)]));
      for (const mass of chosen){
        const members=assigned(state,mass.id);
        if (time<mass.start && !members.includes(name)) state.assignments[mass.id]=[...members,name];
      }
      return 'Disponibilidade confirmada!';
    }
    if (['join-mass','leave-mass','confirm','justify'].includes(action)){
      const mass=massFor(p.id);
      const members=assigned(state,mass.id);
      const isMember=members.includes(name);
      const key=keyFor(mass.id,name);
      if (action==='join-mass'){
        if (isMember) return 'Seu nome já está na escala.';
        require(time<mass.start,'As inscrições já encerraram.',409);
        enforceSelection(state,mass,name,account.role,all);
        require(!selected(state,name).some(id=>id!==mass.id && byId.get(id)?.day===mass.day),'Você marcou outro horário neste dia.',409);
        state.assignments[mass.id]=[...members,name];
        state.availability[name]=[...new Set([...selected(state,name),mass.id])];
        return `Seu nome está na escala · ${massText(mass)}.`;
      }
      if (action==='leave-mass'){
        if (!isMember) return 'Seu nome já foi retirado.';
        require(time<mass.start && !hasHistory(state,mass.id,name),'Já não é possível retirar o nome desta missa.',409);
        state.assignments[mass.id]=members.filter(item=>item!==name);
        state.availability[name]=selected(state,name).filter(id=>id!==mass.id);
        return 'Seu nome foi retirado da escala.';
      }
      require(isMember,'Você não está escalado para esta missa.',403);
      const status=alertStatus(state,mass,name,time);
      if (action==='confirm'){
        if (status==='self') return 'Presença confirmada!';
        require(status==='pending','O prazo de confirmação não está aberto.',409);
        state.attendance[key]='self';
        return 'Presença confirmada!';
      }
      const text=typeof p.text==='string' ? p.text.trim() : '';
      require(['pending','overdue'].includes(status),'Esta presença já foi respondida ou ainda não abriu.',409);
      require(['served','unserved'].includes(p.reason) && text && text.length<=500,'Confira o motivo e a justificativa.');
      state.replies[key]={reason:p.reason,text};
      return 'Justificativa enviada à coordenação.';
    }
    if (action==='assign' || action==='attendance'){
      const mass=massFor(p.id);
      const members=assigned(state,mass.id);
      if (!target && action==='assign' && p.current===true && members.includes(p.name)){
        const role=state.assignmentRoles?.[p.name] ?? 'Cerimoniários';
        require(account.manages.includes(role),'Esta pessoa pertence a outra pastoral.',403);
        state.assignments[mass.id]=members.filter(person=>person!==p.name);
        if (state.availability[p.name]) state.availability[p.name]=selected(state,p.name).filter(id=>id!==mass.id);
        const detail='Retirada da escala · '+p.name+' · '+massText(mass);
        record(state,'schedule',mass.id,p.name,name,detail);
        return detail;
      }
      require(target,'Servidor não encontrado no cadastro.',404);
      if (action==='assign'){
        const inSchedule=members.includes(targetName);
        require(inSchedule===p.current,'A escala mudou. Confira a lista antes de alterar.',409);
        if (inSchedule){
          require(!hasHistory(state,mass.id,targetName),'Este registro já tem histórico de presença.',409);
          state.assignments[mass.id]=members.filter(item=>item!==targetName);
        } else {
          require(members.filter(person=>(all.find(item=>item.name===person)?.role ?? state.assignmentRoles?.[person] ?? 'Cerimoniários')===target.role).length<limits[target.role] && (['Coroinhas','Acólitos'].includes(target.role) || selected(state,targetName).includes(mass.id)),'Sem vaga ou disponibilidade para adicionar.',409);
          require(!period.masses.some(item=>item.day===mass.day && assigned(state,item.id).includes(targetName)),'A pessoa já serve neste dia.',409);
          state.assignments[mass.id]=[...members,targetName];
        }
        const detail=`${inSchedule ? 'Retirada da escala' : 'Inclusão na escala'} · ${targetName} · ${massText(mass)}`;
        record(state,'schedule',mass.id,targetName,name,detail);
        return detail;
      }
      const key=keyFor(mass.id,targetName);
      require(members.includes(targetName) && time>=mass.start+90,'O registro ainda não está disponível.',409);
      require((state.attendance[key] || '')===p.current,'O registro já foi atualizado. Confira a situação.',409);
      require(['present','absent','pending'].includes(p.value),'Registro de presença inválido.');
      if (p.value==='pending') delete state.attendance[key]; else state.attendance[key]=p.value;
      record(state,'attendance',mass.id,targetName,name,`Registro de presença · ${targetName} · ${massText(mass)}`);
      return `Registro de ${targetName} atualizado.`;
    }
    if (action==='contact'){
      require(target,'Cerimoniário inválido.',404);
      const phone=whatsappNumber(p.phone);
      require(phone || p.phone==='','Digite um número brasileiro com DDD.');
      await store.writePhone(target.contactSheet || target.sheet,target.contactRow || target.row,phone);
      target.phone=phone;
      return 'WhatsApp atualizado na planilha.';
    }
    if (action==='whatsapp-sent'){
      require(target?.phone && Object.hasOwn(state.availability,targetName),'Esta confirmação não está disponível.',409);
      const signature=confirmationKey(state,target);
      require(signature===p.signature,'A confirmação mudou. Confira a mensagem atualizada.',409);
      require(['sent','pending'].includes(p.mode),'Ação inválida.');
      if (p.mode==='sent' && state.sentConfirmations[targetName]===signature) return 'O envio já está registrado.';
      if (p.mode==='sent') state.sentConfirmations[targetName]=signature; else delete state.sentConfirmations[targetName];
      record(state,'whatsapp',targetName,'',name,`${p.mode==='sent' ? 'Envio de WhatsApp registrado' : 'WhatsApp voltou para pendente'} · ${targetName}`);
      return p.mode==='sent' ? 'Envio registrado.' : 'Confirmação voltou para pendente.';
    }
    if (action==='notice-add'){
      const {day,endDay=day,time,place,text,visibility='all'}=p;
      require(['all','pastoral'].includes(visibility),'Escolha quem pode ver o aviso.');
      const audience=visibility==='pastoral' ? {audience:account.manages} : {};
      require(Number.isInteger(endDay) && endDay>=day && endDay<=period.days && (day>0 || endDay===0),'Escolha um término igual ou posterior ao início, dentro do mês.');
      require(Number.isInteger(day) && day>=0 && day<=period.days && typeof time==='string' && (!time || /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) && typeof place==='string' && place.length<=35 && typeof text==='string' && text.trim() && text.length<=160,'Confira o dia, horário e texto do aviso.');
      const id=(state.lastReportNoticeId || 0)+1;
      state.lastReportNoticeId=id;
      state.reportNotices.push({id,...audience,day,endDay,time,place:place.trim(),text:text.trim()});
      record(state,'notice',id,'',name,`Aviso adicionado · ${text.trim()}`);
      Object.assign(state.coordinatorLog[`notice|${id}|`],audience);
      return 'Aviso incluído no relatório.';
    }
    if (action==='notice-remove'){
      const notice=state.reportNotices.find(item=>item.id===p.id);
      if (notice){
        require(!notice.audience || notice.audience.some(role=>account.manages.includes(role)),'Aviso reservado a outra pastoral.',403);
        state.reportNotices=state.reportNotices.filter(item=>item.id!==p.id);
        record(state,'notice',p.id,'',name,`Aviso removido · ${notice.text}`);
        if (notice.audience) state.coordinatorLog[`notice|${notice.id}|`].audience=notice.audience;
      }
      return 'Aviso retirado do relatório.';
    }
    throw new UserError('Ação desconhecida.',404);
  }
  async function db(){
    if (!database) database=await store.readState() || {sessions:{},periods:{}};
    return structuredClone(database);
  }
  async function commit(next){
    try { await store.writeState(next); database=next; }
    catch (error) { database=null; throw error; }
  }
  function identify(token,next,all){
    require(/^[\w-]{43}$/.test(token || ''),'Entre novamente.',401);
    const session=next.sessions[digest(token)];
    const account=session && all.find(item=>item.key===session.account);
    require(account && personalPattern.test(account.password) && session.expires>now() && session.credential===digest(account.password),'Sessão expirada. Entre novamente.',401);
    return account;
  }
  function throttle(key,limit){
    const time=now();
    for (const [name,record] of attempts) if (record.until<=time) attempts.delete(name);
    const record=attempts.get(key) || {count:0,until:time+15*60*1000};
    require(record.count < limit && attempts.size<3000,'Muitas tentativas. Tente novamente em 15 minutos.',429);
    record.count++;
    attempts.set(key,record);
  }
  return {
    login: (p,ip)=>runExclusive(async()=>{
      const key=normalize(p.name).slice(0,100);
      throttle(`ip|${ip}`,60);
      throttle(`account|${key}`,8);
      const all=await accounts();
      const account=all.find(item=>normalize(item.loginName)===key);
      if (p.password==='1234') return {setup:true,activation:true};
      const personal=personalPattern.exec(account?.password || '');
      require(await verifyPassword(p.password,personal?.[1] || account?.password),'Confira o nome e a senha.',401);
      if (!personal) return {setup:true,activation:false};
      attempts.delete(`account|${key}`);
      const next=await db();
      for (const [id,session] of Object.entries(next.sessions)) if (session.expires<=now()) delete next.sessions[id];
      const tokens=Object.entries(next.sessions).filter(([,session])=>session.account===account.key).sort((a,b)=>a[1].expires-b[1].expires);
      for (const [id] of tokens.slice(0,Math.max(0,tokens.length-4))) delete next.sessions[id];
      const token=randomBytes(32).toString('base64url');
      next.sessions[digest(token)]={account:account.key,expires:now()+sessionAge,credential:digest(account.password)};
      const time=selectMonth();
      const state=monthState(next);
      populateAlerts(state,time);
      await commit(next);
      return {...project(state,account,all,time),token};
    }),
    password: (p,ip)=>runExclusive(async()=>{
      const key=normalize(p.name).slice(0,100);
      throttle('password-ip|'+ip,60);
      throttle('password|'+key,12);
      const all=await accounts(true);
      const account=all.find(person=>normalize(person.loginName)===key);
      const stored=account?.password || '';
      const personal=personalPattern.exec(stored);
      const proof=digest(typeof p.code==='string' ? p.code.trim() : '');
      let verified=false;
      if (p.mode==='recover') verified=Boolean(personal && proof===personal[2]);
      else if (p.mode==='setup' && activationPattern.test(stored)) verified=p.password==='1234' && stored==='activate$'+proof;
      else if ((p.mode==='setup' && !personal) || (p.mode==='change' && personal)){
        verified=p.password!=='1234' && await verifyPassword(p.password,personal?.[1] || stored);
      }
      require(verified,'Confira o nome e os dados de confirmação.',403);
      require(validPassword(p.newPassword) && p.newPassword!=='1234' && p.newPassword!==p.password,'Escolha uma nova senha de 4 a 128 caracteres, diferente de 1234 e da senha atual.');
      const loginName=p.mode==='setup' ? String(p.fullName || account.name).trim().normalize('NFC') : account.loginName;
      require(validAccountName(loginName) && /\S\s+\S/u.test(loginName),'Informe seu nome completo, com sobrenome.');
      require(!all.some(person=>person!==account && [person.key,normalize(person.loginName)].includes(normalize(loginName))),'Este nome já está cadastrado.',409);
      const recoveryCode=secretCode();
      const credential=await hashPassword(p.newPassword)+'$recover$'+digest(recoveryCode);
      accountExpiry=0;
      await store.writePassword(account.sheet,account.row,credential+(loginName===account.name ? '' : '|'+loginName));
      return {recoveryCode};
    }),
    get: (token,requested)=>runExclusive(async()=>{
      const all=await accounts();
      const next=await db();
      const account=identify(token,next,all);
      const time=selectMonth(requested);
      const state=monthState(next);
      populateAlerts(state,time);
      return project(state,account,all,time);
    }),
    change: (token,action,p)=>runExclusive(async()=>{
      // Refresh rows before sheet edits, since an administrator can reorder them.
      const all=await accounts(action==='contact' || action==='register' || action==='assign');
      const next=await db();
      const account=identify(token,next,all);
      const time=selectMonth(p.periodId,true);
      const state=monthState(next);
      if (action==='register'){
        require(account.admin && registrationRoles(account).includes(p.role),'Cadastro reservado à coordenação da pastoral.',403);
        const name=typeof p.name==='string' ? p.name.trim().normalize('NFC') : '';
        require(validAccountName(name) && /\S\s+\S/u.test(name),'Informe o nome completo, com sobrenome.');
        require(!all.some(person=>[person.key,normalize(person.loginName)].includes(normalize(name))),'Este nome já está cadastrado.',409);
        const activationCode=secretCode();
        const phone=whatsappNumber(p.phone);
        require(phone || !p.phone,'Informe um WhatsApp com DDD.');
        const youth=['Coroinhas','Acólitos'].includes(p.role);
        const sheet=youth ? 'Coroinhas/Acólitos' : p.role;
        const roleCell=youth ? (p.role==='Coroinhas' ? 'Coroinha' : 'Acólito') : '';
        const row=[name,phone,'activate$'+digest(activationCode),roleCell,activationCode];
        await store.appendAccount(sheet,row,registrationHeadings(sheet));
        return {...project(state,account,await accounts(true),time),activationCode,message:name+' cadastrado com sucesso.'};
      }
      populateAlerts(state,time);
      const message=await mutate(state,account,all,action,p,time);
      if (['availability','join-mass','assign'].includes(action)){
        state.assignmentRoles ||= {};
        for (const person of all){
          if (person.role && Object.values(state.assignments).some(members=>members.includes(person.name))) state.assignmentRoles[person.name]=person.role;
        }
      }
      if (action!=='contact') await commit(next);
      return {...project(state,account,all,time),message};
    }),
    logout: token=>runExclusive(async()=>{
      const all=await accounts();
      const next=await db();
      identify(token,next,all);
      delete next.sessions[digest(token)];
      await commit(next);
      return {};
    })
  };
}
