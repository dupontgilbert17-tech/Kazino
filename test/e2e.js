'use strict';
/* Smoke test: spawns server on a test port with in-memory storage. */
const {spawn}=require('child_process');const assert=require('node:assert');
const PORT=3199,BASE=`http://127.0.0.1:${PORT}`;
const srv=spawn('node',['src/server.js'],{cwd:__dirname+'/..',env:{...process.env,PORT:String(PORT),DATABASE_URL:''},stdio:'pipe'});
async function api(action,body){const r=await fetch(`${BASE}/api/${action}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json();assert.ok(r.ok,action+' '+JSON.stringify(j));return j;}
(async()=>{
 try{
  for(let i=0;i<50;i++){try{const r=await fetch(BASE+'/health');if(r.ok)break;}catch(e){}await new Promise(r=>setTimeout(r,200));}
  const h=await (await fetch(BASE+'/health')).json();assert.equal(h.ok,true);console.log('health',h);
  const A={playerToken:'token-alice-123',name:'Alice',language:'ht'},B={playerToken:'token-bob-456',name:'Bob',language:'en'};
  const photo='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  let prof=await api('updateprofile',{...A,avatarPhoto:photo});
  assert.equal(prof.profile.avatarPhoto,photo,'photo saved');
  prof=await api('getprofile',A);assert.equal(prof.profile.avatarPhoto,photo,'photo read back');
  const badPhoto=await fetch(BASE+'/api/updateprofile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...A,avatarPhoto:'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='})});
  assert.equal(badPhoto.status,400,'invalid photo rejected');
  const room=await api('createroom',{...A,dealOption:1});
  assert.equal(room.players[0].avatarPhoto,photo,'photo in room player data');assert.equal(room.status,'waiting');console.log('room',room.code);
  const joined=await api('joinroom',{...B,code:room.code});assert.equal(joined.status,'playing');assert.equal(joined.game.hands[1].length,6);
  assert.ok(joined.game.hands[0].every(c=>c===null),'opponent hand hidden');
  let st=await api('getroomstate',{...A,code:room.code});
  const card=st.game.hands[0][0];
  st=await api('makemove',{...A,code:room.code,move:{type:'trail',cardId:card.id,tableIds:[]}});
  assert.equal(st.game.turn,1);console.log('move ok, turn passed');
  st=await api('sendchat',{...B,code:room.code,text:'Bonjou!'});assert.equal(st.chat.at(-1).text,'Bonjou!');
  st=await api('offerdraw',{...B,code:room.code});assert.equal(st.drawOfferBy,1);
  st=await api('acceptdraw',{...A,code:room.code});assert.equal(st.status,'finished');assert.equal(st.game.draw,true);
  st=await api('requestrematch',{...A,code:room.code});
  st=await api('requestrematch',{...B,code:room.code});
  assert.equal(st.status,'playing');assert.equal(st.game.starter,1,'starter alternates');console.log('draw + rematch ok');
  const lb=await api('getleaderboard',A);assert.ok(lb.leaderboard.length>=2);
  assert.equal(lb.leaderboard.find(p=>p.name==='Alice').avatarPhoto,photo,'photo in leaderboard');console.log('leaderboard',lb.leaderboard.map(p=>p.name+':'+p.rating).join(', '));
  // Private code room must NOT be hijacked by random matchmaking.
  const priv=await api('createroom',{playerToken:'token-carol-789',name:'Carol',dealOption:1});
  assert.equal(priv.status,'waiting');assert.equal(priv.matchmaking,'private');
  // Two distinct phones tapping ▶ Kòmanse in An liy both call findmatch.
  const m=await api('findmatch',{playerToken:'token-dan-000',name:'Dan',dealOption:1});
  assert.equal(m.status,'waiting');assert.equal(m.matched,false);assert.equal(m.matchmaking,'random');
  assert.notEqual(m.code,priv.code,'random matchmaking must not join the private room');
  // Same player tapping again returns the same waiting random room.
  const mAgain=await api('findmatch',{playerToken:'token-dan-000',name:'Dan',dealOption:1});
  assert.equal(mAgain.code,m.code);assert.equal(mAgain.status,'waiting');assert.equal(mAgain.matched,false);
  const m2=await api('findmatch',{playerToken:'token-eve-111',name:'Eve',dealOption:1});
  assert.equal(m2.matched,true);assert.equal(m2.code,m.code,'both phones land in the same game');
  assert.equal(m2.status,'playing');assert.equal(m2.seat,1);
  const mState=await api('getroomstate',{playerToken:'token-dan-000',name:'Dan',code:m.code});
  assert.equal(mState.status,'playing');assert.equal(mState.players[1].name,'Eve');
  // Carol's private room is still waiting and joinable by code.
  const privState=await api('getroomstate',{playerToken:'token-carol-789',name:'Carol',code:priv.code});
  assert.equal(privState.status,'waiting');assert.equal(privState.matchmaking,'private');
  const privJoined=await api('joinroom',{playerToken:'token-frank-222',name:'Frank',code:priv.code});
  assert.equal(privJoined.status,'playing');assert.equal(privJoined.code,priv.code);
  // Simultaneous taps must not create two separate waiting rooms.
  const [g1,g2]=await Promise.all([
    api('findmatch',{playerToken:'token-gina-333',name:'Gina',dealOption:1}),
    api('findmatch',{playerToken:'token-hank-444',name:'Hank',dealOption:1})]);
  assert.equal(g1.code,g2.code,'simultaneous findmatch taps share one room');
  assert.ok([g1,g2].some(r=>r.matched===true&&r.status==='playing'));
  console.log('matchmaking ok: two findmatch phones matched, private room untouched');
  prof=await api('updateprofile',{...A,avatarPhoto:null});
  assert.equal(prof.profile.avatarPhoto,null,'photo removed');
  const page=await (await fetch(BASE+'/')).text();assert.ok(page.includes('KAZINO'));
  assert.ok(page.includes('id="photofile"')&&page.includes('choosePhoto'),'photo picker in client');
  assert.ok(page.includes('id="createroom"')&&page.includes('createRoom'),'private room button in client');
  assert.ok(page.includes("mode==='online'){try{room=await api('findmatch'"),'An liy start uses random matchmaking');
  console.log('photo save/read/leaderboard/remove ok');
  console.log('client served');
  console.log('E2E OK');
 }finally{srv.kill();}
})().catch(e=>{console.error(e);srv.kill();process.exit(1);});
