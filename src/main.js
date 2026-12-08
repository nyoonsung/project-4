import "../styles.css";
import { CARDS, CARD_BY_ID, STARTER_DECK, PACK_CARDS, RARITIES, RARITY_DUST, RARITY_COST, TOKEN_CARDS } from "./cards.js";
import { createMatch, prepareOpeningHands, replaceCards, chooseResource, playCard, attack, legalTargets, moveMinion, endTurn, surrender, runAiTurn, allUnits, findUnit, effectiveAttack, effectiveRanged, effectiveTaunt } from "./engine.js";

const SAVE_KEY = "project4.save.v1";
const $ = (selector, root=document) => root.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today = () => new Date().toLocaleDateString("sv-SE");
const monday = () => { const d=new Date(); d.setDate(d.getDate()-((d.getDay()+6)%7)); return d.toLocaleDateString("sv-SE"); };
const counts = list => list.reduce((out,id)=>(out[id]=(out[id]||0)+1,out),{});
const defaultDaily = () => [
 {id:"play",title:"전장에 발을 들여라",desc:"대전 2회 완료",goal:2,progress:0,gold:30,dust:10,claimed:false},
 {id:"summon",title:"전열을 채워라",desc:"하수인 12장 소환",goal:12,progress:0,gold:30,dust:10,claimed:false},
 {id:"spell",title:"마법 연구",desc:"주문 6회 사용",goal:6,progress:0,gold:30,dust:10,claimed:false}
];
const defaultWeekly = () => [
 {id:"weeklyPlay",title:"전장의 단골",desc:"대전 3회 완료",goal:3,progress:0,gold:100,dust:50,claimed:false},
 {id:"weeklyWin",title:"승리를 향해",desc:"대전 5회 승리",goal:5,progress:0,gold:100,dust:50,claimed:false},
 {id:"weeklyUse",title:"카드의 흐름",desc:"카드 20장 사용",goal:20,progress:0,gold:100,dust:50,claimed:false}
];
function createPlayerId(){
 try { if(typeof crypto!=="undefined"&&crypto.randomUUID)return crypto.randomUUID(); } catch {}
 return "p_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,12);
}
function freshProfile(){
 const owned=counts(STARTER_DECK);
 return {version:1,playerId:createPlayerId(),name:"모험가",gold:200,dust:0,collection:owned,decks:[{name:"기본 덱",cards:[...STARTER_DECK]}],activeDeck:0,freePacks:0,pity:0,tutorialDone:false,dailyDate:today(),weeklyDate:monday(),dailyBonus:false,dailyMissions:defaultDaily(),weeklyMissions:defaultWeekly(),dailyFirstWin:"",friendlyRewardedPairs:{},stats:{games:0,wins:0,losses:0,draws:0,summons:0,spells:0,uses:0},settings:{font:100,contrast:false,skip:false,shake:true,music:35,sfx:70}};
}
function loadProfile(){
 try{
  const saved=JSON.parse(localStorage.getItem(SAVE_KEY)||"null"),base=freshProfile();
  if(!saved||saved.version!==1)return base;
  return {...base,...saved,collection:{...base.collection,...(saved.collection||{})},stats:{...base.stats,...(saved.stats||{})},settings:{...base.settings,...(saved.settings||{})},dailyMissions:saved.dailyMissions||base.dailyMissions,weeklyMissions:saved.weeklyMissions||base.weeklyMissions};
 }catch{return freshProfile();}
}
let profile=loadProfile();
function save(){localStorage.setItem(SAVE_KEY,JSON.stringify(profile));}
function rotateMissions(){
 if(profile.dailyDate!==today()){profile.dailyDate=today();profile.dailyBonus=false;profile.dailyMissions=defaultDaily();}
 if(profile.weeklyDate!==monday()){profile.weeklyDate=monday();profile.weeklyMissions=defaultWeekly();}
 save();
}
rotateMissions();

let screen="home",game=null,gameMode="practice",modal="",selectedCard=-1,selectedAttacker=null,selectedMover=null,selectedMulligan=new Set(),difficulty="보통",aiBusy=false,clock=null,settled=false,turnStats={summons:0,spells:0,uses:0},filters={q:"",rarity:"전체",type:"전체",owned:"전체"},deckSearch="",deckDraft=null,packResults=null,tutorialStep=0,toastHandle=null;
let online=false,roomSocket=null,roomCode="",onlineRole="",localSide=0,reconnectTimeout=null,reconnectDeadline=0,onlinePeerDisconnected=false;
const app=$("#app");

