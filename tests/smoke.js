import assert from "node:assert/strict";
import { CARDS, STARTER_DECK, PACK_CARDS, CARD_BY_ID } from "../src/cards.js";
import { createMatch, prepareOpeningHands, replaceCards, chooseResource, endTurn, playCard, legalTargets, attack, moveMinion, effectiveTaunt, runAiTurn } from "../src/engine.js";

assert.equal(CARDS.length, 122, "전체 카드는 122종이어야 합니다.");
assert.equal(PACK_CARDS.length, 101, "팩 카드는 101종이어야 합니다.");
assert.equal(STARTER_DECK.length, 30, "스타터 덱은 30장이어야 합니다.");
assert.equal(new Set(CARDS.map(card => card.id)).size, 122, "카드 ID가 중복되면 안 됩니다.");
assert.equal(STARTER_DECK.every(id => Boolean(CARD_BY_ID[id])), true, "스타터 덱에 정의되지 않은 카드가 있습니다.");

for (let n = 0; n < 20; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  assert.equal(state.phase, "mulligan");
  assert.equal(state.players[0].hand.length, state.first === 0 ? 3 : 4);
  assert.equal(state.players[1].hand.length, state.first === 1 ? 3 : 4);
  assert.equal(state.mulliganDone[1], true, "AI 멀리건이 끝나 있어야 합니다.");

  replaceCards(state, 0, []);
  assert.equal(state.phase, "resource", "멀리건 종료 후 자원 선택 단계로 진입해야 합니다.");
  assert.equal(state.current, state.first, "선공자가 첫 턴을 시작해야 합니다.");
  assert.equal(state.players[state.current].maxMana, 1);
  assert.equal(chooseResource(state, "stable"), true);
  assert.equal(state.phase, "action", "자원 선택 후 행동 단계로 진입해야 합니다.");
}

console.log("Project 4 smoke tests passed: 122 cards, 30-card starter deck, mulligan, turn start, resource phase.");

for (let n = 0; n < 10; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state, null);
  assert.deepEqual(state.mulliganDone, [false, false], "친선 대전은 양쪽 모두 멀리건을 직접 진행해야 합니다.");
  replaceCards(state, 0, []);
  assert.equal(state.phase, "mulligan", "한 명만 멀리건을 끝냈을 때는 대전을 시작하면 안 됩니다.");
  replaceCards(state, 1, []);
  assert.equal(state.phase, "resource", "두 명 모두 멀리건을 끝내면 대전이 시작되어야 합니다.");

  const first = state.current;
  chooseResource(state, "stable");
  endTurn(state, first);
  const second = 1 - first;
  assert.equal(state.players[second].hand.some(card => card.id === "T08"), true, "후공 첫 턴 보너스 파편이 있어야 합니다.");
  chooseResource(state, "stable");
  endTurn(state, second);
  assert.equal(state.players[second].hand.some(card => card.id === "T08"), false, "사용하지 않은 파편은 첫 턴 종료 시 만료되어야 합니다.");
}

console.log("Friendly mulligan and second-player shard checks passed.");

for (let n = 0; n < 12; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const firstSide = state.current;
  chooseResource(state, "stable");
  state.players[firstSide].hand = [{ ...CARD_BY_ID.S01, iid: "smoke-test-card" }];
  assert.equal(playCard(state, firstSide, 0, "front", 0), true, "하수인을 유효한 전열 슬롯에 소환할 수 있어야 합니다.");
  const summoned = state.players[firstSide].board.front[0];
  assert.equal(effectiveTaunt(state, firstSide, summoned), true, "전열 성벽 견습병은 도발 판정을 받아야 합니다.");
  assert.equal(legalTargets(state, firstSide, summoned.iid).length, 0, "돌진이 없는 하수인은 소환된 턴에 공격할 수 없어야 합니다.");

  endTurn(state, firstSide);
  chooseResource(state, "stable");
  endTurn(state, 1 - firstSide);
  chooseResource(state, "stable");
  const targets = legalTargets(state, firstSide, summoned.iid);
  assert.equal(targets.some(target => target.kind === "hero"), true, "적 전장에 하수인이 없으면 영웅을 공격할 수 있어야 합니다.");
  assert.equal(attack(state, firstSide, summoned.iid, {kind:"hero"}), true);
  assert.equal(state.players[1 - firstSide].heroHp, 29, "공격력 1만큼 상대 영웅의 체력이 줄어야 합니다.");
}

