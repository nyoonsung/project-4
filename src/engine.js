import { CARD_BY_ID, STARTER_DECK, TOKEN_CARDS } from "./cards.js";

const clone = value => structuredClone(value);
const rand = list => list.length ? list[Math.floor(Math.random() * list.length)] : null;
const shuffle = list => {
  const a = [...list];
  for (let i=a.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
};
const unitKey = () => `u_${Math.random().toString(36).slice(2,10)}`;
const rowName = row => row === "front" ? "전열" : "후열";

export function createMatch(deckIds = STARTER_DECK, difficulty = "보통", guestDeckIds = STARTER_DECK) {
  const first = Math.random() < .5 ? 0 : 1;
  const players = [0,1].map((side) => {
    const deck = shuffle((side === 0 ? deckIds : guestDeckIds).map((id) => ({...CARD_BY_ID[id], iid:unitKey()})));
    return {
      side, name: side === 0 ? "나" : "연습 상대", heroHp:30, maxMana:0, mana:0, tempMana:0,
      deck, hand:[], graveyard:[], board:{front:[null,null,null],rear:[null,null,null]},
      fatigue:0, turnsTaken:0, moved:false, summonedThisTurn:0, spellsThisTurn:0,
      choice:null, pendingPenalty:false, pendingBonus:false, pendingDebt:0,
      nextSpellDiscount:0, spellDiscountMinOne:false, spellDiscountExpires:false, extraManaCap:false,
      matchStats:{summons:0,spells:0,uses:0},
      firstWinless:false
    };
  });
  players[first].name = "선공";
  players[1-first].name = "후공";
  players[0].name = "나";
  return {
    players, current:first, first, human:0, difficulty,
    phase:"mulligan", mulliganDone:[false,false], pendingMulligan:[],
    selectedAttacker:null, turn:0, turnSeconds:75, turnStartedAt:Date.now(),
    result:null, log:["대전이 시작되었습니다. 선공은 무작위로 결정됩니다."],
    history:[], rewardEligible:false, matchStart:Date.now(), totalActions:0
  };
}

export function prepareOpeningHands(state, aiSide=1) {
  state.players.forEach((p,side) => {
    const count = side === state.first ? 3 : 4;
    for (let i=0;i<count;i++) drawCard(state,side,{opening:true});
  });
  if (aiSide !== null) {
    // Practice opponent mulligan: replace expensive opening cards.
    const aiPlayer = state.players[aiSide];
    const toss = aiPlayer.hand.map((c,i)=>({c,i})).filter(x=>x.c.cost>=4).map(x=>x.i);
    replaceCards(state,aiSide,toss);
    state.mulliganDone[aiSide] = true;
  }
  state.phase = "mulligan";
  state.log.push(`${state.players[0].hand.length}장의 시작 손패를 받았습니다. 교체할 카드를 고르세요.`);
  return state;
}

export function replaceCards(state, side, indexes) {
  if(state.phase!=="mulligan"||state.mulliganDone[side])return state;
  const p=state.players[side];
  const unique=[...new Set(indexes)].filter(i=>i>=0&&i<p.hand.length).sort((a,b)=>b-a);
  const returning=unique.map(i=>p.hand.splice(i,1)[0]);
  p.deck=shuffle([...p.deck,...returning]);
  for(let i=0;i<returning.length;i++) drawCard(state,side,{opening:true});
  state.mulliganDone[side]=true;
  if (state.mulliganDone.every(Boolean)) beginMatchTurn(state);
  return state;
}

function beginMatchTurn(state) {
  state.turn=1;
  startTurn(state,state.current);
}

function log(state,message) {
  state.log.push(message);
  if(state.log.length>80) state.log.shift();
}
function makeToken(tokenKey) {
  const t=TOKEN_CARDS[tokenKey];
  return {iid:unitKey(),id:t.id,name:t.name,type:t.type,rarity:"토큰",cost:t.cost??0,atk:t.atk??0,hp:t.hp??0,maxHp:t.hp??0,
    text:t.effect??"효과 없음",effect:t.effect??"token",tags:[],shield:false,stealth:false,taunt:false,ranged:false,
    charge:false,summonedTurn:0,attackedTurn:0,movedTurn:0,tempAtk:0,damageReduction:0,turnFlags:{},token:true};
}
function makeMinion(card,turn) {
  const tags=[...(card.tags??[])];
  return {iid:card.iid||unitKey(),id:card.id,name:card.name,type:"하수인",rarity:card.rarity,cost:card.cost,
    atk:card.atk,hp:card.hp,maxHp:card.hp,text:card.text,effect:card.effect,tags,
    shield:tags.includes("보호막"),stealth:tags.includes("잠행"),taunt:tags.includes("도발"),ranged:tags.includes("원거리")||["ranged","ranged_freeze"].includes(card.effect),
    charge:tags.includes("돌진"),summonedTurn:turn,attackedTurn:0,movedTurn:0,tempAtk:0,damageReduction:0,
    turnFlags:{},special:!!card.special,quote:card.quote,friend:card.friend,token:!!card.token};
}
function positionOf(p,iid) {
  for(const row of ["front","rear"]) for(let i=0;i<3;i++) if(p.board[row][i]?.iid===iid) return {row,index:i};
  return null;
}
export function allUnits(state,side) {
  const p=state.players[side];
  return ["front","rear"].flatMap(row=>p.board[row].map((u,index)=>{if(!u)return null;u.row=row;u.index=index;return u;}).filter(Boolean));
}
function ownUnits(state,side) { return allUnits(state,side); }
function enemyUnits(state,side) { return allUnits(state,1-side); }
export function findUnit(state,side,iid) {
  const p=state.players[side], pos=positionOf(p,iid);
  return pos ? {unit:p.board[pos.row][pos.index],side,row:pos.row,index:pos.index} : null;
}
function firstEmpty(p,row) { return p.board[row].findIndex(x=>!x); }
function setUnit(p,row,index,unit) { if(unit){unit.row=row;unit.index=index;} p.board[row][index]=unit; }
function healUnit(state,side,unit,amount) {
  if(!unit||amount<=0||unit.hp<=0) return;
  const before=unit.hp;
  unit.hp=Math.min(unit.maxHp,unit.hp+amount);
  const gained=unit.hp-before;
  if(gained>0) {
    log(state,`${unit.name} 체력 ${gained} 회복`);
    const p=state.players[side];
    for(const u of ownUnits(state,side)) if((u.effect==="C06"||u.effect==="heal_trigger_hp")&& !u.turnFlags.healTrigger) {u.maxHp++;u.hp++;u.turnFlags.healTrigger=true;}
  }
}
function damageHero(state,side,amount) {
  if(amount<=0) return;
  const p=state.players[side]; p.heroHp-=amount;
  log(state,`${p.name} 영웅이 피해 ${amount} (남은 체력 ${Math.max(0,p.heroHp)})`);
}
function resolveDamageTriggers(state,targetSide,target,actual,sourceSide,options={}) {
  if(actual<=0)return;
  const targetPos=positionOf(state.players[targetSide],target.iid);
  if((target.effect==="friend_L01"||target.effect==="L01")&&target.hp>0&&target.hp<=3&&!target.awakenedOnce) {
    target.awakenedOnce=true;
    transform(target,"각성의 병문",4,5,target.effect,state);
    const pos=positionOf(state.players[targetSide],target.iid);
    if(pos)roarBuff(state,targetSide,target,pos.row);
  }
  if((target.effect==="friend_L08"||target.effect==="L08")&&target.hp>0&&(target.turnFlags.wounded??0)<2) {
    target.turnFlags.wounded=(target.turnFlags.wounded??0)+1;
    buffAttackPermanent(target,1,state,"재붕재붕 재원");
  }
  if(options.combat&&(target.effect==="S19"||(target.effect==="reflect1"&&targetPos?.row==="front"))&&sourceSide!==targetSide) {
    const source=findUnit(state,sourceSide,options.sourceIid);
    if(source)damageUnit(state,sourceSide,source.unit,1,targetSide,{});
  }
}
function damageUnit(state,targetSide,target,amount,sourceSide,options={}) {
  if(!target||target.hp<=0||amount<=0)return false;
  if(target.shield) {
    target.shield=false;
    target.lastDamageDealt=0;
    log(state, target.name+" 보호막이 피해를 막았습니다.");
    return false;
  }
  let reduce=target.damageReduction||0;
  if(target.effect==="front_reduce"&&target.row==="front"&&!target.turnFlags.firstDamage) {
    reduce=Math.max(reduce,1);target.turnFlags.firstDamage=true;
  }
  if((target.effect==="friend_L08"||target.effect==="L08")&&target.row==="front"&&!target.turnFlags.firstDamage) {
    reduce=Math.max(reduce,1);target.turnFlags.firstDamage=true;
  }
  const targetPos=positionOf(state.players[targetSide],target.iid);
  if(targetPos&&targetPos.row==="front"&&state.players[targetSide].board.front.some((ally,index)=>
    ally&&ally.iid!==target.iid&&ally.effect==="adjacent_reduce"&&Math.abs(index-targetPos.index)===1))reduce=Math.max(reduce,1);
  const actual=Math.max(0,amount-reduce);
  target.lastDamageDealt=actual;
  target.hp-=actual;
  if(target.hp<=0&&options.sourceIid)target.killedBy={side:sourceSide,iid:options.sourceIid};
  if(target.stealth)target.stealth=false;
  log(state,`${target.name} 피해 ${actual} (체력 ${Math.max(0,target.hp)}/${target.maxHp})`);
  if(!options.deferTriggers)resolveDamageTriggers(state,targetSide,target,actual,sourceSide,options);
  return target.hp<=0;
}
function buffAttack(unit,n,state,who="효과") {
  if(!unit||!Number.isFinite(n)) return;
  unit.atk+=n; unit.tempAtk+=n; log(state,`${who}: ${unit.name} 공격력 ${n>0?"+":""}${n}`);
}
function buffAttackPermanent(unit,n,state,who="효과") {
  if(!unit||!Number.isFinite(n))return;
  unit.atk+=n;
  log(state,`${who}: ${unit.name} 공격력 ${n>0?"+":""}${n}`);
}
function buffHealth(unit,n) {
  if(!unit||n<=0)return;
  unit.maxHp+=n; unit.hp+=n;
}
function shuffleBack(p,card) { p.deck.unshift(card); }
function drawCard(state,side,{opening=false}={}) {
  const p=state.players[side];
  if(!p.deck.length) {
    p.fatigue++; damageHero(state,side,p.fatigue); checkGameOver(state); return null;
  }
  const c=p.deck.shift();
  if(p.hand.length>=10) {
    p.graveyard.push(c); log(state,`${c.name} 공개 후 손패 한도 초과로 버려졌습니다.`); return c;
  }
  p.hand.push(c);
  if(!opening) log(state,`${p.name}: ${c.name} 드로우`);
  return c;
}
function addToHand(state,side,card) {
  const p=state.players[side];
  const c={...card,iid:unitKey()};
  if(p.hand.length>=10) {p.graveyard.push(c);log(state,`${c.name}이(가) 손패 한도 초과로 버려졌습니다.`);return false;}
  p.hand.push(c); return true;
}
function spawn(state,side,tokenKey,row="front") {
  const p=state.players[side], index=firstEmpty(p,row);
  if(index<0)return null;
  const u=makeToken(tokenKey); u.summonedTurn=state.turn; setUnit(p,row,index,u);
  log(state,`${u.name} 소환`); return u;
}
function randomUnit(state,side) { return rand(ownUnits(state,side)); }
function randomEnemy(state,side) { return rand(enemyUnits(state,side)); }
function transform(unit,name,atk,hp,effect,state) {
  const damage=unit.maxHp-unit.hp;
  unit.name=name;unit.atk=atk;unit.maxHp=hp;unit.hp=hp-damage;unit.effect=effect??unit.effect;
  log(state,`${name}(으)로 변형!`);
}
function checkGameOver(state,draw=false) {
  if(state.result) return state.result;
  const a=state.players[0].heroHp<=0,b=state.players[1].heroHp<=0;
  if(a&&b) state.result={winner:null,draw:true,reason:"동시 패배"};
  else if(a) state.result={winner:1,draw:false,reason:"영웅 체력 0"};
  else if(b) state.result={winner:0,draw:false,reason:"영웅 체력 0"};
  if(state.result){state.phase="result";log(state,state.result.draw?"무승부입니다.":`${state.players[state.result.winner].name} 승리!`);}
  return state.result;
}
function cleanupDeaths(state,activeSide) {
  let loops=0,changed=true;
  while(changed&&loops++<20) {
    changed=false;
    const order=[activeSide,1-activeSide];
    for(const side of order) {
      const p=state.players[side];
      for(const row of ["front","rear"]) for(let i=0;i<3;i++) {
        const u=p.board[row][i];
        if(!u||u.hp>0)continue;
        p.board[row][i]=null; changed=true; p.graveyard.push(u);
        log(state,`${u.name} 파괴`);
        if(u.effect==="S14"||u.effect==="death_hero1") damageHero(state,1-side,1);
        if(u.effect==="C13"||u.effect==="death_spore") spawn(state,side,"spore",row);
        if(u.killedBy) {
          const killerSide=u.killedBy.side;
          const killer=findUnit(state,killerSide,u.killedBy.iid)?.unit
            || state.players[killerSide].graveyard.find(dead=>dead.iid===u.killedBy.iid);
          if(killer) {
            if(killer.effect==="kill_heal2"&&killer.hp>0)healUnit(state,killerSide,killer,2);
            if(killer.effect==="hydra_kill") {
              const target=rand(enemyUnits(state,killerSide));
              if(target){const victim=findUnit(state,1-killerSide,target.iid);if(victim)damageUnit(state,1-killerSide,victim.unit,2,killerSide,{sourceIid:killer.iid});}
            }
          }
        }
        if(u.effect==="E09"||u.effect==="worldseed") {
          const candidates=shuffle(p.graveyard.filter(dead=>dead.iid!==u.iid&&dead.type==="하수인"));
          for(let n=0;n<2;n++) {
            const dead=candidates[n],row=firstEmpty(p,"front")>=0?"front":"rear",index=firstEmpty(p,row);
            if(!dead||index<0)break;
            p.graveyard=p.graveyard.filter(item=>item.iid!==dead.iid);
            const revived={...dead,hp:Math.min(3,dead.maxHp),summonedTurn:state.turn,attackedTurn:state.turn,movedTurn:state.turn,
              shield:false,stealth:false,killedBy:null,turnFlags:{}};
            setUnit(p,row,index,revived);
            log(state,revived.name+" 부활 ("+rowName(row)+")");
          }
        }
        checkGameOver(state);
      }
    }
  }
}
function summonEffect(state,side,u,row) {
  const p=state.players[side], enemies=enemyUnits(state,side), allies=ownUnits(state,side).filter(x=>x.iid!==u.iid);
  const randomEnemyUnit=()=>{const t=rand(enemies);return t?findUnit(state,1-side,t.iid):null;};
  const randomAlly=()=>rand(allies);
  const draw=(n=1)=>{for(let i=0;i<n;i++)drawCard(state,side);};
  const healRandom=(n)=>{const x=randomAlly();if(x)healUnit(state,side,x,n);};
  switch(u.effect) {
    case "S01": case "starter_wall": break;
    case "front_hp": if(row==="front"){u.hp++;u.maxHp++;} break;
    case "S02": case "starter_discount": p.nextSpellDiscount=1;p.spellDiscountMinOne=true;p.spellDiscountExpires=true;break;
    case "S03": case "starter_bell": {const x=randomAlly();if(x)buffAttack(x,1,state,u.name);break;}
    case "S06": case "front_reduce": break;
    case "S07": case "low_hand": if(p.hand.length<=2)buffAttackPermanent(u,1,state,u.name);break;
    case "S08": case "reveal_spell": {const top=p.deck.shift();if(top){log(state,`덱 맨 위 공개: ${top.name}`);if(top.type==="주문")addToHand(state,side,top);else p.deck.push(top);}break;}
    case "S11": case "weaken_front": {const t=rand(enemyUnits(state,side).filter(x=>x.row==="front"));if(t)buffAttack(t,-Math.min(1,t.atk),state,u.name);break;}
    case "S12": case "herbalist": healRandom(row==="rear"?3:2);break;
    case "S14": case "death_hero1": break;
    case "S15": case "rear_heal_ahead": break;
    case "S16": case "root_ambush": break;
    case "S19": case "reflect1": break;
    case "S20": case "summon_random2": if(enemies.length){const t=randomEnemyUnit();if(t)damageUnit(state,1-side,t.unit,2,side);}break;
    case "S21": case "draw1": draw();break;
    case "C02": case "empty_front_buff": if(!enemyUnits(state,side).some(x=>x.row==="front"))buffAttackPermanent(u,1,state,u.name);break;
    case "C03": case "ranged_if_rear": break;
    case "C04": case "gain_mana1": p.tempMana++;p.mana++;notifyManaGain(state,side,1);break;
    case "C05": case "front_attack": if(row==="front")buffAttackPermanent(u,1,state,u.name);break;
    case "C08": case "taunt_front": break;
    case "C09": case "heal_mech": {const t=allies.find(x=>x.tags?.includes("기계"));if(t)healUnit(state,side,t,1);break;}
    case "C12": case "discount_spell": p.nextSpellDiscount=1;p.spellDiscountMinOne=false;break;
    case "C13": case "death_spore": break;
    case "C15": case "reveal_hand_spell": {const t=rand(p.hand);if(t){log(state,`손패 공개: ${t.name}`);if(t.type==="주문")draw();}break;}
    case "C18": case "reveal_minion": {const top=p.deck[0];if(top){log(state,`덱 맨 위 공개: ${top.name}`);if(top.type==="하수인"){p.deck.shift();addToHand(state,side,top);}}break;}
    case "C20": case "summon_heal2": healRandom(2);break;
    case "C23": case "summon_weaken": {const t=rand(enemies);if(t){const found=findUnit(state,1-side,t.iid);if(found)buffAttack(found.unit,-1,state,u.name);}break;}
    case "C25": case "row_stat": if(row==="front")buffAttackPermanent(u,1,state,u.name);else buffHealth(u,1);break;
    case "C31": case "ranged_ping_rear": u.ranged=true; {const t=rand(enemies.filter(x=>x.row==="rear"));if(t){const f=findUnit(state,1-side,t.iid);if(f)damageUnit(state,1-side,f.unit,1,side);}}break;
    case "next_max_mana": p.extraManaCap=true;break;
    case "heal_all_rear": for(const t of ownUnits(state,side).filter(x=>x.row==="rear"))healUnit(state,side,t,1);break;
    case "C33": case "taunt_shield_behind": break;
    case "C35": case "summon_front2": {const front=enemies.filter(x=>x.row==="front");if(front.length>=2){const t=rand(front);const f=findUnit(state,1-side,t.iid);if(f)damageUnit(state,1-side,f.unit,2,side);}break;}
    case "R01": case "double_gate": break;
    case "R03": case "copy_ally_attack": {const t=randomAlly();if(t)buffAttack(u,t.atk-u.atk,state,u.name);break;}
    case "R04": case "rune_pouch": p.mana++;p.tempMana++;notifyManaGain(state,side,1);if(p.choice==="burst")draw();break;
    case "R07": case "reveal_spell_discount": {const t=p.hand.find(c=>c.type==="주문");if(t){log(state,`주문 공개: ${t.name}`);t.cost=Math.max(0,t.cost-1);}break;}
    case "R08": case "neighbor_charge": for(const t of allies.filter(x=>{const pos=positionOf(p,x.iid),here=positionOf(p,u.iid);return pos&&here&&pos.row===here.row&&Math.abs(pos.index-here.index)===1;}))t.charge=true;break;
    case "R09": case "stealth_rear": if(row==="rear")u.stealth=true;break;
    case "R11": case "taunt_rear_heal": u.taunt=true;break;
    case "R12": case "summon_rain": for(const t of enemies.filter(x=>row==="rear"||x.row==="front")){const f=findUnit(state,1-side,t.iid);if(f)damageUnit(state,1-side,f.unit,1,side);}break;
    case "R15": case "repair_ally": {const t=randomAlly();if(t){healUnit(state,side,t,3);buffAttack(t,1,state,u.name);}break;}
    case "two_minions_buff": break;
    case "reserve_bonus": if(p.choice==="reserve"){draw();u.shield=true;}break;
    case "summon_move_ally": {const t=randomAlly();if(t){const slots=["front","rear"].flatMap(r=>p.board[r].map((unit,index)=>unit?null:{row:r,index}).filter(Boolean));const destination=rand(slots);if(destination)moveMinion(state,side,t.iid,destination.row,destination.index,true);}break;}
    case "spell_count_ping": {const count=Math.min(3,p.spellsThisTurn);for(let n=0;n<count;n++){const t=rand(enemyUnits(state,side));if(t){const f=findUnit(state,1-side,t.iid);if(f)damageUnit(state,1-side,f.unit,1,side);}}break;}
    case "R18": case "taunt_reflect2": u.taunt=true;break;
    case "R20": case "charge_minion": u.charge=true;break;
    case "R21": case "look3": {const reveal=p.deck.splice(0,3);const chosen=rand(reveal);if(chosen)addToHand(state,side,chosen);p.deck.push(...reveal.filter(x=>x!==chosen));break;}
    case "R22": case "summon_stormbird": spawn(state,side,"stormbird","rear");break;
    case "R23": case "ancient_guard": u.taunt=true;break;
    case "R25": case "star_carrier": draw(2);if(row==="rear")for(const t of ownUnits(state,side))healUnit(state,side,t,1);break;
    case "E03": case "time_walker": if(p.pendingUnusedMana>0){draw();healUnit(state,side,u,2);p.pendingUnusedMana=0;}break;
    case "E06": case "twilight_twin": if(row==="rear"){const t=[...allies].sort((a,b)=>a.hp-b.hp)[0];const copy=t?spawn(state,side,"illusion","rear"):null;if(copy&&t){copy.name=t.name;copy.mimic=t.iid;}}break;
    case "E10": case "doomsday_mail": {drawCard(state,1-side);draw();if(p.hand.length<state.players[1-side].hand.length)for(const t of enemyUnits(state,side)){const f=findUnit(state,1-side,t.iid);if(f)damageUnit(state,1-side,f.unit,2,side);}break;}
    case "L01": case "friend_L01": roarBuff(state,side,u,row);break;
    case "L03": case "friend_L03": break;
    case "L05": case "friend_L05": {const top=p.deck.shift();if(top){log(state,`덱 맨 위 공개: ${top.name}`);if(top.type==="주문")addToHand(state,side,top);else{u.maxHp+=2;u.hp+=2;p.deck.unshift(top);}}break;}
    case "L07": case "friend_L07": if(p.hand.length<=2)draw();break;
    case "L10": case "friend_L10": addToHand(state,side,{...TOKEN_CARDS.ramen,rarity:"토큰"});if(row==="rear")draw();break;
    case "L14": case "friend_L14": {const healTarget=randomAlly();if(healTarget)healUnit(state,side,healTarget,2);const buffTarget=row==="front"?randomAlly():healTarget;if(buffTarget)buffAttack(buffTarget,1,state,u.name);break;}
    default: break;
  }
  cleanupDeaths(state,side);
}
function roarBuff(state,side,u,row) {
  const p=state.players[side];
  const pos=positionOf(p,u.iid);
  const targets=row==="front" ? p.board.front.filter(x=>x&&x.iid!==u.iid) :
    ["front","rear"].flatMap(r=>p.board[r].map((x,i)=>x&&r===row&&Math.abs(i-(pos?.index??0))===1?x:null).filter(Boolean));
  for(const t of targets)buffAttack(t,1,state,u.name);
}
function notifyManaGain(state,recipientSide,amount) {
  if(amount<=0)return;
  for(const unit of ownUnits(state,1-recipientSide)) {
    if((unit.effect==="tax_monk"||unit.effect==="E02")&&!unit.turnFlags.taxedThisTurn) {
      unit.turnFlags.taxedThisTurn=true;buffHealth(unit,1);log(state,"세금 걷는 달마도사: 체력 +1");
    }
  }
}
function startTurn(state,side) {
  if(state.result)return;
  const p=state.players[side];
  state.current=side;
  p.turnsTaken++;
  p.moved=false;p.summonedThisTurn=0;p.spellsThisTurn=0;
  for(const u of ownUnits(state,side))u.turnFlags={};
  p.maxMana=Math.min(10,p.maxMana+1+(p.extraManaCap?1:0));p.extraManaCap=false;
  p.mana=p.maxMana;
  if(p.pendingPenalty){p.mana=Math.max(0,p.mana-2);p.pendingPenalty=false;}
  if(p.pendingDebt){p.mana=Math.max(0,p.mana-p.pendingDebt);p.pendingDebt=0;}
  if(p.pendingBonus){p.tempMana++;p.mana++;p.pendingBonus=false;notifyManaGain(state,side,1);}
  for(const u of ownUnits(state,side)) {
    if(u.effect==="L06"||u.effect==="friend_L06") {
      const n=u.flipNext?1:0;u.flipNext=!u.flipNext;
      if(u.row==="front"){if(n===0)buffAttack(u,1,state,u.name);else buffHealth(u,1);}
      else {if(n===0)buffHealth(u,1);else buffAttack(u,1,state,u.name);}
    }
    if(u.effect==="E07"||u.effect==="mountain_bell") if(p.board.front.every(x=>!x))spawn(state,side,"rockguard","front");
    if((u.effect==="L03"||u.effect==="friend_L03")&&state.turn>u.summonedTurn&&!u.transformedOnce){u.transformedOnce=true;transform(u,"5분 뒤 출발 태완",4,3,u.effect,state);u.charge=true;}
    if(u.effect==="R19"||u.effect==="turnstart_heal_all") if(p.board.rear.filter(Boolean).length>=2)for(const t of ownUnits(state,side))healUnit(state,side,t,1);
  }
  if(side!==state.first&&p.turnsTaken===1)addToHand(state,side,{...TOKEN_CARDS.shard,rarity:"토큰"});
  state.phase="resource";
  state.turnSeconds=75;state.turnStartedAt=Date.now();
  log(state,`${p.name} ${p.turnsTaken}번째 턴 — 자원 운용을 선택하세요.`);
}
export function chooseResource(state,choice) {
  if(state.phase!=="resource"||!["stable","burst","reserve"].includes(choice))return false;
  const p=state.players[state.current];
  if(choice==="reserve"&&p.mana<1)return false;
  p.previousChoice=p.lastChoice??null;
  p.choice=choice;
  p.lastChoice=choice;
  if(choice==="burst"){p.mana+=2;p.tempMana+=2;p.pendingPenalty=true;notifyManaGain(state,state.current,2);}
  if(choice==="reserve"){p.mana-=1;p.pendingBonus=true;}
  if(p.turnsTaken>1)drawCard(state,state.current);
  if(state.result){state.phase="result";return true;}
  state.phase="action";log(state,`자원 운용: ${({stable:"안정 운용",burst:"몰아쓰기",reserve:"비축"})[choice]}`);
  return true;
}
function isLegalSlot(p,row,index) { return ["front","rear"].includes(row)&&index>=0&&index<3&&!p.board[row][index]; }
function effectiveCardCost(p,card) {
  if(card.type!=="주문"||p.nextSpellDiscount<=0)return card.cost;
  return p.spellDiscountMinOne?Math.max(1,card.cost-p.nextSpellDiscount):Math.max(0,card.cost-p.nextSpellDiscount);
}
export function canPlayCard(state,side,card,row,index) {
  const p=state.players[side];
  if(state.phase!=="action"||state.current!==side||!card)return false;
  const cost=effectiveCardCost(p,card);
  if(p.mana<cost)return false;
  if(card.type==="하수인")return isLegalSlot(p,row,index);
  return true;
}
export function playCard(state,side,handIndex,row,index,target=null) {
  if(state.phase!=="action"||state.current!==side)return false;
  const p=state.players[side],card=p.hand[handIndex];
  if(!card)return false;
  if(card.id==="T08"&&(side===state.first||p.turnsTaken!==1))return false;
  const cost=effectiveCardCost(p,card);
  if(p.mana<cost)return false;
  if(card.type==="하수인"&&!isLegalSlot(p,row,index))return false;
  if(card.type==="주문"&&needsTarget(card.effect)&&!target)return false;
  if(card.type==="주문"&&target?.kind==="hero"&&(target.side===side||(card.effect==="damage3_restricted"&&!p.board.rear.some(Boolean))))return false;
  p.mana-=cost;
  p.hand.splice(handIndex,1);state.totalActions++;
  p.matchStats=p.matchStats||{summons:0,spells:0,uses:0};
  p.matchStats.uses++;
  if(card.type==="하수인") {
    p.matchStats.summons++;
    const u=makeMinion(card,state.turn);setUnit(p,row,index,u);p.summonedThisTurn++;
    log(state,`${card.name} 소환 (${rowName(row)})`);
    if(card.special&&card.quote)log(state,`“${card.quote}”`);
    summonEffect(state,side,u,row);
  } else {
    p.matchStats.spells++;
    log(state,`${card.name} 사용`);
    applySpell(state,side,card,target);
  }
  checkGameOver(state);
  return true;
}
function needsTarget(effect) {
  return ["shield","swap","damage2","damage3_restricted","spell_ember","heal3","weaken_front","damage2_freeze","heal2","buff2","call_front","damage3_rear4","damage3","damage","heal","move_draw","ally_fights","damage2_target","damage3_target"].includes(effect);
}
function applySpell(state,side,card,target) {
  const p=state.players[side],e=1-side;
  const own=ownUnits(state,side),enemies=enemyUnits(state,side);
  const targetIsEnemyHero=target?.kind==="hero"&&target.side===e;
  const getTarget=()=>target?.side===side?findUnit(state,side,target.iid):findUnit(state,e,target?.iid);
  const f=targetIsEnemyHero?null:getTarget(),u=f?.unit;
  const randomEnemyTarget=()=>{const x=rand(enemies);return x?findUnit(state,e,x.iid):null;};
  const randomAlly=()=>rand(own);
  const draw=n=>{for(let i=0;i<n;i++)drawCard(state,side);};
  const healAll=(units,amount)=>units.forEach(x=>healUnit(state,side,x,amount));
  const spellCountBefore=p.spellsThisTurn;
  p.spellsThisTurn++;
  if(p.nextSpellDiscount>0){p.nextSpellDiscount=0;p.spellDiscountMinOne=false;}
  switch(card.effect) {
    case "shield": if(u&&f)u.shield=true;break;
    case "swap": if(u&&f&&f.side===side){const opposite=f.row==="front"?"rear":"front",idx=firstEmpty(p,opposite);if(idx>=0)moveMinion(state,side,u.iid,opposite,idx,true);}break;
    case "damage2": if(targetIsEnemyHero)damageHero(state,e,2);else if(u&&f&&f.side!==side)damageUnit(state,e,u,2,side);break;
    case "damage3_restricted": if(targetIsEnemyHero&&p.board.rear.some(Boolean))damageHero(state,e,3);else if(u&&f&&f.side!==side)damageUnit(state,e,u,3,side);break;
    case "heal3": if(u&&f&&f.side===side)healUnit(state,side,u,3);break;
    case "heal2": if(u&&f&&f.side===side)healUnit(state,side,u,2);break;
    case "weaken_front": if(u&&f&&f.side!==side&&f.row==="front")buffAttack(u,-Math.min(1,u.atk),state,card.name);break;
    case "spell_ember": if(targetIsEnemyHero)damageHero(state,e,spellCountBefore>0?2:1);else if(u&&f&&f.side!==side)damageUnit(state,e,u,spellCountBefore>0?2:1,side);break;
    case "buff2": if(u&&f&&f.side===side)buffAttack(u,2,state,card.name);break;
    case "call_front": if(u&&f&&f.side===side&&f.row==="rear"){const index=firstEmpty(p,"front");if(index>=0&&moveMinion(state,side,u.iid,"front",index,true))buffAttack(u,1,state,card.name);}break;
    case "summon_two_apprentices": spawn(state,side,"apprentice","front");spawn(state,side,"apprentice","front");break;
    case "mana2_debt1": p.mana+=2;p.tempMana+=2;p.pendingDebt=1;notifyManaGain(state,side,2);break;
    case "draw_conditional": draw(1);if(p.board.rear.some(Boolean)){draw(1);if(p.deck.length){const c=p.deck.shift();p.deck.push(c);}}break;
    case "damage2_freeze": if(u&&f&&f.side!==side){damageUnit(state,e,u,2,side);u.cannotAttackTurn=state.turn+1;}break;
    case "move_draw": if(u&&f&&f.side===side){const to=f.row==="front"?"rear":"front",idx=firstEmpty(p,to);if(idx>=0&&moveMinion(state,side,u.iid,to,idx,true))draw(1);}break;
    case "ally_fights": if(u&&f&&f.side!==side&&p.board.front.some(Boolean))damageUnit(state,e,u,3,side);break;
    case "damage3_rear4": if(targetIsEnemyHero)damageHero(state,e,3);else if(u&&f&&f.side!==side)damageUnit(state,e,u,f.row==="rear"?4:3,side);break;
    case "heal_front_all2": healAll(p.board.front.filter(Boolean),2);break;
    case "aoe1_or2": for(const t of enemies){const x=findUnit(state,e,t.iid);if(x)damageUnit(state,e,x.unit,p.board.rear.filter(Boolean).length>=2?2:1,side);}break;
    case "draw2_mana_minus1": draw(2);p.mana=Math.max(0,p.mana-1);break;
    case "ramen": if(u&&f&&f.side===side)healUnit(state,side,u,2);break;
    case "notes": draw(1);break;
    case "mana1": p.mana++;p.tempMana++;notifyManaGain(state,side,1);break;
    default: draw(1);break;
  }
  // Global spell triggers, bounded per turn as defined.
  for(const x of ownUnits(state,side)) {
    if((x.effect==="C24"||x.effect==="first_spell_draw")&&!x.turnFlags.spellDraw){x.turnFlags.spellDraw=true;draw(1);}
    if((x.effect==="C26"||x.effect==="spell_ping")&&!x.turnFlags.spellPing){x.turnFlags.spellPing=true;const t=randomEnemyTarget();if(t)damageUnit(state,e,t.unit,1,side);}
    if((x.effect==="R05"||x.effect==="spell_random_heal")&&(x.turnFlags.spellHeal??0)<2){x.turnFlags.spellHeal=(x.turnFlags.spellHeal??0)+1;const t=randomAlly();if(t)healUnit(state,side,t,1);}
    if((x.effect==="E08"||x.effect==="whiteforge")&&(x.turnFlags.forgePing??0)<3){x.turnFlags.forgePing=(x.turnFlags.forgePing??0)+1;const t=randomEnemyTarget();if(t)damageUnit(state,e,t.unit,1,side);}
    if((x.effect==="L04"||x.effect==="friend_L04")&&!x.finalForm){x.spellCount=(x.spellCount??0)+1;if(x.spellCount>=2){x.finalForm=true;transform(x,"최종화 태윤",4,5,x.effect,state);}}
  }
  cleanupDeaths(state,side);
}
export function effectiveAttack(state,side,unit) {
  let attack=unit.atk;
  const p=state.players[side],pos=positionOf(p,unit.iid);
  if(unit.effect==="full_hp_attack"&&unit.hp>=unit.maxHp)attack++;
  if(unit.effect==="two_minions_buff"&&p.summonedThisTurn>=2)attack+=2;
  for(const aura of ownUnits(state,side)) {
    const auraPos=positionOf(p,aura.iid);
    if(!auraPos)continue;
    if(aura.effect==="rear_ahead_attack"&&auraPos.row==="rear"&&pos?.row==="front"&&auraPos.index===pos.index)attack++;
    if(aura.effect==="friend_L11") {
      if(auraPos.row==="front"&&pos?.row==="front"&&Math.abs(auraPos.index-pos.index)===1)attack++;
      if(auraPos.row==="rear"&&pos?.row==="front"&&auraPos.index===pos.index)attack+=2;
    }
  }
  return attack;
}
export function effectiveRanged(state,side,unit) {
  const pos=positionOf(state.players[side],unit.iid);
  if(unit.ranged)return true;
  if(!pos)return false;
  return (unit.effect==="ranged_if_rear"||unit.effect==="friend_L12")&&pos.row==="rear";
}
export function effectiveTaunt(state,side,unit) {
  const p=state.players[side],pos=positionOf(p,unit.iid);
  if(unit.taunt)return true;
  if(!pos)return false;
  if(pos.row==="front"&&["starter_wall","taunt_front","taunt_shield_behind","double_gate","friend_L13"].includes(unit.effect))return true;
  if(pos.row==="front") {
    const support=p.board.rear[pos.index];
    if(support&&(support.effect==="double_gate"||support.effect==="friend_L13"))return true;
  }
  return false;
}
export function legalTargets(state,side,attackerIid) {
  const found=findUnit(state,side,attackerIid);
  if(!found)return [];
  const a=found.unit,enemy=allUnits(state,1-side);
  if(a.summonedTurn===state.turn&&!a.charge)return [];
  if(a.cannotAttackTurn===state.turn)return [];
  if(a.movedTurn===state.turn||a.attackedTurn===state.turn)return [];
  if(found.row==="rear"&&!effectiveRanged(state,side,a))return [];
  const taunts=enemy.filter(x=>effectiveTaunt(state,1-side,x)&&!x.stealth);
  if(taunts.length)return taunts.map(x=>({kind:"unit",iid:x.iid,side:1-side}));
  const ranged=effectiveRanged(state,side,a);
  const mustFightFront=!ranged&&a.effect!=="rear_strike_front";
  const livingFront=enemy.filter(x=>x.row==="front");
  let allowed;
  if(mustFightFront&&livingFront.length) {
    // Stealth does not let a normal attacker bypass the frontline to hit rear units.
    allowed=livingFront.filter(x=>!x.stealth);
  } else {
    allowed=enemy.filter(x=>!x.stealth);
  }
  if(!allowed.length&&enemy.length===0)return a.effect==="charge_minion"&&a.summonedTurn===state.turn?[]:[{kind:"hero",side:1-side}];
  return allowed.map(x=>({kind:"unit",iid:x.iid,side:1-side}));
}
export function attack(state,side,attackerIid,targetRef) {
  if(state.phase!=="action"||state.current!==side)return false;
  const found=findUnit(state,side,attackerIid);if(!found)return false;
  const a=found.unit,legal=legalTargets(state,side,attackerIid);
  if(!legal.some(t=>t.kind===targetRef.kind&&(t.kind==="hero"||t.iid===targetRef.iid)))return false;
  if(targetRef.kind==="hero") {
    if(a.effect==="charge_minion"&&a.summonedTurn===state.turn)return false;
    damageHero(state,1-side,effectiveAttack(state,side,a));a.attackedTurn=state.turn;if(a.effect==="L15"||a.effect==="friend_L15")a.shield=true;
  } else {
    const target=findUnit(state,1-side,targetRef.iid);if(!target)return false;
    const atkA=effectiveAttack(state,side,a),atkB=effectiveAttack(state,1-side,target.unit);
    if(a.effect==="L15"||a.effect==="friend_L15")a.shield=true;
    damageUnit(state,1-side,target.unit,atkA,side,{sourceIid:a.iid,deferTriggers:true,combat:true});
    damageUnit(state,side,a,atkB,1-side,{sourceIid:target.unit.iid,deferTriggers:true,combat:true});
    a.attackedTurn=state.turn;
    if(a.stealth)a.stealth=false;
    // Both combat damage packets are applied before either damage-trigger effect resolves.
    resolveDamageTriggers(state,side,a,a.lastDamageDealt??0,1-side,{sourceIid:target.unit.iid,combat:true});
    resolveDamageTriggers(state,1-side,target.unit,target.unit.lastDamageDealt??0,side,{sourceIid:a.iid,combat:true});
    if(target.unit.hp<=0&&["L12","friend_L12"].includes(a.effect)&&found.row==="front"&&!a.turnFlags.extraAttack) {
      a.turnFlags.extraAttack=true;a.attackedTurn=0;
    }
    if(target.unit.effect==="R18"||target.unit.effect==="taunt_reflect2")damageUnit(state,side,a,2,1-side,{sourceIid:target.unit.iid});
    if(a.effect==="ranged_freeze")target.unit.cannotAttackTurn=state.turn+1;
    cleanupDeaths(state,side);
  }
  if((a.effect==="L15"||a.effect==="friend_L15")&&found.row==="front")healUnit(state,side,a,1);
  state.totalActions++;checkGameOver(state);return true;
}
export function moveMinion(state,side,iid,toRow,toIndex,forced=false) {
  if(state.phase!=="action"||state.current!==side)return false;
  const p=state.players[side],f=findUnit(state,side,iid);
  if(!f||!isLegalSlot(p,toRow,toIndex)||(!forced&&f.unit.summonedTurn===state.turn)||f.unit.attackedTurn===state.turn)return false;
  if(!forced&&p.moved)return false;
  const u=f.unit;
  p.board[f.row][f.index]=null;p.board[toRow][toIndex]=u;u.row=toRow;u.index=toIndex;u.movedTurn=state.turn;
  if(!forced)p.moved=true;
  if(u.effect==="C10"||u.effect==="move_hp"){if(!u.turnFlags.firstMove){u.turnFlags.firstMove=true;buffHealth(u,1);}}
  if(u.effect==="root_ambush"&&f.row==="rear"&&toRow==="front")buffAttack(u,1,state,u.name);
  if(u.effect==="front_hp"){if(f.row==="front"&&toRow==="rear"){u.maxHp=Math.max(1,u.maxHp-1);u.hp=Math.max(0,u.hp-1);}else if(f.row==="rear"&&toRow==="front"){u.maxHp++;u.hp++;}}
  if(u.effect==="C27"||u.effect==="move_heal_front"){const t=rand(p.board.front.filter(Boolean));if(t)healUnit(state,side,t,1);}
  if((u.effect==="R02"||u.effect==="move_ping")&&!u.turnFlags.movePing){u.turnFlags.movePing=true;const e=rand(enemyUnits(state,side));if(e){const target=findUnit(state,1-side,e.iid);if(target)damageUnit(state,1-side,target.unit,1,side);}}
  if(toRow==="front") {
    const commander=ownUnits(state,side).find(unit=>unit.iid!==u.iid&&(unit.effect==="front_reposition"||unit.effect==="E01")&&!unit.turnFlags.reposition);
    if(commander){commander.turnFlags.reposition=true;buffAttack(u,2,state,commander.name);}
  }
  if((u.effect==="C34"||u.effect==="charge_on_front")&&toRow==="front")u.charge=true;
  if(u.effect==="R09"||u.effect==="stealth_rear"||u.effect==="friend_L15")u.stealth=toRow==="rear";
  log(state,`${u.name}: ${rowName(f.row)} → ${rowName(toRow)}`);
  cleanupDeaths(state,side);state.totalActions++;return true;
}
function endTurnEffects(state,side) {
  const p=state.players[side];
  const units=ownUnits(state,side);

  // Remove this turn's temporary attack changes before resolving end-of-turn support effects.
  for(const u of units) {
    if(Number.isFinite(u.tempAtk)&&u.tempAtk!==0)u.atk-=u.tempAtk;
    u.tempAtk=0;
  }

  for(const u of units) {
    const pos=positionOf(p,u.iid);if(!pos)continue;
    u.row=pos.row;

    if((u.effect==="S15"||u.effect==="rear_heal_ahead")&&pos.row==="rear") {
      const t=p.board.front[pos.index];if(t)healUnit(state,side,t,1);
    }
    if((u.effect==="S16"||u.effect==="root_ambush")&&pos.row==="rear")healUnit(state,side,u,1);
    if((u.effect==="C16"||u.effect==="spell_end_heal")&&p.spellsThisTurn>0)healUnit(state,side,u,1);
    if((u.effect==="C21"||u.effect==="rear_ahead_temp_attack")&&pos.row==="rear") {
      const t=p.board.front[pos.index];if(t)buffAttack(t,1,state,u.name);
    }
    if((u.effect==="C33"||u.effect==="taunt_shield_behind")&&pos.row==="front") {
      const t=p.board.rear[pos.index];if(t)t.shield=true;
    }
    if((u.effect==="R11"||u.effect==="taunt_rear_heal")&&pos.row==="rear")healUnit(state,side,u,2);
    if(u.effect==="R17"||u.effect==="low_hand_end_draw") {
      if(p.hand.length<=3&&!u.turnFlags.lowHandDraw){u.turnFlags.lowHandDraw=true;drawCard(state,side);}
    }
    if(u.effect==="E05"||u.effect==="forgotten_librarian") {
      if(p.hand.length<=2){const idx=p.deck.findIndex(card=>card.type==="주문"&&card.cost<=3);if(idx>=0){const card=p.deck.splice(idx,1)[0];addToHand(state,side,card);}}
    }
    if((u.effect==="L02"||u.effect==="friend_L02")&&pos.row==="rear") {
      drawCard(state,side);
      if(p.hand.length){const card=p.hand.pop();p.deck.push(card);}
    }
    if(u.effect==="L09"||u.effect==="friend_L09") {
      const target=rand(ownUnits(state,side).filter(x=>x.iid!==u.iid).sort((a,b)=>a.hp-b.hp));
      if(target)healUnit(state,side,target,2);
    }
    if(u.effect==="L16"||u.effect==="friend_L16") {
      if(p.hand.length<=3)addToHand(state,side,{...TOKEN_CARDS.notes,rarity:"토큰"});
    }
    // Stealth is restored only while a rear-positioned stealth unit remains there.
    u.stealth=(u.effect==="R09"||u.effect==="stealth_rear"||u.effect==="friend_L15")&&pos.row==="rear";
  }

  // All one-turn spell discounts expire at turn end, including C12 when no spell was cast.
  p.nextSpellDiscount=0;
  p.spellDiscountMinOne=false;

  if(p.turnsTaken===1) {
    const shard=p.hand.findIndex(card=>card.id==="T08");
    if(shard>=0){const expired=p.hand.splice(shard,1)[0];log(state,`${expired.name} 효과가 만료되었습니다.`);}
  }
  p.pendingUnusedMana=p.mana;
  p.tempMana=0;
}
export function endTurn(state,side) {
  if(state.phase!=="action"||state.current!==side)return false;
  endTurnEffects(state,side);checkGameOver(state);if(state.result)return true;
  state.current=1-side;state.turn++;
  startTurn(state,state.current);
  return true;
}
export function surrender(state,side) {
  if(state.result)return;
  state.result={winner:1-side,draw:false,reason:"항복"};state.phase="result";log(state,`${state.players[side].name} 항복했습니다.`);
}

export function runAiTurn(state) {
  const side=state.current,p=state.players[side];
  if(side===state.human||state.result)return state;
  if(state.phase==="resource") {
    const maxCost=Math.max(0,...p.hand.map(c=>c.cost));
    chooseResource(state, maxCost>=p.mana+2&&p.mana>=1?"reserve":maxCost>=p.mana+1?"burst":"stable");
  }
  if(state.phase!=="action")return state;
  const difficulty=state.difficulty;
  // Attacks first: remove a vulnerable taunt or threaten the hero.
  let guard=0,acted=true;
  while(acted&&guard++<20&&!state.result) {
    acted=false;
    for(const u of ownUnits(state,side)) {
      const legal=legalTargets(state,side,u.iid);
      if(!legal.length)continue;
      let target=legal.find(t=>t.kind==="unit"&&findUnit(state,1-side,t.iid)?.unit.taunt);
      if(!target&&legal.length)target=legal.find(t=>t.kind==="unit"&&findUnit(state,1-side,t.iid)?.unit.hp<=u.atk)||legal[0];
      if(target){attack(state,side,u.iid,target);acted=true;break;}
    }
  }
  if(state.result)return state;
  // Play legal cards from lowest cost upward. The simple difficulty skips target optimization.
  let plays=0;
  const maxPlays=difficulty==="쉬움"?2:12;
  while(plays++<maxPlays&&!state.result) {
    const options=p.hand.map((c,i)=>({c,i})).filter(x=>p.mana>=x.c.cost).sort((a,b)=>a.c.cost-b.c.cost);
    const candidate=options.find(x=>x.c.type==="하수인"&& (firstEmpty(p,"front")>=0||firstEmpty(p,"rear")>=0))
      || options.find(x=>x.c.type==="주문");
    if(!candidate)break;
    const c=candidate.c;
    if(c.type==="하수인") {
      const row=firstEmpty(p,"front")>=0?"front":"rear",idx=firstEmpty(p,row);
      playCard(state,side,candidate.i,row,idx);
    } else {
      let target=null;
      if(needsTarget(c.effect)) {
        const hostile=["damage2","damage3_restricted","weaken_front","damage2_freeze","spell_ember","damage3_rear4"].includes(c.effect);
        const friendly=["shield","heal3","heal2","buff2","swap","call_front","move_draw"].includes(c.effect);
        if(hostile){const t=rand(enemyUnits(state,side));target=t?{side:1-side,iid:t.iid}:null;}
        if(friendly){const t=rand(ownUnits(state,side));target=t?{side,iid:t.iid}:null;}
        if(!target)break;
      }
      playCard(state,side,candidate.i,null,null,target);
    }
  }
  if(state.result)return state;
  // One free movement if it creates a legal rear ranged attack next turn.
  if(difficulty==="보통"&&!p.moved) {
    const candidate=ownUnits(state,side).find(u=>u.row==="rear"&&u.effect==="C03"&&p.board.front.some(x=>!x));
    if(candidate)moveMinion(state,side,candidate.iid,"front",firstEmpty(p,"front"));
  }
  endTurn(state,side);
  return state;
}

export function stateSummary(state) {
  return {
    turn:state.turn,current:state.current,phase:state.phase,
    players:state.players.map(p=>({name:p.name,hp:p.heroHp,mana:p.mana,maxMana:p.maxMana,hand:p.hand.length,deck:p.deck.length,front:p.board.front,rear:p.board.rear})),
    result:state.result
  };
}