function toast(message){
 const old=$(".toast"); if(old)old.remove();
 const el=document.createElement("div");el.className="toast";el.textContent=message;document.body.appendChild(el);
 clearTimeout(toastHandle);toastHandle=setTimeout(()=>el.remove(),2500);
}
function openModal(title,body,actions=""){
 modal='<div class="modal-backdrop" data-act="backdrop"><div class="modal"><div class="modal-head"><h2>'+title+'</h2><button class="close-btn" data-act="close-modal">✕</button></div>'+body+(actions?'<div class="btn-row" style="justify-content:flex-end;margin-top:16px">'+actions+'</div>':'')+'</div></div>';
 render();
}
function closeModal(){modal="";render();}
function rarityClass(r){return r==="전설"?"legendary":r==="영웅"?"epic":r==="희귀"?"rare":"common";}
function emoji(c){
 const map=[["병문","🛡️"],["도현","🔮"],["태완","🏃"],["태윤","📖"],["주원","🗝️"],["기훈","🌊"],["단영","🎁"],["재원","🥊"],["시형","🌙"],["유민","🍜"],["현성","💪"],["원호","🦈"],["기석","⚡"],["준수","✨"],["찬서","🥋"],["세정","📚"],["멧돼지","🐗"],["버섯","🍄"],["새","🕊️"],["용","🐉"],["별","⭐"],["수정","💎"],["방패","🛡️"],["도깨비","👹"],["거북","🐢"],["번개","⚡"],["사슴","🦌"],["골렘","🗿"],["마녀","🧙"]];
 for(const [k,v] of map)if(c.name.includes(k))return v;
 return c.type==="주문"?"✨":"🧙";
}
const FRIEND_PORTRAITS={
 L01:"soldier.png",L02:"female.png",L03:"adventurer.png",L04:"player.png",
 L05:"female.png",L06:"zombie.png",L07:"adventurer.png",L08:"soldier.png",
 L09:"female.png",L10:"player.png",L11:"soldier.png",L12:"player.png",
 L13:"soldier.png",L14:"player.png",L15:"soldier.png",L16:"female.png"
};
function cardPortrait(c){
 if(c.type!=="하수인")return null;
 if(FRIEND_PORTRAITS[c.id])return FRIEND_PORTRAITS[c.id];
 const name=c.name||"";
 if(/마녀|술사|점쟁이|예언자|사서|약초사|약제사|마술|치유|무희|안내자|안내꾼|집배원|수집가/.test(name))return "female.png";
 if(/기사|수호|창병|용병|장군|검객|전사|대장|기사견|병문|정비공/.test(name))return "soldier.png";
 if(/도깨비|고블린|버섯|거북|골렘|사슴|여우|용암|도롱뇽|히드라|멧돼지|벌레|도마뱀|매기사|나방|들소|황새|수레|괴물|포자/.test(name))return "zombie.png";
 if(/참새|제비|정찰|매|새|종달새|나비|운반선|연 조종사/.test(name))return "player.png";
 return "adventurer.png";
}
function portraitHTML(c){
 const portrait=cardPortrait(c);
 return portrait?'<img class="card-portrait" src="/assets/cards/'+portrait+'" alt="" loading="lazy">':'<span class="art-icon">'+emoji(c)+'</span>';
}
function cardHTML(c,options={}){
 const small=!!options.small, owned=options.owned;
 const cls=small?"hand-card":"collection-card rarity-"+rarityClass(c.rarity);
 const stats=c.type==="하수인"?'<div class="card-stats"><span>⚔ '+c.atk+'</span><span>♥ '+c.hp+'</span></div>':'<div class="card-stats"><span>주문</span><span></span></div>';
 return '<div class="'+cls+'" data-card="'+c.id+'" '+(small?'':'data-act="detail" data-id="'+c.id+'"')+'>'+
  '<div class="card-art '+rarityClass(c.rarity)+'"><span class="rarity-tag rarity-'+c.rarity+'">'+c.rarity+'</span><span class="card-cost">'+c.cost+'</span>'+portraitHTML(c)+'</div>'+
  '<div class="card-info"><div class="card-name">'+esc(c.name)+'</div>'+stats+'<div class="card-text">'+esc(c.text)+'</div></div>'+
  (owned!==undefined?'<span class="card-count">'+owned+'장</span>':'')+'</div>';
}
const navItems=[["home","⌂","대전 홈"],["collection","▤","컬렉션"],["deck","▣","덱 편집"],["shop","◇","상점"],["missions","☷","임무"],["tutorial","✦","튜토리얼"],["settings","⚙","설정"]];
function header(){
 return '<header class="topbar"><div class="brand"><div class="brand-mark">Ⅳ</div><div><div class="brand-name">프로젝트 4</div><div class="brand-sub">FANTASY CARD BATTLEGROUND</div></div></div><div class="top-stats"><div class="stat-pill">◈ <b>'+profile.gold.toLocaleString()+'</b> 골드</div><div class="stat-pill">✧ <b>'+profile.dust.toLocaleString()+'</b> 조각</div><div class="profile"><div class="avatar">🧙</div><span>'+esc(profile.name)+'</span></div></div></header>';
}
function layout(body,active=screen){
 return '<div class="app-shell">'+header()+'<aside class="sidebar"><div class="side-label">MAIN MENU</div>'+navItems.map(([id,icon,label])=>'<button class="nav-btn '+(active===id?'active':'')+'" data-nav="'+id+'"><span class="nav-icon">'+icon+'</span><span class="nav-text">'+label+'</span></button>').join("")+'<div class="side-bottom"><b>첫 출시 규칙</b><br>전열 3칸 · 후열 3칸<br>영웅 체력 30 · 최대 자원 10<br><span class="muted">이 브라우저에 진행 상황이 저장됩니다.</span></div></aside><main class="main-content">'+body+'</main></div>'+modal;
}
function pageHead(kicker,title,description,actions=""){
 return '<div class="page-head"><div><div class="eyebrow">'+kicker+'</div><h1 class="page-title">'+title+'</h1><p class="page-desc">'+description+'</p></div>'+actions+'</div>';
}
function homeView(){
 const daily=profile.dailyMissions.filter(m=>m.progress>=m.goal&&!m.claimed).length;
 return layout(pageHead("WELCOME, ADVENTURER","전장을 지배할 준비가 되었나?","전열을 세우고, 후열을 지키며, 자원 운용의 순간을 선택하세요.")+
 '<section class="home-hero"><div class="hero-copy"><div class="eyebrow">THE FRONTLINE AWAITS</div><h2 class="hero-title">전열을 세우고<br><span>운명을 뒤집어라.</span></h2><p class="hero-desc">기묘한 친구 특수 카드와 판타지 생물을 모아 30장 덱을 만드세요. 안정·몰아쓰기·비축, 매 턴의 선택이 승패를 가릅니다.</p><div class="btn-row" style="margin-top:24px"><button class="btn btn-primary" data-act="practice">연습 대전 시작 →</button><button class="btn btn-quiet" data-nav="deck">내 덱 편집</button></div></div><div class="hero-art"><div class="sigil"><div class="sigil-core">⚔️</div></div></div></section>'+
 '<div class="home-grid"><div class="panel mode-card"><div class="mode-icon">⚔️</div><div><h3>연습 대전</h3><p>쉬움 또는 보통 난이도의 AI와 정식 규칙으로 대전합니다.</p></div><button class="btn btn-primary" data-act="practice">입장</button></div><div class="panel mode-card"><div class="mode-icon">🤝</div><div><h3>친선 대전</h3><p>6자리 초대 코드로 친구와 실시간 대전을 엽니다.</p></div><button class="btn" data-act="friend">방 만들기</button></div><div class="panel panel-pad"><div class="section-title">모험가 기록</div><div class="grid-3"><div><div class="eyebrow">승리</div><div class="page-title gold" style="font-size:25px">'+profile.stats.wins+'</div></div><div><div class="eyebrow">패배</div><div class="page-title" style="font-size:25px">'+profile.stats.losses+'</div></div><div><div class="eyebrow">대전</div><div class="page-title" style="font-size:25px">'+profile.stats.games+'</div></div></div></div><div class="panel panel-pad"><div class="section-title">오늘의 임무 <span class="gold">'+daily+'개 수령 대기</span></div>'+profile.dailyMissions.slice(0,2).map(m=>'<div style="margin:10px 0"><div style="display:flex;justify-content:space-between;font-size:11px"><b>'+esc(m.title)+'</b><span class="muted">'+m.progress+'/'+m.goal+'</span></div><div class="progress" style="margin-top:6px"><span style="width:'+Math.min(100,m.progress/m.goal*100)+'%"></span></div></div>').join("")+'<button class="btn btn-quiet btn-small" data-nav="missions">임무 확인</button></div></div>',"home");
}
function collectionView(){
 const q=filters.q.toLowerCase();
 const list=CARDS.filter(c=>(!q||c.name.toLowerCase().includes(q)||c.text.toLowerCase().includes(q))&&(filters.rarity==="전체"||c.rarity===filters.rarity)&&(filters.type==="전체"||c.type===filters.type)&&(filters.owned==="전체"||(filters.owned==="보유"?(profile.collection[c.id]||0)>0:(profile.collection[c.id]||0)===0)));
 const owned=CARDS.filter(c=>(profile.collection[c.id]||0)>0).length;
 const body=pageHead("CARD LIBRARY","컬렉션","카드의 효과와 희귀도를 확인하고, 제작 조각으로 새로운 카드를 제작하세요. 보유 "+owned+"/122종.")+
 '<div class="toolbar"><input class="field" style="flex:1;min-width:170px" placeholder="카드 이름 또는 효과 검색" data-filter="q" value="'+esc(filters.q)+'"><select class="field select" data-filter="rarity"><option>전체</option>'+RARITIES.map(r=>'<option '+(filters.rarity===r?'selected':'')+'>'+r+'</option>').join("")+'</select><select class="field select" data-filter="type"><option>전체</option><option '+(filters.type==="하수인"?"selected":"")+'>하수인</option><option '+(filters.type==="주문"?"selected":"")+' >주문</option></select><select class="field select" data-filter="owned"><option>전체</option><option '+(filters.owned==="보유"?"selected":"")+' >보유</option><option '+(filters.owned==="미보유"?"selected":"")+' >미보유</option></select><span class="subtle">'+list.length+'장 표시</span></div>'+
 (list.length?'<div class="card-grid">'+list.map(c=>cardHTML(c,{owned:profile.collection[c.id]||0})).join("")+'</div>':'<div class="empty-state">조건에 맞는 카드가 없습니다.</div>');
 return layout(body,"collection");
}
function deckErrors(deck){
 const errors=[],c=counts(deck);if(deck.length!==30)errors.push("덱은 정확히 30장이어야 합니다. ("+deck.length+"/30)");
 let specials=0;
 for(const [id,n] of Object.entries(c)){const card=CARD_BY_ID[id];if(!card)continue;const limit=card.rarity==="전설"?1:2;if(n>limit)errors.push(card.name+": 최대 "+limit+"장");if(n>(profile.collection[id]||0))errors.push(card.name+": 보유 수량 부족");if(card.special)specials+=n;}
 if(specials>5)errors.push("친구 특수 전설은 덱 전체 최대 5장입니다.");
 return errors;
}
function deckView(){
 deckDraft=deckDraft||[...profile.decks[profile.activeDeck].cards];
 const q=deckSearch.toLowerCase(),list=CARDS.filter(c=>(profile.collection[c.id]||0)>0&&(!q||c.name.toLowerCase().includes(q))&&(filters.rarity==="전체"||c.rarity===filters.rarity));
 const c=counts(deckDraft),costs=Array.from({length:10},(_,i)=>deckDraft.filter(id=>CARD_BY_ID[id]?.cost===i).length),max=Math.max(1,...costs),errors=deckErrors(deckDraft);
 return layout(pageHead("DECK FORGE","덱 편집","정확히 30장의 카드로 전열·후열 시너지와 비용 곡선을 설계하세요.",'<button class="btn btn-primary" data-act="save-deck" '+(errors.length?'disabled':'')+'>덱 저장</button>')+
 '<div class="deck-layout"><section class="panel panel-pad"><div style="display:flex;justify-content:space-between"><h2 class="section-title">보유 카드</h2><span class="subtle">선택한 카드를 +로 추가</span></div><div class="toolbar"><input class="field" placeholder="카드 검색" value="'+esc(deckSearch)+'" data-deck-search style="flex:1"><select class="field select" data-deck-rarity><option>전체</option>'+RARITIES.map(r=>'<option '+(filters.rarity===r?'selected':'')+'>'+r+'</option>').join("")+'</select></div><div class="deck-list">'+list.map(card=>'<div class="deck-row"><span class="cost-dot">'+card.cost+'</span><div class="deck-name">'+esc(card.name)+' <small>'+card.rarity+' · '+card.type+'</small></div><small>'+(c[card.id]||0)+'/'+(profile.collection[card.id]||0)+'</small><button data-act="deck-add" data-id="'+card.id+'">＋</button></div>').join("")+'</div></section>'+
 '<aside><div class="panel panel-pad"><div style="display:flex;justify-content:space-between"><h2 class="section-title">현재 덱</h2><b class="gold">'+deckDraft.length+'/30</b></div><input class="field" style="width:100%;margin-bottom:12px" value="'+esc(profile.decks[profile.activeDeck].name)+'" data-deck-name><div class="deck-list" style="max-height:280px">'+deckDraft.map((id,i)=>{const card=CARD_BY_ID[id];return '<div class="deck-row"><span class="cost-dot">'+card.cost+'</span><div class="deck-name">'+esc(card.name)+'</div><button data-act="deck-remove" data-index="'+i+'">−</button></div>';}).join("")+'</div><div class="section-title" style="font-size:15px;margin-top:17px">비용 곡선</div><div class="curve-bars">'+costs.map((n,i)=>'<div class="curve-item"><span>'+n+'</span><div class="curve-bar" style="height:'+Math.max(3,n/max*62)+'px"></div><span>'+i+'</span></div>').join("")+'</div><div class="subtle">하수인 '+deckDraft.filter(id=>CARD_BY_ID[id].type==="하수인").length+'장 · 주문 '+deckDraft.filter(id=>CARD_BY_ID[id].type==="주문").length+'장</div>'+(errors.length?'<div class="notice" style="margin-top:12px">'+errors.map(esc).join("<br>")+'</div>':'<div class="notice" style="margin-top:12px">덱 구성이 유효합니다.</div>')+'</div></aside></div>',"deck");
}
function roll(weighted){const max=weighted.reduce((n,x)=>n+x.weight,0);let v=Math.random()*max;for(const x of weighted){v-=x.weight;if(v<0)return x.rarity;}return weighted.at(-1).rarity;}
function openPack(free){
 if(!free&&profile.gold<100){toast("골드가 부족합니다.");return;}
 if(free&&profile.freePacks<=0){toast("무료 팩이 없습니다.");return;}
 if(free)profile.freePacks--;else profile.gold-=100;
 const slots=[];for(let i=0;i<4;i++)slots.push(roll([{rarity:"일반",weight:75},{rarity:"희귀",weight:20},{rarity:"영웅",weight:4},{rarity:"전설",weight:1}]));
 let fifth=roll([{rarity:"희귀",weight:80},{rarity:"영웅",weight:17},{rarity:"전설",weight:3}]);
 if(profile.pity>=9&&!slots.includes("전설"))fifth="전설";slots.push(fifth);
 const used=new Set();let legend=slots.includes("전설"),results=[];
 for(const rarity of slots){
  const pool=PACK_CARDS.filter(c=>c.rarity===rarity&&!used.has(c.id));
  const fresh=pool.filter(c=>(profile.collection[c.id]||0)<(rarity==="전설"?1:2));
  const chosen=(fresh.length?fresh:pool).length?(fresh.length?fresh:pool)[Math.floor(Math.random()*(fresh.length?fresh:pool).length)]:null;
  if(chosen){used.add(chosen.id);const have=profile.collection[chosen.id]||0,cap=rarity==="전설"?1:2;if(have<cap){profile.collection[chosen.id]=have+1;results.push({card:chosen,new:have===0,dust:0});}else{const dust=RARITY_DUST[rarity];profile.dust+=dust;results.push({card:chosen,new:false,dust});}}
  else {const dust=RARITY_DUST[rarity];profile.dust+=dust;results.push({card:null,new:false,dust});}
 }
 profile.pity=legend?0:profile.pity+1;packResults=results;save();
 const rows=results.map(x=>x.card?'<div class="pack-result-card">'+cardHTML(x.card,{owned:x.new?"신규":x.dust?"중복":"보유"})+'<div class="subtle" style="text-align:center">'+(x.new?"신규 획득":x.dust?"중복 → "+x.dust+"조각":"보유 카드")+'</div></div>':'<div class="pack-result-card panel panel-pad">중복 보호<br><b class="gold">+'+x.dust+' 조각</b></div>').join("");
 openModal("카드팩 개봉",'<p class="subtle">5장의 카드가 공개되었습니다. 마지막 슬롯은 희귀 이상을 보장합니다.</p><div class="result-pack">'+rows+'</div><div class="notice">전설 천장 진행도: '+profile.pity+'/9</div>','<button class="btn btn-primary" data-act="close-modal">확인</button>');
}
function shopView(){
 return layout(pageHead("THE MARKET","카드 상점","대전과 임무로 얻은 골드로 카드팩을 구매하고, 중복은 제작 조각으로 바꾸세요.")+
 '<div class="shop-layout"><section class="panel panel-pad"><div class="eyebrow">FIVE CARD PACK</div><h2 class="section-title" style="font-size:23px">운명의 카드팩</h2><p class="page-desc">한 팩은 5장입니다. 5번째 슬롯은 희귀 이상을 보장합니다.</p><div class="pack-display"><div class="pack-art"><span>✧</span></div></div><div class="btn-row" style="justify-content:center;margin-top:14px"><button class="btn btn-primary" data-act="buy-pack" '+(profile.gold<100?'disabled':'')+'>100 골드로 열기</button><button class="btn" data-act="free-pack" '+(profile.freePacks<1?'disabled':'')+'>무료 팩 '+profile.freePacks+'개</button></div></section><aside class="panel panel-pad"><h2 class="section-title">슬롯별 등장 확률</h2><table class="prob-table"><tr><th>슬롯</th><th>일반</th><th>희귀</th><th>영웅</th><th>전설</th></tr><tr><td>1~4번</td><td>75%</td><td>20%</td><td>4%</td><td>1%</td></tr><tr><td>5번</td><td>0%</td><td>80%</td><td>17%</td><td>3%</td></tr></table><div class="notice" style="margin-top:18px">전설 획득 없이 9팩을 열면 다음 팩에서 전설을 보장합니다. 현재 '+profile.pity+'/9. 미보유 카드 우선, 한 팩 안 같은 카드 중복 없음.</div><div class="section-title" style="font-size:15px;margin-top:18px">중복 변환 · 제작 비용</div><table class="prob-table">'+RARITIES.map(r=>'<tr><td>'+r+'</td><td>중복 +'+RARITY_DUST[r]+' 조각</td><td>제작 '+RARITY_COST[r]+' 조각</td></tr>').join("")+'</table></aside></div>',"shop");
}
function missionRows(list,weekly){
 return list.map(m=>'<div class="mission-row"><div class="mission-icon">'+(m.id.includes("Win")?"🏆":m.id.includes("spell")?"✨":m.id.includes("summon")?"🛡️":"⚔️")+'</div><div class="mission-detail"><b>'+esc(m.title)+'</b><p>'+esc(m.desc)+'</p><div class="progress"><span style="width:'+Math.min(100,m.progress/m.goal*100)+'%"></span></div></div><div class="mission-reward">'+m.gold+'G · '+m.dust+'조각</div><button class="btn btn-small '+(m.progress>=m.goal&&!m.claimed?"btn-primary":"btn-quiet")+'" data-act="claim" data-id="'+m.id+'" data-week="'+(weekly?1:0)+'" '+(m.progress<m.goal||m.claimed?"disabled":"")+'>'+(m.claimed?"수령 완료":"받기")+'</button></div>').join("");
}
function missionsView(){
 rotateMissions();
 return layout(pageHead("DAILY & WEEKLY","임무","대전과 카드 사용으로 골드와 제작 조각을 얻으세요.")+
 '<div class="grid-2"><section class="panel panel-pad"><div class="section-title">오늘의 임무</div>'+missionRows(profile.dailyMissions,false)+'<button class="btn btn-primary" data-act="daily-bonus" '+(profile.dailyMissions.some(m=>!m.claimed)||profile.dailyBonus?"disabled":"")+' style="margin-top:12px">일일 임무 완수 보너스 +20골드</button></section><section class="panel panel-pad"><div class="section-title">주간 임무</div>'+missionRows(profile.weeklyMissions,true)+'</section></div>',"missions");
}
const tutorial = [
 ["전장 살펴보기","전장은 3칸 전열과 3칸 후열로 구성됩니다. 전열은 적의 일반 공격을 먼저 받고, 후열은 지원과 원거리 공격에 유리합니다."],
 ["하수인 소환","내 손패에서 하수인을 선택하고 빈 슬롯을 누르면 소환됩니다. 소환된 턴에는 돌진이 없는 하수인이 공격할 수 없습니다."],
 ["공격과 도발","공격 가능한 하수인을 선택한 뒤 합법 대상에 표시되는 적을 누르세요. 도발 하수인이 있으면 반드시 도발부터 공격해야 합니다."],
 ["자원 운용","안정은 기본 운용, 몰아쓰기는 이번 턴 +2 뒤 다음 턴 -2, 비축은 이번 턴 -1 뒤 다음 턴 +1입니다."],
 ["주문·회복·보호막","주문은 자기 턴에 사용할 수 있습니다. 보호막은 다음 피해 한 번을 막고, 회복은 최대 체력을 넘지 않습니다."],
 ["수집과 팩","상점 팩은 100골드에 5장입니다. 마지막 슬롯은 희귀 이상을 보장하고, 전설을 9팩 연속 얻지 못하면 다음 팩에서 보장됩니다."]
];
function tutorialView(){
 const [title,desc]=tutorial[tutorialStep];
 return layout(pageHead("FIELD MANUAL","튜토리얼","기본 전투 규칙과 카드 수집 흐름을 단계별로 익힙니다.")+
 '<div class="panel panel-pad" style="max-width:760px;margin:auto"><div class="eyebrow">LESSON '+(tutorialStep+1)+' / '+tutorial.length+'</div><h2 class="page-title" style="font-size:28px">'+title+'</h2><p class="page-desc" style="font-size:14px;margin:18px 0 30px">'+desc+'</p><div class="progress"><span style="width:'+((tutorialStep+1)/tutorial.length*100)+'%"></span></div><div class="btn-row" style="justify-content:space-between;margin-top:22px"><button class="btn btn-quiet" data-act="tutorial-prev" '+(tutorialStep===0?"disabled":"")+'>이전</button><button class="btn btn-primary" data-act="tutorial-next">'+(tutorialStep===tutorial.length-1?"튜토리얼 완료":"다음")+'</button></div></div>',"tutorial");
}
function settingsView(){
 const toggles=[["contrast","고대비 모드","텍스트와 전장 구분을 더 선명하게 표시합니다."],["shake","화면 흔들림","전투 연출에 화면 흔들림을 사용합니다."],["skip","연출 건너뛰기","카드 공개·전투 연출을 간결하게 표시합니다."]];
 return layout(pageHead("GAME SETTINGS","설정","화면과 연출을 취향에 맞게 조절합니다.")+
 '<div class="panel panel-pad" style="max-width:760px">'+toggles.map(([key,title,desc])=>'<div class="settings-row"><div><b>'+title+'</b><small>'+desc+'</small></div><button class="toggle '+(profile.settings[key]?"on":"")+'" data-act="toggle" data-key="'+key+'"><span></span></button></div>').join("")+
 '<div class="settings-row"><div><b>글자 크기</b><small>현재 '+profile.settings.font+'%</small></div><input type="range" min="85" max="125" step="5" value="'+profile.settings.font+'" data-setting="font"></div><div class="settings-row"><div><b>효과음 크기</b><small>현재 '+profile.settings.sfx+'%</small></div><input type="range" min="0" max="100" value="'+profile.settings.sfx+'" data-setting="sfx"></div><div class="settings-row"><div><b>저장 데이터 초기화</b><small>수집·골드·덱·임무를 모두 삭제합니다.</small></div><button class="btn btn-danger btn-small" data-act="reset">초기화</button></div></div>',"settings");
}