console.log("Summoning, taunt, attack timing, and hero damage checks passed.");

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current;
  chooseResource(state, "stable");
  const p = state.players[side];
  p.hand = [{ ...CARD_BY_ID.C01, iid: "front-hp-test" }];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "front", 0), true);
  const frontBuff = p.board.front[0];
  assert.equal(frontBuff.maxHp, CARD_BY_ID.C01.hp + 1, "전열 체력 보정이 적용되어야 합니다.");
  frontBuff.hp -= 1; // Damage already taken must remain damage after the row bonus is removed.
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, 1-side);
  chooseResource(state, "stable");
  assert.equal(moveMinion(state, side, frontBuff.iid, "rear", 0), true);
  assert.equal(frontBuff.maxHp, CARD_BY_ID.C01.hp, "후열로 이동하면 전열 체력 보정이 해제되어야 합니다.");
  assert.equal(frontBuff.hp, CARD_BY_ID.C01.hp - 1, "전열 보너스 해제 시 이미 받은 피해량이 보존되어야 합니다.");
}

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side;
  chooseResource(state, "stable");
  const p = state.players[side];
  p.hand = [{ ...CARD_BY_ID.R06, iid: "ranged-test" }];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "rear", 0), true);
  const ranged = p.board.rear[0];
  assert.equal(ranged.ranged, true, "원거리 빙결 카드가 원거리 키워드를 가져야 합니다.");
  state.players[enemy].board.front[0] = {iid:"front-target",name:"전열 표적",atk:0,hp:5,maxHp:5,taunt:false,stealth:false,turnFlags:{}};
  state.players[enemy].board.rear[0] = {iid:"rear-target",name:"후열 표적",atk:0,hp:5,maxHp:5,taunt:false,stealth:false,turnFlags:{}};
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, enemy);
  chooseResource(state, "stable");
  const legal = legalTargets(state, side, ranged.iid);
  assert.equal(legal.some(target => target.iid === "rear-target"), true, "원거리 유닛은 적 후열을 공격할 수 있어야 합니다.");
  assert.equal(attack(state, side, ranged.iid, {kind:"unit",iid:"rear-target"}), true);
  assert.equal(state.players[enemy].board.rear[0].cannotAttackTurn, state.turn+1, "원거리 빙결 효과는 대상의 다음 턴 공격을 막아야 합니다.");
}

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side;
  chooseResource(state, "stable");
  const p = state.players[side];
  p.hand = [{ ...CARD_BY_ID.C14, iid: "full-health-attacker" }];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "front", 0), true);
  const attacker = p.board.front[0];
  state.players[enemy].board.front[0] = {iid:"hp-target",name:"체력 표적",atk:0,hp:6,maxHp:6,taunt:false,stealth:false,turnFlags:{}};
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, enemy);
  chooseResource(state, "stable");
  assert.equal(attack(state, side, attacker.iid, {kind:"unit",iid:"hp-target"}), true);
  assert.equal(state.players[enemy].board.front[0].hp, 3, "체력이 가득 찬 돌틈 도마뱀은 공격력이 1 증가해야 합니다.");
}

console.log("Formation health, ranged targeting, freeze, and full-health attack checks passed.");

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side, p = state.players[side];
  chooseResource(state, "stable");
  p.hand = [{...CARD_BY_ID.C11,iid:"rear-aura"}];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "rear", 1), true);
  p.board.front[1] = {iid:"aura-beneficiary",name:"오라 대상",atk:1,hp:5,maxHp:5,effect:"boar",turnFlags:{},summonedTurn:0,attackedTurn:0,movedTurn:0};
  state.players[enemy].board.front[0] = {iid:"aura-enemy",name:"피해 대상",atk:0,hp:6,maxHp:6,effect:"boar",turnFlags:{}};
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, enemy);
  chooseResource(state, "stable");
  assert.equal(attack(state, side, "aura-beneficiary", {kind:"unit",iid:"aura-enemy"}), true);
  assert.equal(state.players[enemy].board.front[0].hp, 4, "후열 깃털방패 무희는 바로 앞 아군 공격력을 1 올려야 합니다.");
}

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const spender = state.current, taxSide = 1-spender;
  const taxMonk = {iid:"tax-monk",name:"세금 걷는 달마도사",atk:3,hp:6,maxHp:6,effect:"tax_monk",turnFlags:{}};
  state.players[taxSide].board.front[0] = taxMonk;
  assert.equal(chooseResource(state, "burst"), true);
  assert.equal(taxMonk.hp, 7, "상대가 몰아쓰기로 추가 자원을 얻으면 세금 걷는 달마도사의 체력이 1 증가해야 합니다.");
  assert.equal(taxMonk.maxHp, 7);
}

for (let n = 0; n < 8; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side, p = state.players[side];
  chooseResource(state, "stable");
  p.hand = [{...CARD_BY_ID.R16,iid:"rear-striker"}];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "front", 0), true);
  const striker = p.board.front[0];
  state.players[enemy].board.front[0] = {iid:"front-blocker",name:"전열 방어자",atk:0,hp:4,maxHp:4,effect:"boar",turnFlags:{}};
  state.players[enemy].board.rear[0] = {iid:"rear-target-r16",name:"후열 표적",atk:0,hp:4,maxHp:4,effect:"boar",turnFlags:{}};
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, enemy);
  chooseResource(state, "stable");
  assert.equal(legalTargets(state, side, striker.iid).some(target => target.iid === "rear-target-r16"), true,
    "전열 파도칼 검객은 적 전열이 남아 있어도 후열을 공격할 수 있어야 합니다.");
}

console.log("Aura, opponent resource trigger, and rear-strike checks passed.");

