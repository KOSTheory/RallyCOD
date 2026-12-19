import {createRequire} from 'node:module';
import {createCoordinator} from '../src/server.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const app=createCoordinator({port:0,dbPath:':memory:'});
const {port}=await app.listen();
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
try{
 const contexts=await Promise.all([browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']}),browser.newContext({viewport:{width:1280,height:800},permissions:['clipboard-read','clipboard-write']})]);
 const pages=await Promise.all(contexts.map(c=>c.newPage()));
 const [a,b]=pages;
 const errors=[];
 pages.forEach(p=>p.on('pageerror',e=>errors.push(e.message)));
 for(let i=0;i<2;i++){
  const p=pages[i];await p.goto('http://127.0.0.1:'+port);await p.getByLabel('Display name').fill(i?'Bravo':'Alpha');await p.getByRole('button',{name:'Connect',exact:true}).click();await p.getByRole('heading',{name:'Session lobby'}).waitFor();
  await p.getByRole('button',{name:'Game installations'}).click();
  await p.getByRole('button',{name:'Simulate installation'}).first().click();
  await p.getByRole('button',{name:'Session lobby'}).click();
 }
 await a.getByRole('button',{name:'Create lobby'}).click();
 await a.locator('.code').waitFor();const code=await a.locator('.code').innerText();
 await b.getByLabel('Lobby code').fill(code);await b.getByRole('button',{name:'Join lobby'}).click();
 await a.getByText('Private · 2/8').waitFor();
 await a.getByRole('button',{name:'Start voting'}).click();
 for(const text of ['Call of Duty 4: Modern Warfare','Team Deathmatch','Crash']){
   for(const p of pages)await p.getByRole('button',{name:new RegExp(text+' ·')}).click();
 }
 await a.getByRole('heading',{name:'Host election'}).waitFor();
 await a.getByLabel('Ping (ms)').fill('10');await a.getByRole('button',{name:'Volunteer'}).click();
 await b.getByRole('button',{name:'Pass',exact:true}).click();
 await a.getByRole('heading',{name:'Prepare the session'}).waitFor();
 for(const p of pages)await p.getByRole('button',{name:'Simulate running game'}).click();
 await a.getByLabel('Private server IPv4:port').fill('192.168.1.10:28960');await a.getByRole('button',{name:'Session is up'}).click();
 for(const p of pages)await p.getByRole('button',{name:'I’m Loaded / Join Session'}).click();
 await a.getByRole('heading',{name:'Session in progress'}).waitFor();
 await a.getByLabel('Score (e.g. 75 - 60)').fill('75 - 60');
 await a.getByRole('checkbox',{name:'Alpha'}).check();
 await a.getByRole('button',{name:'Submit for confirmation'}).click();
 for(const p of pages)await p.getByRole('button',{name:'Confirm results'}).click();
 await a.getByRole('heading',{name:'Session complete'}).waitFor();
 await a.getByRole('button',{name:'View profile'}).click();
 await a.getByText('Level 1 · 150 total XP').waitFor();
 await b.getByRole('button',{name:'Global profile'}).click();await b.getByText('Level 1 · 100 total XP').waitFor();
 // Practice mode: convert a waiting private lobby, then exercise the same UI with no peer.
 await a.getByRole('button',{name:'Session lobby'}).click();
 await a.getByRole('button',{name:'Leave lobby'}).click();
 await a.getByRole('button',{name:'Create lobby'}).click();
 await a.getByRole('heading',{name:'Waiting for your party'}).waitFor();
 await a.getByRole('button',{name:'Start solo test'}).click();
 for(const text of ['Call of Duty 4: Modern Warfare','Team Deathmatch','Crash']){
   await a.getByRole('button',{name:text,exact:true}).click();
 }
 await a.getByRole('button',{name:'Host solo test'}).click();
 await a.getByRole('button',{name:'Simulate game ready'}).click();
 await a.getByRole('button',{name:'Mark test session ready'}).click();
 await a.getByRole('button',{name:'I’m Loaded / Continue Test'}).click();
 await a.getByRole('heading',{name:'Solo test in progress'}).waitFor();
 await a.getByLabel('Score (e.g. 75 - 60)').fill('75 - 60');
 await a.getByRole('checkbox',{name:'Alpha'}).check();
 await a.getByRole('button',{name:'Submit for confirmation'}).click();
 await a.getByRole('button',{name:'Confirm test results'}).click();
 await a.getByRole('heading',{name:'Solo test complete'}).waitFor();
 await a.getByRole('button',{name:'Finish test'}).click();
 await a.getByRole('heading',{name:'Solo test',exact:true}).waitFor();
 await a.getByRole('button',{name:'Global profile'}).click();
 await a.getByText('Level 1 · 150 total XP').waitFor();
 if(errors.length)throw Error(errors.join('\n'));
 console.log('Browser smoke: two independent browser profiles completed a real coordinator session; a solo practice session did not award additional XP.');
}finally{await browser.close();await app.close();}
