'use strict';
const path=require('path');
const express=require('express');
const L=require('./logic');
const db=require('./db');
const app=express();
app.use(express.json({limit:'256kb'}));
app.use(express.static(path.join(__dirname,'..','public')));
app.get('/logic.js',(_req,res)=>res.sendFile(path.join(__dirname,'logic.js')));
app.get('/health',(_req,res)=>res.json({ok:true,service:'kazino-online',storage:db.pool?'postgres':'memory'}));

const clean=(s,n)=>String(s||'').trim().slice(0,n);
function bad(res,code,msg,status=400){return res.status(status).json({error:{code,message:msg||code}});}
function code(){const a='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=a[Math.floor(Math.random()*a.length)];return s;}
const PHOTO_RE=/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
function validPhoto(v){return v===null||(typeof v==='string'&&v.length<=180000&&PHOTO_RE.test(v));}
function pubProfile(p){return p?{name:p.name,avatar:p.avatar,avatarPhoto:validPhoto(p.avatarPhoto||null)?(p.avatarPhoto||null):null,language:p.language,rating:p.rating,wins:p.wins,losses:p.losses,draws:p.draws}:null;}
function view(room,seat){
  const g=room.game;
  return {code:room.code,status:room.status,seat,dealOption:room.dealOption,matchmaking:room.matchmaking==='random'?'random':'private',
    players:room.players.map(pubProfile),chat:room.chat.slice(-50),
    drawOfferBy:room.drawOfferBy,rematch:room.rematch,createdAt:room.createdAt,
    game:g?{...g,hands:g.hands.map((h,i)=>i===seat?h:h.map(()=>null)),handCounts:g.hands.map(h=>h.length),deckCount:g.deck.length,deck:undefined,capturedCounts:g.captured.map(c=>c.length),captured:undefined}:null};
}
async function profileFrom(b,allowPhoto=false){ if(!b.playerToken||String(b.playerToken).length<8) throw Object.assign(new Error('playerToken required'),{code:'BAD_TOKEN',status:400});
  let avatarPhoto;
  if(allowPhoto&&Object.prototype.hasOwnProperty.call(b,'avatarPhoto')){
    if(!validPhoto(b.avatarPhoto)) throw Object.assign(new Error('Invalid photo'),{code:'BAD_PHOTO',status:400});
    avatarPhoto=b.avatarPhoto;
  }
  return db.getProfile(b.playerToken,clean(b.name,24)||undefined,clean(b.avatar,8)||undefined,['ht','fr','en','es'].includes(b.language)?b.language:undefined,avatarPhoto); }
async function settle(room){
  if(room.status!=='finished'||room.settled||!room.players[1])return;
  room.settled=true;
  const [a,b]=room.players;
  if(room.game.draw){a.draws++;b.draws++;}
  else{const w=room.game.winner;const [ra,rb]=L.elo(a.rating,b.rating,w===0?1:0);a.rating=ra;b.rating=rb;room.players[w].wins++;room.players[1-w].losses++;}
  await db.saveProfile(a);await db.saveProfile(b);
}
async function checkClock(room){
  if(room.status==='playing'&&room.game&&Date.now()>room.game.deadline+2000){
    room.game=L.forfeit(room.game,room.game.turn,'timeout');room.status='finished';await settle(room);await db.saveRoom(room);
  }
}
async function roomFor(b){
  const room=await db.getRoom(clean(b.code,12).toUpperCase());
  if(!room) throw Object.assign(new Error('Room not found'),{code:'ROOM_NOT_FOUND',status:404});
  const h=db.hash(b.playerToken||'');
  const seat=room.tokens.indexOf(h);
  if(seat<0) throw Object.assign(new Error('Not a player in this room'),{code:'NOT_IN_ROOM',status:403});
  await checkClock(room); return {room,seat};
}
const WAITING_ROOM_TTL_MS=5*60*1000;
function roomLastSeen(room){const t=new Date(room.lastSeenAt||room.createdAt).getTime();return Number.isFinite(t)?t:0;}
function isStaleWaitingRoom(room){return room.status==='waiting'&&Date.now()-roomLastSeen(room)>WAITING_ROOM_TTL_MS;}
async function newRoom(profile,token,dealOption,matchmaking='private'){
  let c; do{c=code();}while(await db.getRoom(c));
  const now=new Date().toISOString();
  const room={code:c,status:'waiting',matchmaking:matchmaking==='random'?'random':'private',dealOption:dealOption===2?2:1,tokens:[db.hash(token)],players:[profile,null],game:null,chat:[],drawOfferBy:null,rematch:[false,false],settled:false,createdAt:now,lastSeenAt:now};
  await db.saveRoom(room);return room;
}
// Serialize matchmaking in this process so two phones tapping at the same
// moment cannot both scan an empty queue and create separate waiting rooms.
let findMatchQueue=Promise.resolve();
function withFindMatchLock(fn){
  const run=findMatchQueue.then(fn,fn);
  findMatchQueue=run.then(()=>undefined,()=>undefined);
  return run;
}
async function startGame(room,starter=0,matchScore=[0,0]){
  room.game=L.newGame({dealOption:room.dealOption,starter,matchScore});room.status='playing';room.drawOfferBy=null;room.rematch=[false,false];room.settled=false;
  await db.saveRoom(room);
}
const actions={
  async getprofile(b){return {profile:pubProfile(await profileFrom(b))};},
  async updateprofile(b){const p=await profileFrom(b,true);await db.saveProfile(p);return {profile:pubProfile(p)};},
  async getleaderboard(b){await profileFrom(b);return {leaderboard:(await db.leaderboard(Math.min(100,Number(b.limit)||50))).map(pubProfile)};},
  async createroom(b){const p=await profileFrom(b);const room=await newRoom(p,b.playerToken,Number(b.dealOption),'private');return view(room,0);},
  async joinroom(b){
    const p=await profileFrom(b);const room=await db.getRoom(clean(b.code,12).toUpperCase());
    if(!room)throw Object.assign(new Error('Room not found'),{code:'ROOM_NOT_FOUND',status:404});
    if(room.status!=='waiting')throw Object.assign(new Error('Room already started'),{code:'ROOM_STARTED',status:409});
    if(room.tokens[0]===db.hash(b.playerToken))return view(room,0);
    room.tokens[1]=db.hash(b.playerToken);room.players[1]=p;await startGame(room,0);return view(room,1);
  },
  async findmatch(b){
    const p=await profileFrom(b);
    return withFindMatchLock(async()=>{
      const ownHash=db.hash(b.playerToken);
      // waitingRooms() returns random-matchmaking rooms only. Private
      // code rooms (including legacy rooms with no flag) are never hijacked.
      for(const room of await db.waitingRooms()){
        if(room.matchmaking!=='random')continue;
        if(isStaleWaitingRoom(room)){await db.deleteRoom(room.code);continue;}
        if(room.tokens[0]===ownHash){
          room.lastSeenAt=new Date().toISOString();await db.saveRoom(room);
          return {...view(room,0),matched:false};
        }
        room.tokens[1]=ownHash;room.players[1]=p;room.lastSeenAt=new Date().toISOString();
        await startGame(room,0);return {...view(room,1),matched:true};
      }
      const room=await newRoom(p,b.playerToken,Number(b.dealOption),'random');
      return {...view(room,0),matched:false};
    });
  },
  async getroomstate(b){const {room,seat}=await roomFor(b);
    // Heartbeat for a waiting random room: polling keeps it matchable,
    // while an abandoned room expires after WAITING_ROOM_TTL_MS.
    if(room.status==='waiting'&&room.matchmaking==='random'&&seat===0&&Date.now()-roomLastSeen(room)>30000){
      room.lastSeenAt=new Date().toISOString();await db.saveRoom(room);
    }
    return view(room,seat);},
  async makemove(b){const {room,seat}=await roomFor(b);
    if(room.status!=='playing')throw Object.assign(new Error('Game not playing'),{code:'GAME_NOT_PLAYING',status:409});
    room.game=L.applyMove(room.game,seat,b.move||{});room.drawOfferBy=null;
    if(room.game.status==='finished'){room.status='finished';await settle(room);}
    await db.saveRoom(room);return view(room,seat);},
  async sendchat(b){const {room,seat}=await roomFor(b);const text=clean(b.text,200);
    if(!text)throw Object.assign(new Error('Empty message'),{code:'BAD_CHAT',status:400});
    room.chat.push({seat,name:room.players[seat].name,text,createdAt:new Date().toISOString()});await db.saveRoom(room);return view(room,seat);},
  async offerdraw(b){const {room,seat}=await roomFor(b);
    if(room.status!=='playing')throw Object.assign(new Error('Game not playing'),{code:'GAME_NOT_PLAYING',status:409});
    if(room.drawOfferBy===1-seat){room.game=L.agreeDraw(room.game);room.status='finished';room.drawOfferBy=null;await settle(room);}
    else room.drawOfferBy=seat;
    await db.saveRoom(room);return view(room,seat);},
  async acceptdraw(b){const {room,seat}=await roomFor(b);
    if(room.drawOfferBy!==1-seat)throw Object.assign(new Error('No draw offer'),{code:'NO_DRAW_OFFER',status:409});
    room.game=L.agreeDraw(room.game);room.status='finished';room.drawOfferBy=null;await settle(room);await db.saveRoom(room);return view(room,seat);},
  async declinedraw(b){const {room,seat}=await roomFor(b);if(room.drawOfferBy===1-seat)room.drawOfferBy=null;await db.saveRoom(room);return view(room,seat);},
  async requestrematch(b){const {room,seat}=await roomFor(b);
    if(room.status!=='finished')throw Object.assign(new Error('Game not finished'),{code:'NOT_FINISHED',status:409});
    room.rematch[seat]=true;
    if(room.rematch[0]&&room.rematch[1])await startGame(room,1-room.game.starter,room.game.matchScore);
    else await db.saveRoom(room);
    return view(room,seat);},
  async leaveroom(b){const {room,seat}=await roomFor(b);
    if(room.status==='waiting'){await db.deleteRoom(room.code);return {left:true};}
    if(room.status==='playing'){room.game=L.forfeit(room.game,seat,'leave');room.status='finished';await settle(room);await db.saveRoom(room);}
    return view(room,seat);}
};
app.post('/api/:action',async(req,res)=>{
  const fn=actions[req.params.action];
  if(!fn)return bad(res,'UNKNOWN_ACTION','Unknown action',404);
  try{res.json(await fn(req.body||{}));}
  catch(e){bad(res,e.code||'ERROR',e.message,e.status||400);}
});
app.get('*',(_req,res)=>res.sendFile(path.join(__dirname,'..','public','index.html')));
const port=Number(process.env.PORT||3000);
if(require.main===module){db.migrate().then(()=>app.listen(port,()=>console.log('kazino-online on',port,db.pool?'(postgres)':'(memory fallback)'))).catch(e=>{console.error(e);process.exit(1);});}
module.exports=app;