for (let n = 0; n < 20; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  assert.equal(chooseResource(state, "unknown"), false, "정의되지 않은 자원 선택지는 거부해야 합니다.");
  assert.equal(state.phase, "resource", "잘못된 선택으로 턴 단계가 바뀌면 안 됩니다.");
}

for (let n = 0; n < 12; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, p = state.players[side];
  assert.equal(chooseResource(state, "reserve"), true);
  p.hand = [{...CARD_BY_ID.R13,iid:"reserve-moth"}];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "front", 0), true);
  assert.equal(p.board.front[0].shield, true, "비축을 선택한 턴에 소환한 시간나방은 보호막을 얻어야 합니다.");
  assert.equal(p.hand.length, 1, "시간나방은 카드 한 장을 뽑아야 합니다.");
}

for (let n = 0; n < 12; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side, p = state.players[side];
  chooseResource(state, "stable");
  const friendly = {iid:"spell-front-ally",name:"아군 전열",atk:2,hp:5,maxHp:5,effect:"boar",turnFlags:{},summonedTurn:0};
  p.board.front[0] = friendly;
  state.players[enemy].board.front[0] = {iid:"mirror-armor",name:"거울갑옷 기사",atk:0,hp:8,maxHp:8,effect:"reflect1",turnFlags:{}};
  p.hand = [{...CARD_BY_ID.C46,iid:"forest-counter"}];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, null, null, {side:enemy,iid:"mirror-armor"}), true);
  assert.equal(friendly.hp, 5, "주문 피해는 거울갑옷의 전투 반사를 발동시키면 안 됩니다.");
}

for (let n = 0; n < 12; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side;
  chooseResource(state, "stable");
  const attacker = {iid:"combat-source",name:"공격 하수인",atk:2,hp:5,maxHp:5,effect:"boar",turnFlags:{},summonedTurn:state.turn-1,attackedTurn:0,movedTurn:0,tempAtk:0};
  state.players[side].board.front[0] = attacker;
  const mirror = {iid:"combat-mirror",name:"거울갑옷 기사",atk:0,hp:8,maxHp:8,effect:"reflect1",turnFlags:{},summonedTurn:0,attackedTurn:0,movedTurn:0,tempAtk:0};
  state.players[enemy].board.front[0] = mirror;
  assert.equal(attack(state, side, attacker.iid, {kind:"unit",iid:mirror.iid}), true);
  assert.equal(attacker.hp, 4, "적 하수인과의 전투에서는 거울갑옷 반사 피해가 발동해야 합니다.");
}

for (let n = 0; n < 12; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state);
  replaceCards(state, 0, []);
  const side = state.current, enemy = 1-side, p = state.players[side];
  chooseResource(state, "stable");
  p.hand = [{...CARD_BY_ID.L15,iid:"shadow-boxer"}];
  p.mana = 10;
  assert.equal(playCard(state, side, 0, "front", 0), true);
  const boxer = p.board.front[0];
  state.players[enemy].board.front[0] = {iid:"high-counter",name:"강한 반격자",atk:3,hp:12,maxHp:12,effect:"boar",turnFlags:{},summonedTurn:0};
  endTurn(state, side);
  chooseResource(state, "stable");
  endTurn(state, enemy);
  chooseResource(state, "stable");
  assert.equal(attack(state, side, boxer.iid, {kind:"unit",iid:"high-counter"}), true);
  assert.equal(boxer.hp, boxer.maxHp, "섀도우복싱은 공격할 때 보호막으로 반격 피해를 막아야 합니다.");
  assert.equal(boxer.shield, false, "전투 반격을 막은 보호막은 소모되어야 합니다.");
}

for (let n = 0; n < 40; n++) {
  const state = createMatch(STARTER_DECK);
  prepareOpeningHands(state, null);
  replaceCards(state, 0, []);
  replaceCards(state, 1, []);
  state.human = 2; // Run the legal-action AI for both seats to stress the rules engine.
  let turns = 0;
  while (!state.result && turns < 40) {
    runAiTurn(state);
    turns++;
    for (const player of state.players) {
      assert.ok(Number.isFinite(player.heroHp), "영웅 체력은 유효한 숫자여야 합니다.");
      assert.ok(Number.isFinite(player.mana) && player.mana >= 0, "자원은 음수나 NaN이 되면 안 됩니다.");
      assert.ok(player.hand.length <= 10, "손패는 10장을 넘을 수 없습니다.");
      for (const unit of [...player.board.front,...player.board.rear].filter(Boolean)) {
        assert.ok(Number.isFinite(unit.atk) && Number.isFinite(unit.hp) && Number.isFinite(unit.maxHp), "전장 하수인의 수치는 유효해야 합니다.");
        assert.ok(unit.maxHp > 0, "전장 하수인의 최대 체력은 양수여야 합니다.");
      }
    }
  }
  assert.ok(turns <= 40, "AI 스모크 시뮬레이션은 턴 상한 안에서 끝나야 합니다.");
}

console.log("Regression checks passed: row health, reserve bonus, combat-only reflection, shadow boxer shield, and 40 AI simulations.");