function posOf(p,iid){for(const row of ["front","rear"])for(let i=0;i<3;i++)if(p.board[row][i]?.iid===iid)return {row,index:i};return null;}
function unitName(u){return esc(u.name);}
function unitHTML(u,side,row,index){
 const own=side===localSide;
 const effect=selectedCard>=0?game.players[localSide].hand[selectedCard]?.effect:null;
 const hostile=["damage2","damage3_restricted","spell_ember","damage2_freeze","damage3_rear4","weaken_front","ally_fights"].includes(effect);
 const legal=selectedAttacker&&side!==localSide&&legalTargets(game,localSide,selectedAttacker).some(t=>t.kind==="unit"&&t.iid===u.iid);
 const spell=selectedCard>=0&&(hostile?side!==localSide:side===localSide);
 const selected=selectedAttacker===u.iid||selectedMover===u.iid;
 const taunt=effectiveTaunt(game,side,u),ranged=effectiveRanged(game,side,u);
 const badges=[taunt?"도발":"",ranged?"원거리":"",u.charge?"돌진":"",u.shield?"보호막":"",u.stealth?"잠행":""].filter(Boolean).join(" · ");
 const canAttack=legalTargets(game,side,u.iid).length>0;
 return '<div class="unit-card '+(taunt?"taunt ":"")+(u.shield?"shield ":"")+(selected?"selected":"")+'" data-act="'+(legal||spell?"target-unit":"unit")+'" data-side="'+side+'" data-iid="'+u.iid+'"><div class="unit-name">'+unitName(u)+'</div><div class="unit-art">'+(CARD_BY_ID[u.id]?portraitHTML(CARD_BY_ID[u.id]):"✨")+'</div><div class="unit-stats"><span>⚔ '+effectiveAttack(game,side,u)+'</span><span>♥ '+u.hp+'/'+u.maxHp+'</span></div><div class="unit-keywords">'+badges+'</div>'+(own&&game.current===localSide&&game.phase==="action"?'<div class="unit-actions"><button data-act="unit-attack" data-iid="'+u.iid+'" '+(!canAttack?"disabled":"")+'>공격</button><button data-act="unit-move" data-iid="'+u.iid+'" '+(game.players[localSide].moved||u.attackedTurn===game.turn||u.movedTurn===game.turn?"disabled":"")+'>이동</button></div>':'')+'</div>';
}
function slotHTML(side,row,index){
 const unit=game.players[side].board[row][index],own=side===localSide;
 const playable=own&&game.current===localSide&&game.phase==="action"&&selectedCard>=0&&game.players[localSide].hand[selectedCard]?.type==="하수인";
 const mover=own&&selectedMover&&game.current===localSide&&game.phase==="action";
 return '<div class="slot '+row+' '+((playable||mover)?"legal":"")+'" data-act="'+(unit?(side===localSide?"own-slot":"enemy-slot"):"slot")+'" data-side="'+side+'" data-row="'+row+'" data-index="'+index+'">'+(unit?unitHTML(unit,side,row,index):'<span class="slot-empty">'+(row==="front"?"전열":"후열")+' '+(index+1)+'</span>')+'</div>';
}
function resourcePanel(){
 if(game.phase!=="resource"||game.current!==localSide)return "";
 const p=game.players[localSide];
 const previous=p.lastChoice==="burst"?"지난 선택 효과: 기본 자원 -2 적용":p.lastChoice==="reserve"?"지난 선택 효과: 임시 자원 +1 적용":p.lastChoice==="stable"?"지난 선택: 안정 운용":"";
 return '<div class="choice-panel"><div class="choice-heading"><b>이번 턴의 자원 운용을 선택하세요</b><small>'+previous+'</small></div><button class="choice-card" data-act="resource" data-choice="stable"><b>안정 운용</b><small>추가 효과 없음. 다음 턴 불이익도 없습니다.</small></button><button class="choice-card" data-act="resource" data-choice="burst"><b>몰아쓰기 · +2</b><small>이번 턴 임시 자원 +2, 다음 턴 기본 자원 -2.</small></button><button class="choice-card" data-act="resource" data-choice="reserve" '+(p.mana<1?"disabled":"")+'><b>비축 · -1</b><small>이번 턴 자원 1을 지불하고 다음 턴 임시 자원 +1.</small></button></div>';
}
function mulliganPanel(){
 if(game.phase!=="mulligan"||game.mulliganDone[localSide])return "";
 const hand=game.players[localSide].hand;
 return '<div class="mulligan-area"><h3>시작 손패 교체</h3><p>바꿀 카드를 선택한 뒤 확인하세요. 선택한 수만큼 다시 뽑습니다.</p><div class="mulligan-cards">'+hand.map((c,i)=>'<button class="mulligan-card '+(selectedMulligan.has(i)?"selected":"")+'" data-act="mulligan-toggle" data-index="'+i+'">'+esc(c.name)+'<small>비용 '+c.cost+'</small></button>').join("")+'</div><button class="btn btn-primary btn-small" data-act="mulligan-confirm" style="margin-top:10px">교체 확정</button></div>';
}
function matchView(){
 if(!game)return homeView();
 const mine=game.players[localSide],enemy=game.players[1-localSide],myTurn=game.current===localSide,waiting=!myTurn||game.phase==="resource"||game.phase==="mulligan";
 const hand=mine.hand.map((c,i)=>'<div data-act="hand" data-index="'+i+'" class="hand-card '+(selectedCard===i?"selected":"")+'">'+
 '<div class="card-art '+rarityClass(c.rarity)+'"><span class="rarity-tag rarity-'+c.rarity+'">'+c.rarity+'</span><span class="card-cost">'+c.cost+'</span>'+portraitHTML(c)+'</div><div class="card-info"><div class="card-name">'+esc(c.name)+'</div><div class="card-stats"><span>'+(c.type==="하수인"?"⚔ "+c.atk+" · ♥ "+c.hp:"주문")+'</span><span></span></div><div class="card-text">'+esc(c.text)+'</div></div></div>').join("");
 const hero=side=>'<div class="hero-panel '+(side===1-localSide?"enemy":"") + '" data-act="hero" data-side="'+side+'"><div class="hero-portrait">'+(side===localSide?"🧙":"👹")+'</div><div class="hero-info"><div class="hero-name">'+esc(game.players[side].name)+'</div><div class="hero-hp">♥ '+Math.max(0,game.players[side].heroHp)+'</div>'+(side!==localSide?'<div class="opponent-meta"><span class="opponent-hand">▰ ▰ ▰ <b>'+game.players[side].hand.length+'장</b></span><span>덱 '+game.players[side].deck.length+' · 버림 '+game.players[side].graveyard.length+'</span></div>':'')+'</div><span class="resource-display">'+game.players[side].mana+'/'+game.players[side].maxMana+'</span></div>';
 const renderRow=(side,row)=>'<div class="row-label">'+(side===1-localSide?"상대 ":"내 ") +(row==="front"?"전열":"후열")+'</div><div class="board-row">'+[0,1,2].map(i=>slotHTML(side,row,i)).join("")+'</div>';
 return '<div class="match-shell"><div class="match-top">'+hero(1-localSide)+'<div class="turn-clock '+(game.turnSeconds<=15?"warn":"")+'">TURN '+game.turn+' · '+(game.turnSeconds??75)+'s</div>'+hero(localSide)+'</div>'+
 resourcePanel()+mulliganPanel()+
 '<div class="board">'+renderRow(1-localSide,"rear")+renderRow(1-localSide,"front")+'<div class="board-divider">⚜ PROJECT 4 ⚜</div>'+renderRow(localSide,"front")+renderRow(localSide,"rear")+'</div>'+
 '<div class="match-bottom"><div class="player-panel"><div class="hero-mini"><div class="hero-portrait">🧙</div><div><b style="font-size:11px">내 전장</b><div class="hero-hp">♥ '+Math.max(0,mine.heroHp)+'</div></div></div><div class="deck-counts"><span>덱 '+mine.deck.length+'</span><span>버림 '+mine.graveyard.length+'</span><span>손패 '+mine.hand.length+'/10</span></div></div><div class="hand-area">'+hand+'</div></div>'+
 '<div class="match-controls"><div class="subtle">'+(waiting?"상대 또는 선택 단계를 기다리는 중…": "행동 단계 · 자원 "+mine.mana+" · 무료 이동 "+(mine.moved?"사용함":"남음"))+'</div><div class="btn-row"><button class="btn btn-quiet btn-small" data-act="surrender" '+(game.result?"disabled":"")+'>항복</button><button class="btn btn-primary" data-act="end" '+(!myTurn||game.phase!=="action"?"disabled":"")+'>턴 종료 →</button></div></div>'+
 '<div class="match-log">'+game.log.slice(-8).map(x=>'<span>'+esc(x)+'</span>').join("")+'</div>'+modal+'</div>';
}
function resultView(){
 const r=game.result,w=r.winner===null?"무승부":r.winner===localSide?"승리":"패배";
 return layout('<div class="panel result-hero"><div class="eyebrow">BATTLE COMPLETE</div><div style="font-size:54px">'+(r.winner===null?"⚖️":r.winner===localSide?"🏆":"🛡️")+'</div><h1 class="result-title">'+w+'</h1><p class="result-sub">'+esc(r.reason)+' · '+game.turn+'턴 진행</p><div class="grid-3" style="max-width:600px;margin:25px auto"><div><div class="eyebrow">내 영웅</div><div class="page-title" style="font-size:24px">♥ '+Math.max(0,game.players[localSide].heroHp)+'</div></div><div><div class="eyebrow">상대 영웅</div><div class="page-title" style="font-size:24px">♥ '+Math.max(0,game.players[1-localSide].heroHp)+'</div></div><div><div class="eyebrow">획득 보상</div><div class="page-title gold" style="font-size:24px">+'+(game.rewardGold||0)+'G</div></div></div><div class="btn-row" style="justify-content:center"><button class="btn btn-primary" data-act="again">다시하기</button><button class="btn btn-quiet" data-nav="home">메뉴로</button></div></div>',"home");
}
function render(){
 if(screen==="match"){app.innerHTML=game?.result?resultView():matchView();return;}
 const views={home:homeView,collection:collectionView,deck:deckView,shop:shopView,missions:missionsView,tutorial:tutorialView,settings:settingsView};
 app.innerHTML=(views[screen]||homeView)();document.documentElement.style.fontSize=profile.settings.font+"%";
 document.body.classList.toggle("high-contrast",!!profile.settings.contrast);
}
function updateMissions(){
 rotateMissions();
 for(const list of [profile.dailyMissions,profile.weeklyMissions])for(const m of list){
  if(m.claimed)continue;
  if(m.id==="play"||m.id==="weeklyPlay")m.progress++;
  if(m.id==="summon")m.progress+=turnStats.summons;
  if(m.id==="spell")m.progress+=turnStats.spells;
  if(m.id==="weeklyWin"&&game.result.winner===localSide)m.progress++;
  if(m.id==="weeklyUse")m.progress+=turnStats.uses;
  m.progress=Math.min(m.goal,m.progress);
 }
}
function finishMatch(){
 if(settled||!game?.result)return;
 settled=true;
 const win=game.result.winner===localSide,draw=game.result.winner===null;
 const played=game.turn>=4&&(game.totalActions||0)>=4;
 const stats=game.players?.[localSide]?.matchStats||turnStats;
 turnStats={summons:stats.summons||0,spells:stats.spells||0,uses:stats.uses||0};
 let gold=0;
 if(played&&gameMode==="practice")gold=5;
 if(played&&gameMode==="friendly") {
  const ids=game.playerIds||[];
  const pair=ids.length===2?ids.slice().sort().join(":"):[profile.playerId,roomCode||"friend"].sort().join(":");
  const last=profile.friendlyRewardedPairs?.[pair];
  if(last!==today()) {
   gold=20+(win?10:0);
   profile.friendlyRewardedPairs=profile.friendlyRewardedPairs||{};
   profile.friendlyRewardedPairs[pair]=today();
  }
 }
 if(win&&played&&profile.dailyFirstWin!==today()&&gameMode==="friendly") {
  gold+=20;
  profile.dailyFirstWin=today();
 }
 profile.gold+=gold;
 profile.stats.games++;
 if(win)profile.stats.wins++;else if(draw)profile.stats.draws++;else profile.stats.losses++;
 profile.stats.summons+=turnStats.summons;
 profile.stats.spells+=turnStats.spells;
 profile.stats.uses+=turnStats.uses;
 updateMissions();game.rewardGold=gold;save();
 clearInterval(clock);
 if(reconnectTimeout){clearTimeout(reconnectTimeout);reconnectTimeout=null;}
 screen="match";render();
}
function applyAction(side,action){
 if(!game||game.result||!action||![0,1].includes(side))return false;
 let success=false;
 if(action.type==="mulligan") {
  if(game.phase!=="mulligan"||game.mulliganDone[side])return false;
  replaceCards(game,side,action.indexes||[]);
  success=game.mulliganDone[side]===true;
 } else if(action.type==="surrender") {
  surrender(game,side);success=!!game.result;
 } else {
  if(game.current!==side)return false;
  if(action.type==="resource")success=chooseResource(game,action.choice);
  if(action.type==="play")success=playCard(game,side,action.handIndex,action.row,action.index,action.target);
  if(action.type==="attack")success=attack(game,side,action.attackerIid,action.target);
  if(action.type==="move")success=moveMinion(game,side,action.iid,action.toRow,action.toIndex);
  if(action.type==="end")success=endTurn(game,side);
 }
 if(game.result)finishMatch();
 return success;
}
function dispatch(action){
 if(!game)return;
 if(online&&onlinePeerDisconnected){toast("상대가 다시 연결될 때까지 기다려 주세요.");return;}
 if(online&&onlineRole==="guest") {
  if(roomSocket?.readyState===WebSocket.OPEN)roomSocket.send(JSON.stringify({type:"action",payload:action}));
  else toast("서버 연결을 복구하고 있습니다.");
  return;
 }
 const changed=applyAction(localSide,action);
 if(!changed)return;
 if(online&&onlineRole==="host"&&roomSocket?.readyState===WebSocket.OPEN)roomSocket.send(JSON.stringify({type:"state",payload:game}));
 render();
 if(game.result){finishMatch();return;}
 maybeAi();
}
function startPractice(){
 clearInterval(clock);
 online=false;onlinePeerDisconnected=false;reconnectDeadline=0;
 if(reconnectTimeout){clearTimeout(reconnectTimeout);reconnectTimeout=null;}
 try{roomSocket?.close();}catch{}
 roomSocket=null;onlineRole="";localSide=0;gameMode="practice";settled=false;
 turnStats={summons:0,spells:0,uses:0};selectedCard=-1;selectedAttacker=null;selectedMover=null;selectedMulligan.clear();
 const deck=profile.decks[profile.activeDeck]?.cards||STARTER_DECK;
 const errors=deckErrors(deck);if(errors.length){toast(errors[0]);screen="deck";render();return;}
 game=createMatch(deck,difficulty);prepareOpeningHands(game);screen="match";render();startClock();maybeAi();
}
function maybeAi(){
 if(online||!game||game.result||game.current===localSide||game.phase==="mulligan"||aiBusy)return;
 aiBusy=true;setTimeout(()=>{aiBusy=false;if(!game||game.result||game.current===localSide)return;runAiTurn(game);render();if(game.result)finishMatch();else maybeAi();},500);
}
function startClock(){
 clearInterval(clock);
 clock=setInterval(()=>{
  if(!game||game.result||screen!=="match"||onlinePeerDisconnected)return;
  const activePhase=game.phase==="resource"||game.phase==="action";
  if(!activePhase)return;
  if(online){
   if(onlineRole==="host") {
    game.turnSeconds=Math.max(0,(game.turnSeconds??75)-1);
    if(game.turnSeconds===0) {
     if(game.phase==="resource")applyAction(game.current,{type:"resource",choice:"stable"});
     if(game.phase==="action")applyAction(game.current,{type:"end"});
     roomSocket?.send(JSON.stringify({type:"state",payload:game}));
     render();
     if(game.result)finishMatch();
     else toast("시간이 종료되어 턴이 자동으로 종료되었습니다.");
    } else if(game.turnSeconds%5===0)roomSocket?.send(JSON.stringify({type:"clock",payload:{turnSeconds:game.turnSeconds}}));
   }
   return;
  }
  if(game.current===localSide) {
   game.turnSeconds=Math.max(0,(game.turnSeconds??75)-1);
   if(game.turnSeconds===0) {
    if(game.phase==="resource")dispatch({type:"resource",choice:"stable"});
    if(game.phase==="action")dispatch({type:"end"});
    toast("시간이 종료되어 턴이 자동으로 종료되었습니다.");
   } else if(game.turnSeconds%5===0)render();
  }
 },1000);
}
function spellTargetNeeded(card){
 return ["shield","swap","damage2","damage3_restricted","spell_ember","heal3","weaken_front","damage2_freeze","heal2","buff2","call_front","damage3_rear4","move_draw","ally_fights"].includes(card.effect);
}
function buyCraft(id){
 const c=CARD_BY_ID[id],have=profile.collection[id]||0,limit=c.rarity==="전설"?1:2,cost=RARITY_COST[c.rarity];
 if(have>=limit){toast("이 카드는 이미 최대 수량입니다.");return;}
 if(profile.dust<cost){toast("제작 조각이 부족합니다.");return;}
 profile.dust-=cost;profile.collection[id]=have+1;save();toast(c.name+" 제작 완료");render();
}
function cardDetail(id){
 const c=CARD_BY_ID[id];if(!c)return;
 const have=profile.collection[id]||0,limit=c.rarity==="전설"?1:2;
 const actions=have<limit?'<button class="btn btn-primary" data-act="craft" data-id="'+id+'">'+RARITY_COST[c.rarity]+' 조각으로 제작</button>':'<button class="btn btn-quiet" disabled>보유 한도</button>';
 openModal(c.name,cardHTML(c,{owned:have})+'<p class="page-desc" style="margin-top:14px">'+esc(c.text)+'</p>'+(c.quote?'<div class="notice" style="margin-top:10px">“'+esc(c.quote)+'”</div>':'')+'<p class="subtle">희귀도 '+c.rarity+' · 비용 '+c.cost+' · 보유 '+have+'/'+limit+'</p>',actions);
}
function friendModal(){
 openModal("친선 대전",'<div class="friend-actions"><div class="friend-box"><h3>새 초대 방 만들기</h3><p>초대 코드를 생성하고 친구에게 공유합니다.</p><button class="btn btn-primary" data-act="create-room">방 생성</button></div><div class="friend-box"><h3>초대 코드 입력</h3><input class="field" maxlength="6" placeholder="6자리 코드" data-room-code style="width:100%;text-transform:uppercase"><button class="btn" data-act="join-room" style="margin-top:8px">방 참가</button></div></div><div class="notice" style="margin-top:14px">친선 대전은 Cloudflare Worker 배포 후 작동합니다. 서버가 배포되지 않았다면 연습 대전을 이용해 주세요.</div>');
}
function randCode(){return Math.random().toString(36).slice(2,8).toUpperCase().replace(/[01ILO]/g,"X");}
function validateFriendlyDeck(ids){
 if(!Array.isArray(ids)||ids.length!==30)return [...STARTER_DECK];
 const totals=counts(ids);let specialCount=0;
 for(const [id,n] of Object.entries(totals)){
  const card=CARD_BY_ID[id];if(!card)return [...STARTER_DECK];
  const limit=card.rarity==="전설"?1:2;
  if(n>limit)return [...STARTER_DECK];
  if(card.special)specialCount+=n;
 }
 if(specialCount>5)return [...STARTER_DECK];
 return [...ids];
}
function startFriendlyMatch(guestDeck,guestPlayerId){
 const hostDeck=[...(profile.decks[profile.activeDeck]?.cards||STARTER_DECK)];
 const secondDeck=validateFriendlyDeck(guestDeck);
 settled=false;gameMode="friendly";aiBusy=false;
 turnStats={summons:0,spells:0,uses:0};
 selectedCard=-1;selectedAttacker=null;selectedMover=null;selectedMulligan.clear();
 game=createMatch(hostDeck,"보통",secondDeck);
 game.playerIds=[profile.playerId,guestPlayerId||"guest"];
 prepareOpeningHands(game,null);
 screen="match";modal="";render();startClock();
 roomSocket?.send(JSON.stringify({type:"state",payload:game}));
}
function markPeerReconnected(){
 onlinePeerDisconnected=false;reconnectDeadline=0;
 if(reconnectTimeout){clearTimeout(reconnectTimeout);reconnectTimeout=null;}
 toast("친선 대전 연결이 복구되었습니다.");
}
function scheduleRoomReconnect(){
 if(!online||!roomCode||reconnectTimeout)return;
 if(!reconnectDeadline)reconnectDeadline=Date.now()+60000;
 if(Date.now()>=reconnectDeadline)return;
 reconnectTimeout=setTimeout(()=>{
  reconnectTimeout=null;
  if(!online||!roomCode||roomSocket?.readyState===WebSocket.OPEN)return;
  connectRoom(roomCode,true);
 },1800);
}
function connectRoom(code,retry=false){
 roomCode=code;online=true;onlinePeerDisconnected=retry||onlinePeerDisconnected;
 const proto=location.protocol==="https:"?"wss:":"ws:";
 const roleKey="project4.room.role."+code;
 const requestedRole=localStorage.getItem(roleKey)||"";
 const query=requestedRole?"?role="+encodeURIComponent(requestedRole):"";
 const socket=new WebSocket(proto+"//"+location.host+"/api/rooms/"+code+query);
 roomSocket=socket;
 socket.onmessage=e=>{
  let m;try{m=JSON.parse(e.data);}catch{return;}
  if(m.type==="connected"){
   onlineRole=m.role;localSide=m.role==="host"?0:1;
   localStorage.setItem(roleKey,m.role);
   if(m.role==="guest"&&!m.restored) {
    const guestDeck=validateFriendlyDeck(profile.decks[profile.activeDeck]?.cards||STARTER_DECK);
    socket.send(JSON.stringify({type:"deck",payload:{deckIds:guestDeck,playerId:profile.playerId}}));
   }
   toast(m.role==="host"?"친선 방에 연결되었습니다.":"친선 방에 참가했습니다.");
  }
  if(m.type==="peer-joined"&&onlineRole==="host")toast("상대 덱을 확인하고 있습니다.");
  if(m.type==="guest-deck"&&onlineRole==="host"&&!game) {
   const data=m.payload||{};
   startFriendlyMatch(data.deckIds,data.playerId);
  }
  if(m.type==="state") {
   game=m.payload;gameMode="friendly";localSide=onlineRole==="host"?0:1;
   screen="match";modal="";settled=false;render();startClock();
   if(game.result)finishMatch();
   else if(onlineRole==="host")socket.send(JSON.stringify({type:"state",payload:game}));
  }
  if(m.type==="action"&&onlineRole==="host"&&game&&!game.result) {
   if(applyAction(1,m.payload)) {
    socket.send(JSON.stringify({type:"state",payload:game}));
    render();
   }
  }
  if(m.type==="clock"&&onlineRole==="guest"&&game) {
   game.turnSeconds=m.payload?.turnSeconds??game.turnSeconds;render();
  }
  if(m.type==="peer-disconnected") {
   onlinePeerDisconnected=true;
   reconnectDeadline=m.deadline||Date.now()+60000;
   toast("상대 연결이 끊겼습니다. 60초 안에 재접속하지 않으면 대전이 종료됩니다.");
  }
  if(m.type==="peer-reconnected")markPeerReconnected();
  if(m.type==="reconnect-timeout"&&game&&!game.result) {
   onlinePeerDisconnected=false;
   game.result={winner:localSide,draw:false,reason:"상대가 60초 안에 재접속하지 않았습니다."};
   game.phase="result";finishMatch();
  }
 };
 socket.onerror=()=>toast("친선 대전 서버 연결을 확인하고 있습니다.");
 socket.onclose=()=>{
  if(!online||roomSocket!==socket)return;
  onlinePeerDisconnected=true;
  if(!reconnectDeadline)reconnectDeadline=Date.now()+60000;
  scheduleRoomReconnect();
 };
}

