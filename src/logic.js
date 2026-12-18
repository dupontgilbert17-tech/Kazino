'use strict';
/* Shared Kazino rules (server + browser). Ha's rules, Dec 8 2026. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.KazinoLogic = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  const SUITS = ['♠','♥','♦','♣'];
  const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const tableValue = c => c.rank === 'A' ? 1 : c.rank === 'J' ? 11 : c.rank === 'Q' ? 12 : c.rank === 'K' ? 13 : Number(c.rank);
  const handValue = c => c.rank === 'A' ? 14 : tableValue(c);
  function deck() { const d=[]; for (const s of SUITS) for (const r of RANKS) d.push({id:r+s,suit:s,rank:r}); return d; }
  function shuffle(d, rng=Math.random) { d=[...d]; for(let i=d.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[d[i],d[j]]=[d[j],d[i]];} return d; }
  let uid=1; const nid=p=>p+(uid++)+'_'+Math.random().toString(36).slice(2,7);
  function newGame(opts={}) {
    const dealOption = opts.dealOption===2?2:1, starter = opts.starter===1?1:0;
    const d = shuffle(opts.deck || deck(), opts.rng);
    const st={status:'playing',dealOption,starter,turn:starter,deck:d,hands:[[],[]],table:[],captured:[[],[]],lastCapture:null,round:1,winner:null,draw:false,finishReason:null,matchScore:opts.matchScore||[0,0],moveCount:0,deadline:Date.now()+60000};
    if(dealOption===1){ for(let i=0;i<4;i++) st.table.push({id:nid('t'),kind:'card',card:st.deck.pop()}); deal(st,6); }
    else deal(st,8);
    return st;
  }
  function deal(st,n){ for(let i=0;i<n;i++) for(let p=0;p<2;p++) if(st.deck.length) st.hands[p].push(st.deck.pop()); }
  function clone(st){ return JSON.parse(JSON.stringify(st)); }
  function err(code,msg){ const e=new Error(msg||code); e.code=code; return e; }
  // Can loose cards be partitioned into groups each summing to v?
  // Single matching card = group; sum groups may not repeat a value (Q cannot take 6+6).
  function canPartition(cards,v){
    if(!cards.length) return false;
    const vals=cards.map(tableValue);
    function rec(rest){
      if(!rest.length) return true;
      const first=rest[0], others=rest.slice(1);
      // try every subset of others completing a group with first
      const n=others.length;
      for(let mask=0;mask<(1<<n);mask++){
        const group=[first], rem=[];
        for(let i=0;i<n;i++) (mask>>i&1?group:rem).push(others[i]);
        const sum=group.reduce((a,b)=>a+b,0);
        if(sum!==v) continue;
        if(group.length>1 && new Set(group).size!==group.length) continue; // no identical pair as sum
        if(rec(rem)) return true;
      }
      return false;
    }
    return rec(vals);
  }
  function applyMove(input, player, move){
    const st=clone(input);
    if(st.status!=='playing') throw err('GAME_NOT_PLAYING');
    if(st.turn!==player) throw err('NOT_YOUR_TURN');
    const hand=st.hands[player], idx=hand.findIndex(c=>c.id===move.cardId);
    if(idx<0) throw err('CARD_NOT_IN_HAND');
    const card=hand[idx], hv=handValue(card);
    const selIds=move.tableIds||[];
    const sel=selIds.map(id=>st.table.find(t=>t.id===id));
    if(sel.some(x=>!x)) throw err('TABLE_ITEM_NOT_FOUND');
    if(move.type==='trail'){
      if(sel.length) throw err('BAD_MOVE','Trail takes no table selection');
      hand.splice(idx,1); st.table.push({id:nid('t'),kind:'card',card});
    } else if(move.type==='capture'){
      if(!sel.length) throw err('BAD_MOVE','Select cards to capture');
      const builds=sel.filter(t=>t.kind==='build'), loose=sel.filter(t=>t.kind==='card');
      if(builds.some(b=>b.value!==hv)) throw err('BAD_CAPTURE','Build value must match your card');
      // An ace in hand (14) also captures a loose ace on the table by matching rank.
      const looseCards=loose.map(t=>t.card);
      const aceMatch=card.rank==='A'&&looseCards.length>0&&looseCards.every(c=>c.rank==='A');
      if(loose.length && !aceMatch && !canPartition(looseCards,hv)) throw err('BAD_CAPTURE','Selected cards do not make your card value');
      hand.splice(idx,1);
      const taken=[card]; for(const t of sel){ if(t.kind==='card') taken.push(t.card); else taken.push(...t.cards); }
      st.captured[player].push(...taken); st.lastCapture=player;
      st.table=st.table.filter(t=>!selIds.includes(t.id));
    } else if(move.type==='parye'){
      if(sel.length!==1) throw err('BAD_PARYE','Select exactly one table card or build');
      const target=sel[0], declared=Number(move.declaredValue);
      const rest=hand.filter((_,i)=>i!==idx);
      const keeps=v=>rest.some(c=>handValue(c)===v);
      let build;
      if(target.kind==='card'){
        if(target.card.rank===card.rank){ // pair-build: taken by matching card, never raised
          if(declared!==hv) throw err('BAD_PARYE','Pair build value is the matching card value');
          build={id:target.id,kind:'build',cards:[target.card,card],value:hv,owner:player,pair:true,locked:true};
        } else {
          const sum=tableValue(target.card)+tableValue(card); // ace counts 1 when building
          if(declared!==sum||sum<2||sum>14) throw err('BAD_PARYE','Declared value must equal the sum');
          build={id:target.id,kind:'build',cards:[target.card,card],value:sum,owner:player,pair:false,locked:false};
        }
      } else {
        if(target.pair) throw err('BAD_PARYE','A pair build cannot be raised');
        if(target.locked&&hv!==target.value) throw err('BAD_PARYE','A reinforced build is locked and cannot be transformed');
        if(target.owner===player&&hv!==target.value) throw err('BAD_PARYE','You cannot raise your own build');
        let value;
        if(hv===target.value) value=target.value;              // equal card keeps value (10+10 stays 10, 12+Q stays 12)
        else value=target.value+tableValue(card);               // opponent transforms with any card: 8+2 becomes 10, ace adds 1
        if(declared!==value||value>14) throw err('BAD_PARYE','Declared value does not match');
        build={...target,cards:[...target.cards,card],value,owner:player,locked:!!target.locked||hv===target.value}; // equal card reinforces and locks against later ace transform
      }
      if(!keeps(build.value)) throw err('BAD_PARYE','You must keep a card worth the build value');
      hand.splice(idx,1);
      st.table=st.table.map(t=>t.id===target.id?build:t);
    } else throw err('BAD_MOVE','Unknown move type');
    st.moveCount++;
    advance(st,player);
    return st;
  }
  function advance(st,player){
    if(!st.hands[0].length && !st.hands[1].length){
      if(st.deck.length){ st.round++; deal(st,6); }
      else return finish(st);
    }
    st.turn=1-player; st.deadline=Date.now()+60000;
  }
  function finish(st){
    if(st.table.length && st.lastCapture!==null){
      for(const t of st.table) st.captured[st.lastCapture].push(...(t.kind==='card'?[t.card]:t.cards));
      st.table=[];
    }
    st.status='finished'; st.finishReason='cards';
    const a=st.captured[0].length,b=st.captured[1].length;
    st.winner=a===b?null:(a>b?0:1); st.draw=a===b;
    if(st.winner!==null) st.matchScore[st.winner]++;
    return st;
  }
  function forfeit(input,loser,reason='forfeit'){
    const st=clone(input); if(st.status==='finished') return st;
    st.status='finished'; st.winner=1-loser; st.draw=false; st.finishReason=reason; st.matchScore[st.winner]++; return st;
  }
  function agreeDraw(input){ const st=clone(input); st.status='finished'; st.winner=null; st.draw=true; st.finishReason='draw'; return st; }
  // Enumerate legal moves (for AI + hints). Captures: maximal loose subsets via partition search is
  // expensive; use greedy group finding per hand card plus all matching builds.
  function captureOptions(st,player){
    const out=[];
    for(const card of st.hands[player]){
      const hv=handValue(card);
      const builds=st.table.filter(t=>t.kind==='build'&&t.value===hv);
      const loose=st.table.filter(t=>t.kind==='card');
      // find disjoint groups greedily, largest first
      const used=new Set(), groups=[];
      let changed=true;
      while(changed){ changed=false;
        const avail=loose.filter(t=>!used.has(t.id));
        // search subsets summing to hv, prefer larger
        let best=null;
        const n=Math.min(avail.length,12);
        for(let mask=1;mask<(1<<n);mask++){
          const sub=avail.slice(0,n).filter((_,i)=>mask>>i&1);
          const vals=sub.map(t=>tableValue(t.card));
          if(vals.reduce((a,b)=>a+b,0)!==hv) continue;
          if(sub.length>1&&new Set(vals).size!==vals.length) continue;
          if(!best||sub.length>best.length) best=sub;
        }
        if(best){ groups.push(best); best.forEach(t=>used.add(t.id)); changed=true; }
      }
      let looseSel=groups.flat();
      if(card.rank==='A'){ const aces=loose.filter(t=>t.card.rank==='A'&&!looseSel.includes(t)); looseSel=[...looseSel,...aces]; }
      if(looseSel.length||builds.length){
        const ids=[...looseSel.map(t=>t.id),...builds.map(t=>t.id)];
        const count=1+looseSel.length+builds.reduce((a,b)=>a+b.cards.length,0);
        out.push({type:'capture',cardId:card.id,tableIds:ids,count});
      }
    }
    return out;
  }
  function aiMove(st,player,level=2,rng=Math.random){
    const caps=captureOptions(st,player).sort((a,b)=>b.count-a.count);
    const hand=st.hands[player];
    const trails=hand.map(c=>({type:'trail',cardId:c.id,tableIds:[],count:0}));
    // simple parye: build toward a kept card
    const paryes=[];
    for(const card of hand) for(const t of st.table){
      if(t.kind!=='card'||t.card.rank===card.rank) continue;
      const sum=tableValue(t.card)+tableValue(card);
      if(sum>=7&&sum<=14&&hand.some(c=>c!==card&&handValue(c)===sum)) paryes.push({type:'parye',cardId:card.id,tableIds:[t.id],declaredValue:sum,count:2});
    }
    if(level===1){ const all=[...caps,...paryes,...trails]; return all[Math.floor(rng()*all.length)]; }
    if(caps.length&&(level===3||caps[0].count>=3||rng()<0.8)) return caps[0];
    if(paryes.length&&rng()<(level===3?0.7:0.4)) return paryes[Math.floor(rng()*paryes.length)];
    if(caps.length) return caps[0];
    // trail lowest card, avoid giving away a build value the opponent may hold (hard: avoid 7-14 gifts)
    const sorted=[...trails].sort((a,b)=>handValue(hand.find(c=>c.id===a.cardId))-handValue(hand.find(c=>c.id===b.cardId)));
    return level===3?sorted[0]:sorted[Math.floor(rng()*Math.min(3,sorted.length))];
  }
  function elo(a,b,scoreA){ const ea=1/(1+Math.pow(10,(b-a)/400)); const d=Math.round(32*(scoreA-ea)); return [a+d,b-d]; }
  return {deck,shuffle,newGame,applyMove,forfeit,agreeDraw,captureOptions,aiMove,canPartition,tableValue,handValue,elo};
});
