'use strict';
const crypto=require('crypto');
const hash=t=>crypto.createHash('sha256').update(String(t)).digest('hex');
let pool=null;
if(process.env.DATABASE_URL){
  const {Pool}=require('pg');
  const local=/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
  pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:local||process.env.DATABASE_SSL==='false'?false:{rejectUnauthorized:false},max:10});
  pool.on('error',e=>console.error('pg pool error',e.message));
}
const mem={profiles:new Map(),rooms:new Map()};
async function migrate(){
  if(!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS kazino_profiles(token_hash TEXT PRIMARY KEY,name TEXT NOT NULL,avatar TEXT,language TEXT DEFAULT 'ht',rating INT DEFAULT 1000,wins INT DEFAULT 0,losses INT DEFAULT 0,draws INT DEFAULT 0,updated_at TIMESTAMPTZ DEFAULT now());
  CREATE TABLE IF NOT EXISTS kazino_rooms(code TEXT PRIMARY KEY,state JSONB NOT NULL,updated_at TIMESTAMPTZ DEFAULT now());`);
}
async function getProfile(token,name,avatar,language){
  const h=hash(token);
  if(!pool){ let p=mem.profiles.get(h); if(!p){p={tokenHash:h,name:name||'Jwè',avatar:avatar||'🂡',language:language||'ht',rating:1000,wins:0,losses:0,draws:0};mem.profiles.set(h,p);} if(name)p.name=name; if(avatar)p.avatar=avatar; if(language)p.language=language; return p; }
  await pool.query(`INSERT INTO kazino_profiles(token_hash,name,avatar,language) VALUES($1,$2,$3,$4)
    ON CONFLICT(token_hash) DO UPDATE SET name=COALESCE($2,kazino_profiles.name),avatar=COALESCE($3,kazino_profiles.avatar),language=COALESCE($4,kazino_profiles.language),updated_at=now()`,
    [h,name||'Jwè',avatar||'🂡',language||'ht']);
  const {rows}=await pool.query('SELECT token_hash AS "tokenHash",name,avatar,language,rating,wins,losses,draws FROM kazino_profiles WHERE token_hash=$1',[h]);
  return rows[0];
}
async function saveProfile(p){
  if(!pool){mem.profiles.set(p.tokenHash,p);return;}
  await pool.query('UPDATE kazino_profiles SET name=$2,avatar=$3,language=$4,rating=$5,wins=$6,losses=$7,draws=$8,updated_at=now() WHERE token_hash=$1',
    [p.tokenHash,p.name,p.avatar,p.language,p.rating,p.wins,p.losses,p.draws]);
}
async function leaderboard(limit=50){
  if(!pool) return [...mem.profiles.values()].sort((a,b)=>b.rating-a.rating).slice(0,limit);
  const {rows}=await pool.query('SELECT name,avatar,rating,wins,losses,draws FROM kazino_profiles ORDER BY rating DESC,wins DESC LIMIT $1',[limit]);
  return rows;
}
async function getRoom(code){
  if(!pool) return mem.rooms.get(code)||null;
  const {rows}=await pool.query('SELECT state FROM kazino_rooms WHERE code=$1',[code]);
  return rows[0]?.state||null;
}
async function saveRoom(room){
  if(!pool){mem.rooms.set(room.code,JSON.parse(JSON.stringify(room)));return;}
  await pool.query(`INSERT INTO kazino_rooms(code,state) VALUES($1,$2) ON CONFLICT(code) DO UPDATE SET state=$2,updated_at=now()`,[room.code,JSON.stringify(room)]);
}
async function deleteRoom(code){ if(!pool){mem.rooms.delete(code);return;} await pool.query('DELETE FROM kazino_rooms WHERE code=$1',[code]); }
async function waitingRooms(){
  if(!pool) return [...mem.rooms.values()].filter(r=>r.status==='waiting');
  const {rows}=await pool.query("SELECT state FROM kazino_rooms WHERE state->>'status'='waiting' ORDER BY updated_at ASC LIMIT 20");
  return rows.map(r=>r.state);
}
module.exports={pool,hash,migrate,getProfile,saveProfile,leaderboard,getRoom,saveRoom,deleteRoom,waitingRooms};