app.addEventListener("click",e=>{
 const nav=e.target.closest("[data-nav]");
 if(nav){screen=nav.dataset.nav;selectedCard=-1;selectedAttacker=null;selectedMover=null;deckDraft=null;render();return;}
 const button=e.target.closest("[data-act]");if(!button)return;
 const act=button.dataset.act;
 if(act==="backdrop"&&e.target===button){closeModal();return;}
 if(act==="close-modal"){closeModal();return;}
 if(act==="practice"){openModal("연습 대전 난이도",'<p class="page-desc">상대 AI의 카드 전개 난이도를 선택하세요.</p><div class="friend-actions" style="margin-top:14px"><div class="friend-box"><h3>쉬움</h3><p>AI가 한 턴에 사용하는 카드 수가 적습니다.</p><button class="btn" data-act="start-easy">쉬움으로 시작</button></div><div class="friend-box"><h3>보통</h3><p>AI가 카드와 공격 기회를 적극적으로 활용합니다.</p><button class="btn btn-primary" data-act="start-normal">보통으로 시작</button></div></div>');return;}
 if(act==="start-easy"){difficulty="쉬움";closeModal();startPractice();return;}
 if(act==="start-normal"){difficulty="보통";closeModal();startPractice();return;}
 if(act==="friend"){friendModal();return;}
 if(act==="create-room"){const code=randCode();closeModal();online=true;onlineRole="";onlinePeerDisconnected=false;reconnectDeadline=0;localSide=0;gameMode="friendly";settled=false;game=null;screen="home";connectRoom(code);openModal("초대 코드",'<div class="code-display">'+code+'</div><p class="subtle">친구에게 코드를 전달하세요. 친구가 참가하면 양쪽 덱으로 대전을 시작합니다.</p>','<button class="btn btn-primary" data-act="close-modal">확인</button>');return;}
 if(act==="join-room"){const code=$("[data-room-code]")?.value.trim().toUpperCase();if(!/^[A-Z0-9]{6}$/.test(code||"")){toast("6자리 코드를 입력하세요.");return;}closeModal();gameMode="friendly";online=true;onlinePeerDisconnected=false;reconnectDeadline=0;connectRoom(code);return;}
 if(act==="detail"){cardDetail(button.dataset.id);return;}
 if(act==="craft"){const id=button.dataset.id;closeModal();buyCraft(id);return;}
 if(act==="deck-add"){const id=button.dataset.id,c=CARD_BY_ID[id],n=deckDraft.filter(x=>x===id).length,limit=c.rarity==="전설"?1:2;if(deckDraft.length>=30||n>=limit||n>=(profile.collection[id]||0)){toast("카드 복사 제한 또는 보유 수량을 초과합니다.");return;}if(c.special&&deckDraft.filter(x=>CARD_BY_ID[x].special).length>=5){toast("친구 특수 전설은 전체 최대 5장입니다.");return;}deckDraft.push(id);render();return;}
 if(act==="deck-remove"){deckDraft.splice(Number(button.dataset.index),1);render();return;}
 if(act==="save-deck"){const errors=deckErrors(deckDraft);if(errors.length){toast(errors[0]);return;}profile.decks[profile.activeDeck].cards=[...deckDraft];profile.decks[profile.activeDeck].name=$("[data-deck-name]")?.value||"내 덱";save();deckDraft=null;toast("덱 저장 완료");render();return;}
 if(act==="buy-pack"){openPack(false);return;}if(act==="free-pack"){openPack(true);return;}
 if(act==="claim"){const list=button.dataset.week==="1"?profile.weeklyMissions:profile.dailyMissions,m=list.find(x=>x.id===button.dataset.id);if(m&&!m.claimed&&m.progress>=m.goal){m.claimed=true;profile.gold+=m.gold;profile.dust+=m.dust;save();toast("보상을 받았습니다.");render();}return;}
 if(act==="daily-bonus"){if(profile.dailyMissions.every(m=>m.claimed)&&!profile.dailyBonus){profile.gold+=20;profile.dailyBonus=true;save();toast("일일 임무 완수 보너스 20골드!");render();}return;}
 if(act==="tutorial-prev"){tutorialStep=Math.max(0,tutorialStep-1);render();return;}
 if(act==="tutorial-next"){if(tutorialStep<tutorial.length-1){tutorialStep++;render();}else{if(!profile.tutorialDone){profile.tutorialDone=true;profile.freePacks+=2;save();toast("튜토리얼 완료! 무료 카드팩 2개 획득");}screen="home";render();}return;}
 if(act==="toggle"){profile.settings[button.dataset.key]=!profile.settings[button.dataset.key];save();render();return;}
 if(act==="reset"){openModal("저장 데이터 초기화","모든 카드 수집, 덱, 골드, 임무 진행 상황을 삭제합니다.",'<button class="btn btn-danger" data-act="confirm-reset">초기화</button>');return;}
 if(act==="confirm-reset"){localStorage.removeItem(SAVE_KEY);profile=freshProfile();save();closeModal();screen="home";render();return;}
 if(act==="resource"){dispatch({type:"resource",choice:button.dataset.choice});return;}
 if(act==="mulligan-toggle"){const i=Number(button.dataset.index);selectedMulligan.has(i)?selectedMulligan.delete(i):selectedMulligan.add(i);render();return;}
 if(act==="mulligan-confirm"){dispatch({type:"mulligan",indexes:[...selectedMulligan]});selectedMulligan.clear();return;}
 if(act==="hand"){if(!game||game.current!==localSide||game.phase!=="action")return;const i=Number(button.dataset.index),c=game.players[localSide].hand[i];if(!c)return;selectedCard=selectedCard===i?-1:i;selectedAttacker=null;selectedMover=null;if(c.type==="주문"&&!spellTargetNeeded(c)){dispatch({type:"play",handIndex:i});selectedCard=-1;}else render();return;}
 if(act==="unit-attack"){selectedAttacker=button.dataset.iid;selectedCard=-1;selectedMover=null;render();return;}
 if(act==="unit-move"){selectedMover=button.dataset.iid;selectedCard=-1;selectedAttacker=null;render();return;}
 if(act==="target-unit"){const side=Number(button.dataset.side),iid=button.dataset.iid;if(selectedCard>=0){dispatch({type:"play",handIndex:selectedCard,target:{side,iid}});selectedCard=-1;return;}if(selectedAttacker){dispatch({type:"attack",attackerIid:selectedAttacker,target:{kind:"unit",iid}});selectedAttacker=null;return;}return;}
 if(act==="unit")return;
 if(act==="slot"){const side=Number(button.dataset.side),row=button.dataset.row,index=Number(button.dataset.index);if(side!==localSide||game.current!==localSide||game.phase!=="action")return;if(selectedCard>=0){const c=game.players[localSide].hand[selectedCard];if(c.type==="하수인"){dispatch({type:"play",handIndex:selectedCard,row,index});selectedCard=-1;}return;}if(selectedMover){dispatch({type:"move",iid:selectedMover,toRow:row,toIndex:index});selectedMover=null;}return;}
 if(act==="own-slot"||act==="enemy-slot")return;
 if(act==="hero"){
   if(Number(button.dataset.side)!==1-localSide)return;
   if(selectedCard>=0){
    const card=game.players[localSide].hand[selectedCard];
    if(["damage2","damage3_restricted","spell_ember","damage3_rear4"].includes(card?.effect)){
     if(card.effect==="damage3_restricted"&&!game.players[localSide].board.rear.some(Boolean)){toast("후열이 비어 있어 상대 하수인만 지정할 수 있습니다.");return;}
     dispatch({type:"play",handIndex:selectedCard,target:{kind:"hero",side:1-localSide}});selectedCard=-1;return;
    }
   }
   if(!selectedAttacker)return;
   dispatch({type:"attack",attackerIid:selectedAttacker,target:{kind:"hero"}});selectedAttacker=null;return;
  }
 if(act==="end"){dispatch({type:"end"});selectedCard=-1;selectedAttacker=null;selectedMover=null;return;}
 if(act==="surrender"){openModal("항복하시겠습니까?","현재 대전을 포기하면 패배 처리됩니다.",'<button class="btn btn-danger" data-act="confirm-surrender">항복</button>');return;}
 if(act==="confirm-surrender"){closeModal();dispatch({type:"surrender"});return;}
 if(act==="again"){startPractice();return;}
});
app.addEventListener("input",e=>{
 if(e.target.matches("[data-filter]")){filters[e.target.dataset.filter]=e.target.value;render();const n=$("[data-filter='"+e.target.dataset.filter+"']");if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length);}}
 if(e.target.matches("[data-deck-search]")){deckSearch=e.target.value;render();const n=$("[data-deck-search]");n?.focus();if(n)n.setSelectionRange(n.value.length,n.value.length);}
 if(e.target.matches("[data-deck-rarity]")){filters.rarity=e.target.value;render();}
 if(e.target.matches("[data-setting]")){profile.settings[e.target.dataset.setting]=Number(e.target.value);save();document.documentElement.style.fontSize=profile.settings.font+"%";}
});
render();
