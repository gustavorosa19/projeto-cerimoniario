import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createApp, createPeriod } from '../server/app.mjs';
import { hashPassword } from '../server/accounts.mjs';
import { createHttpServer } from '../server/http.mjs';

test('planilha, login, papéis, inscrições e presença pelo servidor',async t=>{
  const hash=await hashPassword('0127')+'$recover$'+'0'.repeat(64);
  const headers=['Nome','WhatsApp com DDD','Senha inicial'];
  const tabs=[[headers,['Victor Gabriel Paulo Gomes','',hash]],[headers,['Servidor Teste','',hash],['Segunda Pessoa','',hash],['Terceira Pessoa','',hash]]];
  let saved;
  let timestamp=Date.parse('2026-12-30T15:00:00Z');
  const store={accounts:async()=>structuredClone(tabs),readState:async()=>structuredClone(saved),writeState:async value=>{saved=structuredClone(value);},writePhone:async(sheet,row,value)=>{tabs[sheet==='Coordenadores' ? 0 : 1][row-1][1]=value;}};
  const app=createApp({store,periodId:'2027-01',now:()=>timestamp});
  const origin='https://grupo.github.io';
  const server=createHttpServer(app,origin);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url=`http://127.0.0.1:${server.address().port}`;
  const call=async(path,body,token)=>{
    const response=await fetch(url+path,{method:body===undefined ? 'GET':'POST',headers:{Origin:origin,...(token ? {Authorization:`Bearer ${token}`} : {}),...(body ? {'Content-Type':'application/json'} : {})},body:body && JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  const login=async name=>{
    const {status,data}=await call('/login',{name,password:'0127'});
    assert.equal(status,200);
    assert.equal(data.people.length,4);
    assert.doesNotMatch(JSON.stringify(data),/"0127"|scrypt\$/);
    return data;
  };
  const send=(token,action,payload)=>call('/action',{action,payload:{periodId:'2027-01',...payload}},token);
  assert.equal((await fetch(url+'/state',{headers:{Origin:'https://outra.example'}})).status,403);
  assert.equal((await call('/state')).status,401);
  assert.equal((await call('/login',{name:'Victor Gabriel Paulo Gomes',password:'incorreta'})).status,401);
  let admin=await login('Victor Gabriel Paulo Gomes');
  const person=await login('Servidor Teste');
  const second=await login('Segunda Pessoa');
  assert.equal(admin.account.admin,true);
  assert.equal(person.account.admin,false);
  assert.ok(person.state.serverTime<0);
  assert.equal(person.state.signupOpen,false);
  assert.equal((await send(person.token,'signup-window',{start:'2026-12-30'})).status,403);
  assert.equal((await send(admin.token,'signup-window',{start:'2026-12-30'})).data.state.signupWindow.end,'2027-01-02');
  assert.equal((await send(person.token,'contact',{name:'Servidor Teste',phone:'11999999999'})).status,403);
  assert.equal((await send(person.token,'availability',{ids:['3-0','3-1']})).status,400);
  assert.equal((await send(admin.token,'join-mass',{id:'5-0'})).status,200);
  const results=await Promise.all([send(person.token,'join-mass',{id:'5-0'}),send(second.token,'join-mass',{id:'5-0'})]);
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  const signedIn=await call('/state',undefined,admin.token);
  const winner=signedIn.data.state.assignments['5-0'].find(name=>name!=='Victor Gabriel Paulo Gomes');
  let winningToken=winner==='Servidor Teste' ? person.token : second.token;
  assert.ok(signedIn.data.state.assignments['5-0'].includes('Victor Gabriel Paulo Gomes'));
  assert.equal((await send(admin.token,'contact',{name:winner,phone:'(11) 99999-9999'})).status,200);
  assert.equal(tabs[1][winner==='Servidor Teste' ? 1 : 2][1],'5511999999999');
  assert.deepEqual((await call('/state',undefined,winningToken)).data.state.contacts,{});
  assert.equal((await send(winningToken,'confirm',{id:'5-0'})).status,409);
  timestamp=Date.parse('2027-01-05T23:31:00Z');
  admin=await login('Victor Gabriel Paulo Gomes');
  winningToken=(await login(winner)).token;
  for (const action of ['leave-mass','join-mass','availability']){
    assert.equal((await send(winningToken,action,{id:'5-0',ids:[]})).status,409);
  }
  assert.equal((await send(winningToken,'confirm',{id:'5-0'})).status,200);
  timestamp=Date.parse('2027-01-06T00:15:00Z');
  const overdue=await call('/state',undefined,admin.token);
  assert.ok(overdue.data.state.alerts['5-0|Victor Gabriel Paulo Gomes']);
  assert.equal((await send(admin.token,'confirm',{id:'5-0'})).status,409);
  assert.equal((await send(admin.token,'justify',{id:'5-0',reason:'served',text:'Justificativa fictícia'})).status,200);
  const reopened=createApp({store,periodId:'2027-01',now:()=>timestamp});
  assert.equal((await reopened.get(admin.token)).state.replies['5-0|Victor Gabriel Paulo Gomes'].reason,'served');
  assert.deepEqual((await call('/state',undefined,winningToken)).data.state.replies,{});
  assert.equal((await call('/logout',{},admin.token)).status,200);
  assert.equal((await call('/state',undefined,admin.token)).status,401);
  timestamp=Date.parse('2027-02-01T02:59:59Z');
  const jan=await login('Victor Gabriel Paulo Gomes');
  assert.equal(jan.period.id,'2027-01');
  const feb=await call('/state/2027-02',undefined,jan.token);
  assert.equal(feb.data.period.days,28);
  assert.equal((await send(jan.token,'signup-window',{periodId:'2027-02',start:'2027-01-31'})).status,200);
  timestamp+=1000;
  const rolled=await call('/state',undefined,jan.token);
  assert.equal(rolled.data.period.id,'2027-02');
  assert.equal(rolled.data.state.signupOpen,true);
  assert.deepEqual(rolled.data.state.assignments,{});
  assert.equal((await send(jan.token,'availability',{ids:[]})).status,409);
  assert.ok(saved.periods['2027-01'].assignments['5-0'].includes(winner));
});

test('agenda muda de mês sem reutilizar o calendário da demo',()=>{
  const month=createPeriod('2028-02');
  assert.equal(month.days,29);
  assert.equal(month.masses.filter(mass=>mass.day===1)[0].time,'19:00');
  assert.equal(month.masses.filter(mass=>mass.day===7).length,0);
});

test('agenda geral do WhatsApp e funções dos coordenadores pelo nome de cadastro',async()=>{
  const password=await hashPassword('0127')+'$recover$'+'0'.repeat(64);
  const header=['Nome','WhatsApp com DDD','Senha inicial'];
  const names=['Gustavo da Silva Rosa','Gabriel Mendes Teixeira','Victor Gabriel Paulo Gomes','Sarah Maria de Sousa','Mayara dos Santos Rodrigues','Eric Bruno de Figueredo Lisboa','Outra Coordenadora'];
  const row=name=>[name,'11912345678',password];
  const tabs=[[header,...names.map(row)],[header,row('Gustavo da Silva Rosa'),row('Outro Servidor')],[],[[...header,'Função'],[...row('Um Acólito'),'Acólito']]];
  let saved;
  const app=createApp({store:{accounts:()=>tabs,readState:()=>saved,writeState:value=>{saved=value;}},periodId:'2027-01'});
  const login=name=>app.login({name,password:'0127'},'local');
  const general=await login(names[0]);
  assert.equal(general.account.generalAdmin,true);
  assert.deepEqual(general.account.manages,['Cerimoniários']);
  assert.equal(Object.keys(general.state.contacts).length,9);
  assert.deepEqual(general.people.filter(person=>person.admin).map(person=>person.role),['Cerimoniários','Cerimoniários','Cerimoniários','Guardiãs','Guardiãs','Cerimoniários',null]);
  const eric=await login(names[5]);
  assert.deepEqual(eric.account.manages,['Coroinhas','Acólitos']);
  assert.equal(eric.state.contacts[names[6]],undefined);
  assert.equal(eric.state.contacts['Um Acólito'],'5511912345678');
  const member=await login('Um Acólito');
  assert.deepEqual(member.state.contacts,{});
});

test('coordenação por pastoral, acesso de consulta e vagas por função',async()=>{
  const password=await hashPassword('0127')+'$recover$'+'0'.repeat(64);
  const header=['Nome','WhatsApp com DDD','Senha inicial'];
  const row=(name,role)=>[name,'',password,role || ''];
  const tabs=[[header,...['Eric','Gabriel Mendes','Sarah Maria','Mayara dos Santos','Naielly Alves','Kelly'].map(name=>row(name))],[header,row('Eric')],[],
    [[...header,'Função'],...Array.from({length:5},(_,i)=>row('Pessoa '+i,'Coroinha')),row('Ana','Acólito')]];
  let saved;
  const store={accounts:()=>tabs,readState:()=>saved,writeState:value=>{saved=value;}};
  const app=createApp({store,periodId:'2027-01',now:()=>Date.parse('2026-12-01')});
  const login=name=>app.login({name,password:'0127'},'local');
  const eric=await login('Eric');
  const gabriel=await login('Gabriel Mendes');
  const member=await login('Pessoa 0');
  const change=(token,action,payload)=>app.change(token,action,{periodId:'2027-01',...payload});
  await change(eric.token,'signup-window',{role:'Acólitos',start:'2026-11-27',days:5});
  assert.equal((await app.get(member.token)).state.signupWindow.end,'2026-12-01');
  assert.equal((await app.get((await login('Ana')).token)).state.signupOpen,true);
  assert.equal((await app.get(eric.token)).state.signupOpen,false);
  await assert.rejects(change(eric.token,'join-mass',{id:'3-0'}),{status:409});
  await assert.rejects(change(eric.token,'signup-window',{role:'Cerimoniários',start:'2026-11-30',days:4}),{status:403});
  for (const days of [0,1.5,2]){
    await assert.rejects(change(eric.token,'signup-window',{start:'2027-01-31',days}),{status:400});
  }
  await change(gabriel.token,'signup-window',{start:'2026-11-30',days:4});
  assert.equal((await app.get(member.token)).state.signupWindow.end,'2026-12-01');
  const event={day:4,endDay:12,text:'Novena',time:'19:00',place:'Matriz'};
  await assert.rejects(change(eric.token,'notice-add',{...event,endDay:3}),{status:400});
  await change(eric.token,'notice-add',event);
  const [notice]=(await app.get(member.token)).state.reportNotices;
  assert.deepEqual(notice,{id:1,...event});
  await change(eric.token,'notice-remove',{id:notice.id});
  assert.deepEqual((await app.get(member.token)).state.reportNotices,[]);
  const privateEvent={...event,visibility:'pastoral',text:'Encontro reservado'};
  await change(eric.token,'notice-add',privateEvent);
  for (const token of [member.token,(await login('Ana')).token]){
    const [item]=(await app.get(token)).state.reportNotices;
    assert.deepEqual(item.audience,['Coroinhas','Acólitos']);
  }
  assert.doesNotMatch(JSON.stringify(await app.get(gabriel.token)),/Encontro reservado/);
  await assert.rejects(change(gabriel.token,'notice-remove',{id:2}),{status:403});
  await change(eric.token,'notice-remove',{id:2});
  assert.doesNotMatch(JSON.stringify(await app.get(gabriel.token)),/Encontro reservado/);
  const id='3-0';
  const assign=(actor,name)=>change(actor.token,'assign',{id,name,current:false});
  for (const name of ['Sarah Maria','Mayara dos Santos']){
    const guardian=await login(name);
    assert.equal(guardian.account.role,'Guardiãs');
    if (name==='Sarah Maria') await change(guardian.token,'signup-window',{start:'2026-11-30',days:1});
    await change(guardian.token,'join-mass',{id});
  }
  for (const name of ['Naielly Alves','Kelly']){
    const coordinator=await login(name);
    assert.deepEqual(coordinator.account.manages,['Coroinhas','Acólitos']);
    await assert.rejects(change(coordinator.token,'join-mass',{id}),{status:403});
  }
  await change(eric.token,'join-mass',{id});
  await change(gabriel.token,'join-mass',{id});
  await assert.rejects(assign(gabriel,'Pessoa 0'),{status:403});
  await change(member.token,'availability',{ids:[id]});
  for (let i=1;i<4;i++) await assign(eric,'Pessoa '+i);
  await assert.rejects(assign(eric,'Pessoa 4'),{status:409});
  await assign(eric,'Ana');
  await assert.rejects(change(member.token,'assign',{id}),{status:403});
  await assert.rejects(change(member.token,'confirm',{id}),{status:403});
  assert.equal((await app.get(member.token)).state.assignments[id].length,9);
  tabs[3].splice(tabs[3].findIndex(row=>row[0]==='Ana'),1);
  const remove=(token,name)=>change(token,'assign',{id,name,current:true});
  await assert.rejects(remove(gabriel.token,'Ana'),{status:403});
  await remove(eric.token,'Ana');
  const legacyName='Heitor Gabriel da Silva Reis';
  const month=saved.periods['2027-01'];
  month.assignments[id].push(legacyName);
  month.availability[legacyName]=[id];
  month.alerts[id+'|'+legacyName]={id,name:legacyName};
  const restarted=createApp({store,periodId:'2027-01',now:()=>Date.parse('2026-12-01')});
  const cleaned=await restarted.change(gabriel.token,'assign',{periodId:'2027-01',id,name:legacyName,current:true});
  assert.ok(!cleaned.state.assignments[id].includes(legacyName));
  assert.deepEqual(cleaned.state.availability[legacyName],[]);
});
