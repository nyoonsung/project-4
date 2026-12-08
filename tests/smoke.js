import assert from "node:assert/strict";
import { CARDS, STARTER_DECK, PACK_CARDS, CARD_BY_ID } from "../src/cards.js";
import { createMatch, prepareOpeningHands, replaceCards, chooseResource, endTurn, playCard, legalTargets, attack } from "../src/engine.js";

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
  assert.equal(summoned.taunt, true, "전열 성벽 견습병은 도발을 얻어야 합니다.");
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
