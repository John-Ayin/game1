'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');

function playMany(state, indexes) {
  indexes.forEach((index, i) => {
    const result = Engine.play(state, index);
    assert.equal(result.ok, true, `第 ${i + 1} 手应合法：${JSON.stringify(result.error)}`);
  });
}

function placementSequence() {
  const state = Engine.createGame();
  playMany(state, [0, 4, 2, 6, 8, 7]);
  return state;
}

function random(seed) {
  let value = seed >>> 0;
  return function () {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function winningTargets(state) {
  const actor = state.turn;
  return Engine.legalTargets(state).filter((index) => {
    const board = state.board.slice();
    if (state.phase === 'placing') {
      board[index] = { owner: actor, id: 999 };
    } else {
      const active = Engine.getActivePiece(state);
      board[active.index] = null;
      board[index] = { owner: actor, id: active.id };
    }
    return !!Engine.findWinLine(board, actor);
  });
}

test('初始局面为赤方 X 先行、布局阶段、九格全空', () => {
  const state = Engine.createGame();
  assert.equal(state.turn, 'X');
  assert.equal(state.phase, 'placing');
  assert.equal(state.moveCount, 0);
  assert.equal(state.winner, null);
  assert.deepEqual(Engine.legalTargets(state), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(state.pieces.X, []);
  assert.deepEqual(state.pieces.O, []);
  assert.equal(Engine.getActivePiece(state), null);
});

test('落子交替进行，且不能落在已占用格或棋盘外', () => {
  const state = Engine.createGame();
  assert.equal(Engine.play(state, 0).ok, true);
  assert.equal(state.turn, 'O');
  assert.equal(Engine.play(state, 0).ok, false);
  assert.equal(Engine.play(state, 0).error.code, 'occupied');
  assert.equal(Engine.play(state, 9).ok, false);
  assert.equal(Engine.play(state, -1).ok, false);
  assert.equal(Engine.play(state, 4).ok, true);
  assert.equal(state.moveCount, 2);
  assert.deepEqual(state.log.map((entry) => entry.type), ['place', 'place']);
});

test('各落三子后自动进入移动阶段，最先是待移动棋子', () => {
  const state = placementSequence();
  assert.equal(state.phase, 'moving');
  assert.equal(state.moveCount, 6);
  assert.equal(state.turn, 'X');
  assert.deepEqual(state.pieces.X.map((id) => state.board.findIndex((piece) => piece && piece.id === id)), [0, 2, 8]);
  const active = Engine.getActivePiece(state);
  assert.equal(active.index, 0);
  assert.equal(active.order, 1);
  assert.equal(Engine.getQueue(state, 'X')[0].index, 0);
});

test('移动只能移动最旧棋子，且必须落在空格、不能原地停留', () => {
  const state = placementSequence();
  assert.equal(Engine.play(state, 0).ok, false, '不能原地停留');
  assert.equal(Engine.play(state, 0).error.code, 'occupied');

  const result = Engine.play(state, 1);
  assert.equal(result.ok, true);
  assert.equal(result.action.type, 'move');
  assert.equal(result.action.from, 0);
  assert.equal(result.action.to, 1);
  assert.equal(state.board[0], null);
  assert.equal(state.board[1].owner, 'X');
  assert.equal(state.turn, 'O');
  assert.deepEqual(
    state.pieces.X.map((id) => state.board.findIndex((piece) => piece && piece.id === id)),
    [2, 8, 1]
  );
  assert.equal(Engine.getActivePiece(state, 'X').index, 2, '下一步应轮到第二枚旧子');
  assert.equal(Engine.play(state, 4).ok, false, '不能落在已有棋子处');
});

test('第三枚落子即形成三连时获胜，且不再继续布局', () => {
  const state = Engine.createGame();
  playMany(state, [0, 3, 1, 4, 2]);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, 'X');
  assert.deepEqual(state.winLine, [0, 1, 2]);
  assert.equal(state.reason, 'line');
  assert.equal(state.turn, 'X');
  assert.deepEqual(Engine.legalTargets(state), []);
  assert.equal(Engine.play(state, 8).ok, false);
  assert.equal(Engine.play(state, 8).error.code, 'game_over');
});

test('移动阶段同样可以三连获胜', () => {
  const state = Engine.createGame();
  const sequence = [
    2, 3, 5, 7, 0, 4,
    8, 2, 1, 5, 3, 6,
    4, 8, 0, 7
  ];
  playMany(state, sequence);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, 'O');
  assert.deepEqual(state.winLine, [6, 7, 8]);
  assert.equal(state.lastMove.type, 'move');
  assert.equal(state.lastMove.from, 5);
  assert.equal(state.lastMove.to, 7);
});

test('同一局面出现三次时判和', () => {
  const state = placementSequence();
  const actionIndex = 1;
  const probe = Engine.cloneState(state);
  const probeResult = Engine.play(probe, actionIndex);
  assert.equal(probeResult.ok, true);
  const repeatedKey = Engine.positionKey(probe);

  // 人为构造“该局面已出现过两次”的历史，验证第三次出现时触发和棋。
  state.repetition.set(repeatedKey, 2);
  assert.equal(Engine.play(state, actionIndex).ok, true);
  assert.equal(state.phase, 'over');
  assert.equal(state.winner, null);
  assert.equal(state.reason, 'repetition');
  assert.equal(state.repetition.get(repeatedKey), 3);
});

test('走满 60 手仍无三连时判和', () => {
  const state = placementSequence();
  const rand = random(1);
  let guard = 0;

  while (state.phase !== 'over' && guard < 100) {
    const winners = new Set(winningTargets(state));
    const safe = Engine.legalTargets(state).filter((index) => !winners.has(index));
    assert.ok(safe.length > 0, '应始终存在不直接获胜的安全走法');
    const index = safe[Math.floor(rand() * safe.length)];
    assert.equal(Engine.play(state, index).ok, true);
    guard += 1;
  }

  assert.equal(state.phase, 'over');
  assert.equal(state.moveCount, 60);
  assert.equal(state.winner, null);
  assert.equal(state.reason, 'move_limit');
});

test('重新生成棋局会清空状态', () => {
  const oldState = placementSequence();
  oldState.repetition.set('anything', 3);
  const fresh = Engine.createGame();
  assert.equal(fresh.moveCount, 0);
  assert.equal(fresh.phase, 'placing');
  assert.equal(fresh.winner, null);
  assert.equal(fresh.log.length, 0);
  assert.equal(fresh.repetition.size, 1);
});
