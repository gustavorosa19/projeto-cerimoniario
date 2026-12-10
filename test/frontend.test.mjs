import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
import { createPeriod } from '../server/app.mjs';

test('página estática consulta a API, abre os dois papéis e usa o mês da planilha',async()=>{
  const html=await fs.readFile(new URL('../docs/index.html',import.meta.url),'utf8');
  const client=await fs.readFile(new URL('../docs/live.js',import.meta.url),'utf8');
  const root={innerHTML:'',querySelector:()=>null,addEventListener(){}};
  const header={innerHTML:''};
  const handlers={};
  const mockAccount={name:'Coord Teste',admin:true};
  const snapshot={account:mockAccount,people:[{name:mockAccount.name}],period:createPeriod('2028-02'),state:{signupOpen:true,availability:{},assignments:{},attendance:{},alerts:{},replies:{},contacts:{},sentConfirmations:{},reportNotices:[],coordinatorLog:{},serverTime:-1200},token:'test-session'};
  let lastRequest;
  const context=vm.createContext({window:{CERIMONIAIS_API:'https://api.example'},document:{querySelector:key=>key==='#app' ? root : key==='#header-actions' ? header : null,addEventListener:(name,handler)=>handlers[name]=handler},setInterval(){},FormData:class{get(key){return key==='person'?'Coord Teste':'Senha-Teste';}},AbortSignal,fetch:async(url,init)=>{lastRequest={url,...init};return {ok:true,json:async()=>snapshot};}});
  const run=source=>vm.runInContext(source,context);
  run(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  run(client);
  assert.match(root.innerHTML,/Nome cadastrado/);
  assert.doesNotMatch(root.innerHTML,/Contas de teste|2027/);
  await handlers.submit({preventDefault(){},target:{id:'login-form'},submitter:{disabled:false}});
  assert.equal(lastRequest.url,'https://api.example/login');
  assert.deepEqual(JSON.parse(lastRequest.body),{name:'Coord Teste',password:'Senha-Teste'});
  assert.match(root.innerHTML,/Fevereiro de 2028/);
  assert.match(header.innerHTML,/Área de servidor/);
  run('switchRole(false); openView("calendar");');
  assert.match(root.innerHTML,/Calendário de fevereiro de 2028/);
  assert.match(root.innerHTML,/29\/02/);
  assert.doesNotMatch(root.innerHTML,/30\/02|Relógio do teste/);
  run("state.reportNotices=[{day:7,endDay:15,text:'Novena',time:'',place:'Matriz'}]; day=7; render()");
  assert.match(root.innerHTML,/data-day="7" >7<small>Evento/);
  assert.match(root.innerHTML,/07\/02 a 15\/02 · Matriz/);
  assert.equal(run('eventsOn(15).length'),1);
  assert.equal(run('eventsOn(16).length'),0);
  snapshot.account={name:'Eric',admin:true,role:'Cerimoniários',manages:['Coroinhas','Acólitos']};
  snapshot.people=[{name:'Maria',role:'Coroinhas'},{name:'João',role:'Acólitos'}];
  context.youthSnapshot=snapshot;
  run("applySnapshot(youthSnapshot); switchRole(true); day=6; openView('schedule')");
  assert.match(root.innerHTML,/Escolher coroinha<select[^<]*<option[^>]*>Selecione o nome<\/option><option>Maria/);
  assert.match(root.innerHTML,/Escolher acólito<select[^<]*<option[^>]*>Selecione o nome<\/option><option>João/);
  assert.match(root.innerHTML,/data-schedule-mass="6-1"/);
  assert.equal(run('reminderPanel()'),'');
  for (const role of ['Guardiãs','Cerimoniários']){
    snapshot.account.manages=[role];
    snapshot.people=[{name:'Ana',role}];
    snapshot.state.serverTime=-10;
    snapshot.state.assignments={'1-0':['Ana']};
    snapshot.state.contacts={Ana:'5511999990000'};
    run("applySnapshot(youthSnapshot); switchRole(true); openView('whatsapp')");
    assert.match(root.innerHTML,/Lembretes da véspera · 01\/02/);
    assert.match(decodeURIComponent(root.innerHTML),/urgência familiar ou médica/);
    assert.match(root.innerHTML,/wa.me\/5511999990000/);
  }
  snapshot.period=createPeriod('2027-01');
  snapshot.state.reportNotices=[{day:15,text:'Solenidade de exemplo',time:'19:00',place:'Matriz'}];
  for (const [admin,role,view] of [[true,'Cerimoniários','schedule'],[true,'Coroinhas','schedule'],[false,'Guardiãs','availability'],[false,'Acólitos','calendar']]){
    snapshot.account={name:'Pessoa',role,admin,manages:admin && role==='Coroinhas' ? ['Coroinhas','Acólitos'] : admin ? [role] : []};
    run(`applySnapshot(youthSnapshot); switchRole(${admin}); day=15; openView('${view}')`);
    assert.match(root.innerHTML,/data-day="15" >15<small>Evento/);
    assert.match(root.innerHTML,/Solenidade de exemplo/);
    assert.match(root.innerHTML,/15\/01 · 19:00 · Matriz/);
  }
  snapshot.people=[{name:'Ana',role:'Guardiãs'},{name:'Bia',role:'Guardiãs'},{name:'João',role:'Acólitos'}];
  snapshot.state.assignments={'3-0':['Ana','Bia','João']};
  for (const role of ['Guardiãs','Cerimoniários']){
    snapshot.account={name:'Pessoa',role,admin:false,manages:[]};
    run("applySnapshot(youthSnapshot); switchRole(false); day=3; render()");
    const first=root.innerHTML.split('data-choice="3-0"')[1].split('</label>')[0];
    assert.match(first,/Guardiãs \(2\/2\)<\/strong> · Ana, Bia/);
    assert.match(first,/Acólitos \(1\/4\)<\/strong> · João/);
    if (role==='Guardiãs') assert.match(first,/disabled[\s\S]*Guardiãs · Sem vagas/);
    else assert.match(first,/Cerimoniários · 2 vagas livres/);
  }
  run("state.signupOpen=false; render()");
  assert.match(root.innerHTML,/Disponibilidade fechada/);
  assert.doesNotMatch(root.innerHTML,/data-action="(?:save|join-mass|leave-mass)"|data-choice=/);
  assert.match(root.innerHTML,/data-tab="mine"/);
});
