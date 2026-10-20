/*
 * 三连 · 流转棋 — 规则引擎
 *
 * 玩法：
 * 1. 双方轮流在空格落子，各最多 3 枚。
 * 2. 三枚棋子连成横、竖、斜线即获胜。
 * 3. 双方各满 3 枚后进入移动阶段：每回合只能移动自己最早落下的那枚棋子，
 *    且必须移动到空格（不能停留在原位置）。
 * 4. 移动后的棋子成为己方最新的一枚，依此类推。
 * 5. 同一局面（含轮次、棋子位置与双方移动顺序）出现 3 次，判和；
 *    双方共走满 60 手仍无人三连，同样判和。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TicTacToeEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PLAYERS = Object.freeze(['X', 'O']);
  var MAX_MOVES = 60;
  var LINES = Object.freeze([
    Object.freeze([0, 1, 2]),
    Object.freeze([3, 4, 5]),
    Object.freeze([6, 7, 8]),
    Object.freeze([0, 3, 6]),
    Object.freeze([1, 4, 7]),
    Object.freeze([2, 5, 8]),
    Object.freeze([0, 4, 8]),
    Object.freeze([2, 4, 6])
  ]);

  function opponent(player) {
    return player === 'X' ? 'O' : 'X';
  }

  function isPlayer(player) {
    return player === 'X' || player === 'O';
  }

  function isBoardIndex(index) {
    return Number.isInteger(index) && index >= 0 && index < 9;
  }

  function createGame() {
    var state = {
      board: new Array(9).fill(null),
      turn: 'X',
      phase: 'placing', // placing | moving | over
      winner: null,
      winLine: null,
      reason: null, // line | repetition
      pieces: { X: [], O: [] }, // 棋子 id，最前为最早落下 / 下一枚待移动
      nextId: 1,
      moveCount: 0,
      log: [],
      lastMove: null,
      repetition: new Map()
    };
    registerPosition(state);
    return state;
  }

  function pieceAt(state, index) {
    if (!isBoardIndex(index)) return null;
    return state.board[index];
  }

  function getActivePiece(state, player) {
    var owner = player || state.turn;
    if (!isPlayer(owner) || state.phase === 'over') return null;
    var queue = state.pieces[owner];
    if (!queue.length) return null;
    var id = queue[0];
    var index = state.board.findIndex(function (piece) {
      return piece && piece.owner === owner && piece.id === id;
    });
    if (index === -1) return null;
    return { id: id, owner: owner, index: index, order: 1 };
  }

  function getQueue(state, player) {
    if (!isPlayer(player)) return [];
    return state.pieces[player].map(function (id, queueIndex) {
      var index = state.board.findIndex(function (piece) {
        return piece && piece.owner === player && piece.id === id;
      });
      return { id: id, owner: player, index: index, order: queueIndex + 1 };
    });
  }

  function legalTargets(state) {
    if (state.phase === 'over') return [];
    var targets = [];
    for (var i = 0; i < 9; i += 1) {
      if (!state.board[i]) targets.push(i);
    }
    return targets;
  }

  function findWinLine(board, player) {
    for (var i = 0; i < LINES.length; i += 1) {
      var line = LINES[i];
      if (
        board[line[0]] && board[line[0]].owner === player &&
        board[line[1]] && board[line[1]].owner === player &&
        board[line[2]] && board[line[2]].owner === player
      ) {
        return line.slice();
      }
    }
    return null;
  }

  function positionKey(state) {
    return [
      state.turn,
      state.board.map(function (piece) {
        return piece ? piece.owner + piece.id : '.';
      }).join(''),
      'X:' + state.pieces.X.join('.'),
      'O:' + state.pieces.O.join('.')
    ].join('|');
  }

  function registerPosition(state) {
    var key = positionKey(state);
    var count = (state.repetition.get(key) || 0) + 1;
    state.repetition.set(key, count);
    return count;
  }

  function fail(code, message) {
    return { ok: false, error: { code: code, message: message } };
  }

  function finishWithWin(state, player, line) {
    state.phase = 'over';
    state.winner = player;
    state.winLine = line;
    state.reason = 'line';
  }

  function play(state, index) {
    if (!state || typeof state !== 'object') {
      return fail('invalid_state', '棋局状态不存在');
    }
    if (state.phase === 'over') {
      return fail('game_over', '本局已经结束');
    }
    if (!isBoardIndex(index)) {
      return fail('invalid_index', '请选择棋盘内的格子');
    }
    if (state.board[index]) {
      return fail('occupied', '这个格子已经有棋子了');
    }

    var actor = state.turn;
    var action;

    if (state.phase === 'placing') {
      var pieceId = state.nextId;
      state.nextId += 1;
      state.board[index] = { owner: actor, id: pieceId };
      state.pieces[actor].push(pieceId);
      action = {
        type: 'place',
        player: actor,
        pieceId: pieceId,
        from: null,
        to: index,
        order: state.pieces[actor].length,
        moveNumber: state.moveCount + 1
      };
    } else if (state.phase === 'moving') {
      var active = getActivePiece(state, actor);
      if (!active) {
        return fail('no_active_piece', '没有可以移动的棋子');
      }
      var piece = state.board[active.index];
      state.board[active.index] = null;
      state.board[index] = piece;
      state.pieces[actor].shift();
      state.pieces[actor].push(piece.id);
      action = {
        type: 'move',
        player: actor,
        pieceId: piece.id,
        from: active.index,
        to: index,
        order: 1,
        moveNumber: state.moveCount + 1
      };
    } else {
      return fail('invalid_phase', '当前阶段无法行动');
    }

    state.moveCount += 1;
    state.lastMove = action;
    state.log.push(action);

    var line = findWinLine(state.board, actor);
    if (line) {
      finishWithWin(state, actor, line);
      return { ok: true, action: action };
    }

    state.turn = opponent(actor);
    state.phase = state.pieces.X.length === 3 && state.pieces.O.length === 3
      ? 'moving'
      : 'placing';

    var repeats = registerPosition(state);
    if (repeats >= 3) {
      state.phase = 'over';
      state.winner = null;
      state.winLine = null;
      state.reason = 'repetition';
    } else if (state.moveCount >= MAX_MOVES) {
      state.phase = 'over';
      state.winner = null;
      state.winLine = null;
      state.reason = 'move_limit';
    }

    return { ok: true, action: action };
  }

  function getOutcome(state) {
    if (state.phase !== 'over') return null;
    if (state.winner) {
      return { type: 'win', player: state.winner, line: state.winLine.slice() };
    }
    return { type: 'draw', reason: state.reason || 'repetition' };
  }

  function cloneState(state) {
    return {
      board: state.board.map(function (piece) {
        return piece ? { owner: piece.owner, id: piece.id } : null;
      }),
      turn: state.turn,
      phase: state.phase,
      winner: state.winner,
      winLine: state.winLine ? state.winLine.slice() : null,
      reason: state.reason,
      pieces: { X: state.pieces.X.slice(), O: state.pieces.O.slice() },
      nextId: state.nextId,
      moveCount: state.moveCount,
      log: state.log.map(function (entry) { return Object.assign({}, entry); }),
      lastMove: state.lastMove ? Object.assign({}, state.lastMove) : null,
      repetition: new Map(state.repetition)
    };
  }

  return Object.freeze({
    PLAYERS: PLAYERS,
    MAX_MOVES: MAX_MOVES,
    LINES: LINES,
    opponent: opponent,
    isPlayer: isPlayer,
    isBoardIndex: isBoardIndex,
    createGame: createGame,
    pieceAt: pieceAt,
    getActivePiece: getActivePiece,
    getQueue: getQueue,
    legalTargets: legalTargets,
    findWinLine: findWinLine,
    positionKey: positionKey,
    play: play,
    getOutcome: getOutcome,
    cloneState: cloneState
  });
});
