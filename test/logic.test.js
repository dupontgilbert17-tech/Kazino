'use strict';
const test=require('node:test'),assert=require('node:assert');
const L=require('../src/logic');
const C=(rank,suit='♠')=>({id:rank+suit,suit,rank});
function state(hands,table){return{status:'playing',dealOption:1,starter:0,turn:0,deck:[],hands,table:table.map((c,i)=>c.kind?c:{id:'t'+i,kind:'card',card:c}),captured:[[],[]],lastCapture:null,round:1,winner:null,draw:false,matchScore:[0,0],moveCount:0,deadline:Date.now()+60000};}
test('deal options use 52 cards',()=>{
 for(const opt of [1,2]){const g=L.newGame({dealOption:opt});const n=g.deck.length+g.hands.flat().length+g.table.length;assert.equal(n,52);}
 const g1=L.newGame({dealOption:1});assert.equal(g1.table.length,4);assert.deepEqual(g1.hands.map(h=>h.length),[6,6]);
 const g2=L.newGame({dealOption:2});assert.equal(g2.table.length,0);assert.deepEqual(g2.hands.map(h=>h.length),[8,8]);
});
test('multi-group capture 9 takes 5+4 and loose 9',()=>{
 const st=state([[C('9')],[]],[C('5'),C('4','♥'),C('9','♥')]);
 const out=L.applyMove(st,0,{type:'capture',cardId:'9♠',tableIds:['t0','t1','t2']});
 assert.equal(out.captured[0].length,4);assert.equal(out.table.length,0);
});
test('queen cannot take 6+6, pair taken by matching 7',()=>{
 assert.equal(L.canPartition([C('6'),C('6','♥')],12),false);
 const st=state([[C('7')],[]],[C('7','♥'),C('7','♦')]);
 const out=L.applyMove(st,0,{type:'capture',cardId:'7♠',tableIds:['t0','t1']});
 assert.equal(out.captured[0].length,3);
});
test('parye sum, keep-card rule, ace transform, no self-raise, equal keeps value',()=>{
 let st=state([[C('9'),C('K')],[C('A'),C('Q')]], [C('4')]);
 st=L.applyMove(st,0,{type:'parye',cardId:'9♠',tableIds:['t0'],declaredValue:13});
 assert.equal(st.table[0].value,13);
 // opponent ace transforms 13->14 keeping... opponent has Q only after ace: needs 14 keeper -> use second ace
 st.hands[1]=[C('A'),C('A','♥')];
 st=L.applyMove(st,1,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:14});
 assert.equal(st.table[0].value,14);assert.equal(st.table[0].owner,1);
 // owner cannot transform own 13->14 with an ace
 let own13=state([[C('A'),C('A','♥')],[]],[{id:'t0',kind:'build',cards:[C('9'),C('4','♥')],value:13,owner:0,pair:false}]);
 assert.throws(()=>L.applyMove(own13,0,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:14}),/own build/);
 // 10-build rule: opponent ace transforms 10->11 keeping jack; owner ace cannot; owner equal 10 stays 10
 const build10=()=>({id:'t0',kind:'build',cards:[C('6'),C('4','♥')],value:10,owner:0,pair:false});
 let opp10=state([[],[C('A'),C('J')]], [build10()]); opp10.turn=1;
 opp10=L.applyMove(opp10,1,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:11});
 assert.equal(opp10.table[0].value,11);assert.equal(opp10.table[0].owner,1);
 let ownAce10=state([[C('A'),C('J')],[]], [build10()]);
 assert.throws(()=>L.applyMove(ownAce10,0,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:11}),/own build/);
 let ownEqual10=state([[C('10'),C('10','♥')],[]], [build10()]);
 ownEqual10=L.applyMove(ownEqual10,0,{type:'parye',cardId:'10♠',tableIds:['t0'],declaredValue:10});
 assert.equal(ownEqual10.table[0].value,10);assert.equal(ownEqual10.table[0].owner,0);assert.equal(ownEqual10.table[0].cards.length,3);
 // equal card keeps 12
 let st2=state([[C('9'),C('Q')],[C('Q','♥'),C('Q','♦')]], [C('3')]);
 st2=L.applyMove(st2,0,{type:'parye',cardId:'9♠',tableIds:['t0'],declaredValue:12});
 st2=L.applyMove(st2,1,{type:'parye',cardId:'Q♥',tableIds:['t0'],declaredValue:12});
 assert.equal(st2.table[0].value,12);
});
test('pair-build cannot be raised and needs matching capture',()=>{
 let st=state([[C('7'),C('7','♣')],[C('A'),C('A','♥')]], [C('7','♥')]);
 st=L.applyMove(st,0,{type:'parye',cardId:'7♠',tableIds:['t0'],declaredValue:7});
 assert.equal(st.table[0].pair,true);
 assert.throws(()=>L.applyMove(st,1,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:8}),/pair/);
 st=L.applyMove(st,1,{type:'trail',cardId:'A♠',tableIds:[]});
 st=L.applyMove(st,0,{type:'capture',cardId:'7♣',tableIds:['t0']});
 assert.equal(st.captured[0].length,3);
});
test('ace builds on jack to 12 keeping queen',()=>{
 const st=state([[C('A'),C('Q')],[]],[C('J')]);
 const out=L.applyMove(st,0,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:12});
 assert.equal(out.table[0].value,12);
});
test('full AI game finishes, 52 captured, match score',()=>{
 let g=L.newGame({dealOption:2});let guard=0;
 while(g.status==='playing'&&guard++<200){g=L.applyMove(g,g.turn,L.aiMove(g,g.turn,3));}
 assert.equal(g.status,'finished');assert.equal(g.captured[0].length+g.captured[1].length,52);
});
test('elo 1000 vs 1000',()=>assert.deepEqual(L.elo(1000,1000,1),[1016,984]));
test('equal card reinforces and locks build against later ace transform',()=>{
 // Ha example: two 10s in hand, build 7+3=10 keeping a 10
 let st=state([[C('3'),C('10'),C('10','♥')],[C('2'),C('A'),C('J')]], [C('7')]);
 st=L.applyMove(st,0,{type:'parye',cardId:'3♠',tableIds:['t0'],declaredValue:10});
 assert.equal(st.table[0].value,10);assert.equal(st.table[0].locked,false);
 // opponent could transform but does not; trails instead
 st=L.applyMove(st,1,{type:'trail',cardId:'2♠',tableIds:[]});
 // owner places another 10: stays 10 and locks
 st=L.applyMove(st,0,{type:'parye',cardId:'10♠',tableIds:['t0'],declaredValue:10});
 assert.equal(st.table[0].value,10);assert.equal(st.table[0].locked,true);assert.equal(st.table[0].cards.length,3);
 // opponent ace transform 10->11 now rejected even keeping jack
 assert.throws(()=>L.applyMove(st,1,{type:'parye',cardId:'A♠',tableIds:['t0'],declaredValue:11}),/locked/);
 // capture by matching 10 still allowed
 let cap=state([[],[C('10','♦')]], [{id:'t0',kind:'build',cards:[C('7'),C('3','♥'),C('10','♣')],value:10,owner:0,pair:false,locked:true}]);
 cap.turn=1;
 cap=L.applyMove(cap,1,{type:'capture',cardId:'10♦',tableIds:['t0']});
 assert.equal(cap.captured[1].length,4);
});

test('ace in hand captures loose ace; any card transforms opponent build 8+2=10',()=>{
 const C=(rank,suit)=>({id:rank+suit,rank,suit});
 // Ha screenshot 1: A♣ in hand takes A♥ on table (9s stay)
 let st=state([[C('A','♣'),C('K','♦')],[C('3','♠')]], [C('9','♥'),C('9','♦'),C('A','♥')]);
 let out=L.applyMove(st,0,{type:'capture',cardId:'A♣',tableIds:['t2']});
 assert.equal(out.captured[0].length,2);assert.equal(out.table.length,2);
 // Ha screenshot 2: opponent build 8 (5+3), play 2 keeping 10 -> build becomes 10, owner flips
 const build={id:'t0',kind:'build',cards:[C('5','♣'),C('3','♦')],value:8,owner:1,pair:false,locked:false};
 st=state([[C('2','♦'),C('10','♦'),C('A','♦')],[C('4','♠')]], [build,C('9','♣'),C('K','♠')]);
 out=L.applyMove(st,0,{type:'parye',cardId:'2♦',tableIds:['t0'],declaredValue:10});
 const b=out.table.find(t=>t.id==='t0');
 assert.equal(b.value,10);assert.equal(b.owner,0);assert.equal(b.cards.length,3);assert.equal(b.locked,false);
 // owner still cannot transform own build with a 2
 const own={...build,owner:0};
 st=state([[C('2','♦'),C('10','♦')],[C('4','♠')]], [own]);
 assert.throws(()=>L.applyMove(st,0,{type:'parye',cardId:'2♦',tableIds:['t0'],declaredValue:10}));
 // locked build still cannot be transformed by a 2
 const locked={...build,locked:true};
 st=state([[C('2','♦'),C('10','♦')],[C('4','♠')]], [locked]);
 assert.throws(()=>L.applyMove(st,0,{type:'parye',cardId:'2♦',tableIds:['t0'],declaredValue:10}));
});
