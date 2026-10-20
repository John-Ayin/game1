/* global TicTacToeEngine */
(function () {
  'use strict';

  var Engine = window.TicTacToeEngine;
  if (!Engine) {
    throw new Error('规则引擎加载失败：engine.js 未找到。');
  }

  var SVG_MARK = {
    X: '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M29 29 71 71M71 29 29 71"/></svg>',
    O: '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="22"/></svg>'
  };

  var PLAYER = {
    X: { name: '赤方', mark: 'X', color: 'var(--x)' },
    O: { name: '青方', mark: 'O', color: 'var(--o)' }
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  var dom = {
    board: $('board'),
    aimOverlay: $('aimOverlay'),
    winOverlay: $('winOverlay'),
    playerCardX: $('playerCardX'),
    playerCardO: $('playerCardO'),
    playerSubX: $('playerSubX'),
    playerSubO: $('playerSubO'),
    queueX: $('queueX'),
    queueO: $('queueO'),
    turnMedallion: $('turnMedallion'),
    statusPanel: $('statusPanel'),
    statusEmblem: $('statusEmblem'),
    statusKicker: $('statusKicker'),
    statusTitle: $('statusTitle'),
    statusHint: $('statusHint'),
    statusSide: $('statusSide'),
    phasePill: $('phasePill'),
    phaseSteps: $('phaseSteps'),
    guideTitle: $('guideTitle'),
    guideText: $('guideText'),
    activePiece: $('activePiece'),
    activePieceMark: $('activePieceMark'),
    activePiecePos: $('activePiecePos'),
    moveLog: $('moveLog'),
    logCount: $('logCount'),
    moveNumber: $('moveNumber'),
    restartTop: $('restartTop'),
    soundToggle: $('soundToggle'),
    toast: $('toast'),
    confettiLayer: $('confettiLayer')
  };

  var state = Engine.createGame();
  var actionLocked = false;
  var lockTimer = null;
  var toastTimer = null;
  var aimIndex = null;
  var lastLogCount = -1;
  var reducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  /* ---------------------------------------------------------
     Sound
     --------------------------------------------------------- */

  var Sound = (function () {
    var ctx = null;
    var enabled = true;

    try {
      enabled = window.localStorage.getItem('liuzhuan-sound') !== 'off';
    } catch (error) {
      enabled = true;
    }

    function getContext() {
      if (!enabled) return null;
      var AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      if (!ctx) ctx = new AudioContext();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function tone(freq, start, duration, type, volume) {
      var audio = getContext();
      if (!audio) return;
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      var now = audio.currentTime + start;
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume || 0.03, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    function sweep(from, to, duration, volume) {
      var audio = getContext();
      if (!audio) return;
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      var now = audio.currentTime;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.exponentialRampToValueAtTime(to, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume || 0.025, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    return {
      isEnabled: function () {
        return enabled;
      },
      setEnabled: function (value) {
        enabled = !!value;
        try {
          window.localStorage.setItem('liuzhuan-sound', enabled ? 'on' : 'off');
        } catch (error) {
          /* ignore private-mode storage errors */
        }
        if (enabled) {
          getContext();
          tone(620, 0, 0.09, 'sine', 0.025);
        }
      },
      place: function () {
        tone(392, 0, 0.08, 'sine', 0.025);
        tone(587.33, 0.045, 0.12, 'sine', 0.02);
      },
      move: function () {
        sweep(330, 460, 0.14, 0.025);
        tone(660, 0.09, 0.1, 'sine', 0.017);
      },
      invalid: function () {
        tone(155, 0, 0.1, 'triangle', 0.03);
      },
      win: function () {
        [523.25, 659.25, 783.99, 1046.5].forEach(function (note, index) {
          tone(note, index * 0.075, 0.32, 'triangle', 0.032);
        });
      },
      draw: function () {
        tone(392, 0, 0.24, 'sine', 0.024);
        tone(329.63, 0.14, 0.32, 'sine', 0.021);
      },
      restart: function () {
        tone(440, 0, 0.08, 'sine', 0.018);
        tone(554.37, 0.06, 0.12, 'sine', 0.018);
      }
    };
  })();

  /* ---------------------------------------------------------
     Helpers
     --------------------------------------------------------- */

  function playerName(player) {
    return PLAYER[player] ? PLAYER[player].name : player;
  }

  function coordinate(index) {
    var row = Math.floor(index / 3) + 1;
    var col = (index % 3) + 1;
    return { row: row, col: col, full: '第 ' + row + ' 行第 ' + col + ' 列', short: '(' + row + ',' + col + ')' };
  }

  function lineOrientation(line) {
    if (line[0] === 0 && line[2] === 8) return '主对角线';
    if (line[0] === 2 && line[2] === 6) return '副对角线';
    if (line[0] === line[1] - 1) return '第 ' + (Math.floor(line[0] / 3) + 1) + ' 行';
    return '第 ' + (line[0] % 3 + 1) + ' 列';
  }

  function showToast(message, duration) {
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      dom.toast.classList.remove('is-visible');
    }, duration || 1900);
  }

  function cellCenter(index) {
    var cell = dom.board.querySelector('.cell[data-index="' + index + '"]');
    if (!cell) return null;
    var rect = cell.getBoundingClientRect();
    var boardRect = dom.board.getBoundingClientRect();
    return {
      x: rect.left - boardRect.left + rect.width / 2,
      y: rect.top - boardRect.top + rect.height / 2,
      width: rect.width,
      height: rect.height
    };
  }

  function resetLock() {
    actionLocked = false;
    window.clearTimeout(lockTimer);
    dom.board.classList.remove('is-busy');
  }

  function lockBoard(duration) {
    actionLocked = true;
    dom.board.classList.add('is-busy');
    window.clearTimeout(lockTimer);
    lockTimer = window.setTimeout(function () {
      actionLocked = false;
      dom.board.classList.remove('is-busy');
    }, duration || 320);
  }

  /* ---------------------------------------------------------
     Rendering
     --------------------------------------------------------- */

  function render() {
    clearAim();
    renderBoard();
    renderDuel();
    renderStatus();
    renderGuide();
    renderLog();
    renderFooter();
    updateSoundButton();
    drawWinLine(true);
    if (state.phase === 'over') {
      dom.aimOverlay.innerHTML = '';
    }
  }

  function renderBoard() {
    var moving = state.phase === 'moving';
    var over = state.phase === 'over';
    var active = moving ? Engine.getActivePiece(state, state.turn) : null;
    var targets = new Set(Engine.legalTargets(state));
    var queues = {
      X: Engine.getQueue(state, 'X'),
      O: Engine.getQueue(state, 'O')
    };
    var orderByKey = {};
    Engine.PLAYERS.forEach(function (player) {
      queues[player].forEach(function (item) {
        orderByKey[player + ':' + item.id] = item.order;
      });
    });

    dom.board.dataset.phase = state.phase;
    dom.board.dataset.winner = state.winner || '';
    dom.board.style.setProperty('--turn-color', state.turn === 'X' ? 'var(--x)' : 'var(--o)');
    if (state.winner) {
      dom.board.style.setProperty('--win-color', state.winner === 'X' ? 'var(--x)' : 'var(--o)');
    } else {
      dom.board.style.removeProperty('--win-color');
    }

    var html = '';
    for (var index = 0; index < 9; index += 1) {
      var piece = state.board[index];
      var open = targets.has(index);
      var isSource = !!(active && active.index === index);
      var isWinCell = !!(state.winLine && state.winLine.indexOf(index) !== -1);
      var classes = ['cell'];
      if (open) classes.push('is-open');
      if (isSource) classes.push('is-source');
      if (isWinCell) classes.push('is-win');

      var owner = piece ? piece.owner : null;
      var label;
      if (piece) {
        var order = orderByKey[owner + ':' + piece.id];
        label = coordinate(index).full + '，' + playerName(owner) + '的第 ' + order + ' 枚棋子';
        if (isSource) label += '，本回合待移动，请选择空格作为落点';
        else label += '，不可落子';
      } else if (over) {
        label = coordinate(index).full + '，空格';
      } else if (moving) {
        label = coordinate(index).full + '，空格，点击将高亮棋子移动至此';
      } else {
        label = coordinate(index).full + '，空格，点击落下' + playerName(state.turn) + '的棋子';
      }

      var ghost = '';
      if (open && !over) {
        ghost = '<span class="ghost" data-owner="' + state.turn + '" aria-hidden="true">' + SVG_MARK[state.turn] + '</span>';
      }

      var pieceHtml = '';
      if (piece) {
        var isNext = !!(isSource && moving);
        pieceHtml =
          '<span class="piece' + (isNext ? ' is-next' : '') + '" data-owner="' + owner + '" aria-hidden="true">' +
            SVG_MARK[owner] +
            '<span class="piece-order">' + orderByKey[owner + ':' + piece.id] + '</span>' +
            '<span class="piece-tag">待移</span>' +
          '</span>';
      }

      html +=
        '<button type="button" class="' + classes.join(' ') + '" data-index="' + index + '"' +
          ' tabindex="' + (open ? '0' : '-1') + '"' +
          ' aria-label="' + label + '" aria-disabled="' + (open ? 'false' : 'true') + '">' +
          ghost + pieceHtml +
        '</button>';
    }
    dom.board.innerHTML = html;
  }

  function renderDuel() {
    var over = state.phase === 'over';
    var current = over ? null : state.turn;
    var winner = state.winner;
    var queueData = {
      X: Engine.getQueue(state, 'X'),
      O: Engine.getQueue(state, 'O')
    };

    Engine.PLAYERS.forEach(function (player) {
      var card = player === 'X' ? dom.playerCardX : dom.playerCardO;
      var sub = player === 'X' ? dom.playerSubX : dom.playerSubO;
      var queue = player === 'X' ? dom.queueX : dom.queueO;
      var pieces = state.pieces[player];
      var isCurrent = current === player && !over;
      card.classList.toggle('is-active', isCurrent);
      card.classList.toggle('is-winner', winner === player);
      card.classList.toggle('is-dimmed', !!winner && winner !== player);

      if (over) {
        sub.textContent = winner === player ? '三连达成 · 胜出' : (winner ? '本局结束' : '本局和棋');
      } else if (state.phase === 'placing') {
        sub.textContent = pieces.length < 3
          ? '布局 ' + pieces.length + ' / 3'
          : '三子就位 · 等待';
      } else if (isCurrent) {
        sub.textContent = '待移动第 1 枚';
      } else {
        sub.textContent = '三子就位';
      }

      var slots = '';
      for (var i = 0; i < 3; i += 1) {
        var item = queueData[player][i];
        var slotClasses = ['queue-slot'];
        if (item) slotClasses.push('is-filled');
        if (item && state.phase === 'moving' && isCurrent && i === 0) slotClasses.push('is-next');
        slots +=
          '<span class="' + slotClasses.join(' ') + '" aria-hidden="true"' +
            (item ? ' title="第 ' + item.order + ' 顺位 · ' + coordinate(item.index).full + '"' : '') +
            '>' +
            (item
              ? '<span class="queue-mark">' + SVG_MARK[player] + '</span><span class="queue-index">' + item.order + '</span>'
              : '') +
          '</span>';
      }
      queue.innerHTML = slots;

      var queueLabel;
      if (!queueData[player].length) {
        queueLabel = playerName(player) + '尚未落子';
      } else {
        queueLabel = playerName(player) + '棋子顺序：' + queueData[player].map(function (item) {
          return '第 ' + item.order + ' 枚在' + coordinate(item.index).full;
        }).join('，');
      }
      queue.setAttribute('aria-label', queueLabel);
    });

    if (over && winner) {
      dom.turnMedallion.dataset.player = winner;
      dom.turnMedallion.classList.add('is-over');
    } else if (over) {
      dom.turnMedallion.dataset.player = 'draw';
      dom.turnMedallion.classList.add('is-over');
    } else {
      dom.turnMedallion.dataset.player = state.turn;
      dom.turnMedallion.classList.remove('is-over');
    }
  }

  function renderStatus() {
    var panel = dom.statusPanel;
    var emblem = dom.statusEmblem;
    var active;
    var totalPieces;

    if (state.phase === 'placing') {
      active = state.turn;
      totalPieces = state.pieces.X.length + state.pieces.O.length;
      panel.classList.remove('is-over');
      panel.dataset.player = active;
      emblem.dataset.player = active;
      dom.statusKicker.textContent = '第 ' + (state.moveCount + 1) + ' 手 · 布局阶段';
      dom.statusTitle.textContent = playerName(active) + '回合';
      dom.statusHint.textContent = '点击任意空格，落下第 ' + (state.pieces[active].length + 1) + ' 枚棋子。';
      dom.statusSide.innerHTML =
        '<span class="status-side-label">布局进度</span>' +
        '<span class="status-side-value">已落 <strong>' + totalPieces + '</strong> / 6 枚</span>' +
        '<span class="progress-track"><span class="progress-fill" style="width:' + Math.round(totalPieces / 6 * 100) + '%"></span></span>';
      return;
    }

    if (state.phase === 'moving') {
      active = state.turn;
      var movingPiece = Engine.getActivePiece(state, active);
      panel.classList.remove('is-over');
      panel.dataset.player = active;
      emblem.dataset.player = active;
      dom.statusKicker.textContent = '第 ' + (state.moveCount + 1) + ' 手 · 移动阶段';
      dom.statusTitle.textContent = playerName(active) + '回合 · 移动';
      dom.statusHint.textContent = movingPiece
        ? '高亮棋子位于' + coordinate(movingPiece.index).full + '，点击任意空格完成移动；不可原地停留。'
        : '点击任意空格完成移动。';
      dom.statusSide.innerHTML =
        '<span class="status-side-label">待移动棋子</span>' +
        '<span class="status-side-value">' + (movingPiece ? coordinate(movingPiece.index).full : '—') + '</span>' +
        '<span class="progress-track"><span class="progress-fill" style="width:' +
          Math.round(state.moveCount / Engine.MAX_MOVES * 100) + '%"></span></span>';
      return;
    }

    panel.classList.add('is-over');
    if (state.winner) {
      panel.dataset.player = state.winner;
      emblem.dataset.player = state.winner;
      dom.statusKicker.textContent = '第 ' + state.moveCount + ' 手 · 对局结束';
      dom.statusTitle.textContent = playerName(state.winner) + '胜出';
      dom.statusHint.textContent = '三子成线（' + lineOrientation(state.winLine) + '），第 ' + state.moveCount + ' 手锁定胜局。';
      dom.statusSide.innerHTML =
        '<span class="status-side-label">本局结果</span>' +
        '<span class="status-side-value">' + PLAYER[state.winner].mark + ' · 胜</span>' +
        '<button class="text-button text-button--primary" type="button" data-action="restart">再来一局</button>';
    } else {
      panel.dataset.player = 'draw';
      emblem.dataset.player = 'draw';
      dom.statusKicker.textContent = '第 ' + state.moveCount + ' 手 · 对局结束';
      dom.statusTitle.textContent = '和棋';
      dom.statusHint.textContent = state.reason === 'move_limit'
        ? '双方已走满 60 手，仍未分出胜负，本局判和。'
        : '同一局面出现三次，双方握手言和。';
      dom.statusSide.innerHTML =
        '<span class="status-side-label">本局结果</span>' +
        '<span class="status-side-value">和 · 平局</span>' +
        '<button class="text-button text-button--primary" type="button" data-action="restart">再来一局</button>';
    }
  }

  function renderGuide() {
    var over = state.phase === 'over';
    var placingStep = dom.phaseSteps.querySelector('[data-step="placing"]');
    var movingStep = dom.phaseSteps.querySelector('[data-step="moving"]');

    if (state.phase === 'placing') {
      dom.phasePill.textContent = '布局阶段';
      placingStep.classList.add('is-active');
      placingStep.classList.remove('is-done');
      movingStep.classList.remove('is-active', 'is-done');
      var count = state.pieces[state.turn].length;
      dom.guideTitle.textContent = '落下第 ' + (count + 1) + ' 枚棋子';
      dom.guideText.textContent = playerName(state.turn) +
        '正在布局。点击任意空格落子；双方各满三枚后，自动进入移动阶段。';
      dom.activePiece.hidden = true;
    } else if (state.phase === 'moving') {
      dom.phasePill.textContent = '移动阶段';
      placingStep.classList.remove('is-active');
      placingStep.classList.add('is-done');
      movingStep.classList.add('is-active');
      movingStep.classList.remove('is-done');
      var active = Engine.getActivePiece(state, state.turn);
      dom.guideTitle.textContent = '移动第 1 枚棋子';
      dom.guideText.textContent = playerName(state.turn) +
        '需按顺序移动。高亮的棋子必须落到空格，移动后它会成为己方最新的一枚。';
      dom.activePiece.hidden = false;
      dom.activePiece.dataset.player = state.turn;
      dom.activePieceMark.innerHTML = SVG_MARK[state.turn];
      dom.activePiecePos.textContent = active ? coordinate(active.index).full : '—';
      dom.activePiece.querySelector('.active-piece-order').textContent = '第 1 枚';
    } else {
      dom.phasePill.textContent = '对局结束';
      placingStep.classList.remove('is-active', 'is-done');
      movingStep.classList.remove('is-active', 'is-done');
      if (state.winner) {
        dom.guideTitle.textContent = playerName(state.winner) + ' · 三子成线';
        dom.guideText.textContent = '棋局沿' + lineOrientation(state.winLine) + '完成三连。点击「再来一局」，交换先手再战。';
      } else {
        dom.guideTitle.textContent = '势均力敌 · 和棋';
        dom.guideText.textContent = state.reason === 'move_limit'
          ? '双方已走满 60 手，仍未形成三连，本局和棋。'
          : '同一局面重复出现三次，本局和棋。';
      }
      dom.activePiece.hidden = true;
    }
  }

  function renderLog() {
    var log = state.log;
    dom.logCount.textContent = state.moveCount + ' 手';
    if (!log.length) {
      dom.moveLog.innerHTML = '<li class="log-empty">落子后，棋谱会记录在这里。</li>';
      lastLogCount = 0;
      return;
    }

    var html = '';
    log.forEach(function (action) {
      var from = action.from;
      var to = coordinate(action.to);
      var copy;
      var meta;
      if (action.type === 'place') {
        copy = '落子 <b>' + to.short + '</b>';
        meta = '第 ' + action.order + ' 枚';
      } else {
        copy = '移动 <b>' + coordinate(from).short + '</b><span class="log-arrow">→</span><b>' + to.short + '</b>';
        meta = '第 1 枚';
      }
      html +=
        '<li class="log-entry" data-player="' + action.player + '">' +
          '<span class="log-no">' + String(action.moveNumber).padStart(2, '0') + '</span>' +
          '<span class="log-mark">' + SVG_MARK[action.player] + '</span>' +
          '<span class="log-copy">' + copy + '</span>' +
          '<span class="log-meta">' + meta + '</span>' +
        '</li>';
    });
    dom.moveLog.innerHTML = html;

    if (log.length !== lastLogCount) {
      window.requestAnimationFrame(function () {
        dom.moveLog.scrollTop = dom.moveLog.scrollHeight;
      });
      lastLogCount = log.length;
    }
  }

  function renderFooter() {
    var displayNumber = state.phase === 'over' ? state.moveCount : state.moveCount + 1;
    dom.moveNumber.textContent = Math.min(displayNumber, Engine.MAX_MOVES);
  }

  function updateSoundButton() {
    var enabled = Sound.isEnabled();
    dom.soundToggle.classList.toggle('is-muted', !enabled);
    dom.soundToggle.setAttribute('aria-pressed', String(enabled));
    dom.soundToggle.setAttribute('aria-label', enabled ? '关闭音效' : '开启音效');
    dom.soundToggle.title = enabled ? '关闭音效' : '开启音效';
  }

  /* ---------------------------------------------------------
     Board overlays
     --------------------------------------------------------- */

  function clearAim() {
    aimIndex = null;
    dom.aimOverlay.innerHTML = '';
  }

  function drawAim(index) {
    if (state.phase !== 'moving' || actionLocked || state.board[index]) {
      clearAim();
      return;
    }
    var active = Engine.getActivePiece(state, state.turn);
    if (!active) {
      clearAim();
      return;
    }
    var source = cellCenter(active.index);
    var destination = cellCenter(index);
    if (!source || !destination) {
      clearAim();
      return;
    }

    var boardRect = dom.board.getBoundingClientRect();
    dom.aimOverlay.setAttribute('viewBox', '0 0 ' + boardRect.width + ' ' + boardRect.height);
    dom.aimOverlay.dataset.player = state.turn;

    var dx = destination.x - source.x;
    var dy = destination.y - source.y;
    var length = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / length;
    var uy = dy / length;
    var trim = Math.min(30, length * 0.22);
    var x1 = source.x + ux * trim;
    var y1 = source.y + uy * trim;
    var x2 = destination.x - ux * trim;
    var y2 = destination.y - uy * trim;
    var midX = (x1 + x2) / 2;
    var midY = (y1 + y2) / 2;
    var bend = Math.min(20, length * 0.1);
    var controlX = midX - uy * bend;
    var controlY = midY + ux * bend;

    dom.aimOverlay.innerHTML =
      '<path class="aim-path" d="M ' + x1 + ' ' + y1 +
        ' Q ' + controlX + ' ' + controlY + ' ' + x2 + ' ' + y2 + '" />' +
      '<circle class="aim-dot" cx="' + x2 + '" cy="' + y2 + '" r="3.4" />';
  }

  function setAim(index) {
    if (index === aimIndex) return;
    aimIndex = index;
    if (index === null) {
      dom.aimOverlay.innerHTML = '';
      return;
    }
    drawAim(index);
  }

  function drawWinLine(animate) {
    if (state.phase !== 'over' || !state.winner || !state.winLine) {
      dom.winOverlay.innerHTML = '';
      dom.winOverlay.removeAttribute('viewBox');
      dom.winOverlay.removeAttribute('data-player');
      return;
    }

    var line = state.winLine;
    var centers = line.map(cellCenter);
    if (!centers[0] || !centers[1] || !centers[2]) return;

    var boardRect = dom.board.getBoundingClientRect();
    dom.winOverlay.setAttribute('viewBox', '0 0 ' + boardRect.width + ' ' + boardRect.height);
    dom.winOverlay.dataset.player = state.winner;
    dom.winOverlay.classList.toggle('is-animating', !!animate && !reducedMotion);
    dom.winOverlay.innerHTML = '';

    var dx = centers[2].x - centers[0].x;
    var dy = centers[2].y - centers[0].y;
    var length = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / length;
    var uy = dy / length;
    var unit = centers[0].width;
    var gap = unit * 0.275;
    var extension = unit * 0.52;
    var start = { x: centers[0].x - ux * extension, y: centers[0].y - uy * extension };
    var end = { x: centers[2].x + ux * extension, y: centers[2].y + uy * extension };
    var cursor = start;
    var segments = [];

    centers.forEach(function (center) {
      var entry = { x: center.x - ux * gap, y: center.y - uy * gap };
      var exit = { x: center.x + ux * gap, y: center.y + uy * gap };
      segments.push([cursor, entry]);
      cursor = exit;
    });
    segments.push([cursor, end]);

    segments.forEach(function (segment, index) {
      var a = segment[0];
      var b = segment[1];
      var segmentLength = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
      if (segmentLength < 3) return;
      var segmentEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      segmentEl.setAttribute('class', 'win-line');
      segmentEl.setAttribute('x1', a.x);
      segmentEl.setAttribute('y1', a.y);
      segmentEl.setAttribute('x2', b.x);
      segmentEl.setAttribute('y2', b.y);
      if (animate && !reducedMotion) {
        segmentEl.style.animationDelay = (index * 70) + 'ms';
      }
      dom.winOverlay.appendChild(segmentEl);
    });
  }

  /* ---------------------------------------------------------
     Actions
     --------------------------------------------------------- */

  function applyBoardAnimation(animation) {
    if (!animation) return;
    if (animation.type === 'place') {
      var placedPiece = dom.board.querySelector('.cell[data-index="' + animation.index + '"] .piece');
      if (placedPiece) placedPiece.classList.add('is-placed');
      lockBoard(280);
      return;
    }

    var destinationCell = dom.board.querySelector('.cell[data-index="' + animation.to + '"]');
    if (!destinationCell) return;
    var piece = destinationCell.querySelector('.piece');
    var source = cellCenter(animation.from);
    var destination = cellCenter(animation.to);
    if (piece && source && destination) {
      piece.style.setProperty('--move-x', (source.x - destination.x) + 'px');
      piece.style.setProperty('--move-y', (source.y - destination.y) + 'px');
      piece.classList.add('is-moved');
      destinationCell.classList.add('is-animating');
      window.setTimeout(function () {
        destinationCell.classList.remove('is-animating');
      }, 340);
    }
    lockBoard(330);
  }

  function finishGameIfNeeded() {
    if (state.phase !== 'over') return;
    if (state.winner) {
      Sound.win();
      burstConfetti();
    } else {
      Sound.draw();
    }
  }

  function focusNextOpen(fromIndex) {
    var cells = Array.prototype.slice.call(dom.board.querySelectorAll('.cell.is-open'));
    if (!cells.length) return;
    var target = cells.find(function (cell) {
      return Number(cell.dataset.index) > fromIndex;
    }) || cells[0];
    target.focus({ preventScroll: true });
  }

  function handleCell(index, fromKeyboard) {
    if (state.phase === 'over') return;
    if (actionLocked) return;

    if (state.board[index]) {
      var active = state.phase === 'moving' ? Engine.getActivePiece(state, state.turn) : null;
      var clicked = dom.board.querySelector('.cell[data-index="' + index + '"] .piece');
      if (clicked) {
        clicked.classList.add('is-nudge');
        window.setTimeout(function () {
          clicked.classList.remove('is-nudge');
        }, 420);
      }
      Sound.invalid();
      if (active && active.index === index) {
        showToast('高亮棋子须移到空格，不能停在原地。');
      } else {
        showToast('这里已有棋子，请选择一个空格。');
      }
      return;
    }

    var animation = null;
    var result;
    if (state.phase === 'moving') {
      var movingPiece = Engine.getActivePiece(state, state.turn);
      if (!movingPiece) {
        showToast('没有可以移动的棋子。');
        return;
      }
      animation = { type: 'move', from: movingPiece.index, to: index };
      result = Engine.play(state, index);
      if (!result.ok) {
        showToast(result.error.message);
        Sound.invalid();
        return;
      }
      Sound.move();
    } else {
      animation = { type: 'place', index: index };
      result = Engine.play(state, index);
      if (!result.ok) {
        showToast(result.error.message);
        Sound.invalid();
        return;
      }
      Sound.place();
    }

    render();
    applyBoardAnimation(animation);
    finishGameIfNeeded();

    if (state.phase === 'moving' && state.moveCount === 6) {
      showToast('布局完成 · 依序移动开始', 2300);
    }

    if (fromKeyboard) {
      if (state.phase === 'over') {
        var replay = dom.statusSide.querySelector('[data-action="restart"]');
        if (replay) replay.focus({ preventScroll: true });
      } else {
        focusNextOpen(index);
      }
    }
  }

  function restartGame(silent) {
    resetLock();
    clearAim();
    window.clearTimeout(toastTimer);
    dom.toast.classList.remove('is-visible');
    dom.confettiLayer.innerHTML = '';
    state = Engine.createGame();
    lastLogCount = -1;
    render();
    if (!silent) {
      Sound.restart();
      showToast('新的一局 · 赤方先行');
    }
  }

  /* ---------------------------------------------------------
     Effects
     --------------------------------------------------------- */

  function burstConfetti() {
    if (reducedMotion) return;
    var colors = ['#ff9a6c', '#6ee7d2', '#e4c186', '#f2ede2', '#c25538'];
    var pieces = 30;
    var html = '';
    for (var i = 0; i < pieces; i += 1) {
      var x = Math.round(Math.random() * 100);
      var drift = Math.round((Math.random() - 0.5) * 260);
      var duration = (1.9 + Math.random() * 1.4).toFixed(2);
      var delay = (Math.random() * 0.35).toFixed(2);
      var width = Math.round(4 + Math.random() * 5);
      var height = Math.round(7 + Math.random() * 8);
      var color = colors[i % colors.length];
      var rotate = Math.round(Math.random() * 180);
      var spin = Math.round(360 + Math.random() * 900);
      html +=
        '<span class="confetti-piece" style="' +
          '--x:' + x + '%;--w:' + width + 'px;--h:' + height + 'px;' +
          '--c:' + color + ';--dur:' + duration + 's;--delay:' + delay + 's;' +
          '--drift:' + drift + 'px;--r:' + rotate + 'deg;--spin:' + spin + 'deg;' +
        '"></span>';
    }
    dom.confettiLayer.innerHTML = html;
    window.setTimeout(function () {
      dom.confettiLayer.innerHTML = '';
    }, 3800);
  }

  /* ---------------------------------------------------------
     Events
     --------------------------------------------------------- */

  dom.board.addEventListener('click', function (event) {
    var cell = event.target.closest ? event.target.closest('.cell') : null;
    if (!cell) return;
    handleCell(Number(cell.dataset.index), event.detail === 0);
  });

  dom.board.addEventListener('pointermove', function (event) {
    var cell = event.target.closest ? event.target.closest('.cell') : null;
    if (!cell) {
      setAim(null);
      return;
    }
    var index = Number(cell.dataset.index);
    if (state.phase === 'moving' && !state.board[index] && !actionLocked) {
      setAim(index);
    } else {
      setAim(null);
    }
  });

  dom.board.addEventListener('pointerleave', function () {
    setAim(null);
  });

  dom.board.addEventListener('focusin', function (event) {
    var cell = event.target.closest ? event.target.closest('.cell') : null;
    if (!cell) return;
    var index = Number(cell.dataset.index);
    if (state.phase === 'moving' && !state.board[index] && !actionLocked) {
      setAim(index);
    }
  });

  dom.board.addEventListener('focusout', function (event) {
    var next = event.relatedTarget;
    if (next && dom.board.contains(next)) return;
    setAim(null);
  });

  dom.restartTop.addEventListener('click', function () {
    restartGame(false);
  });

  dom.statusPanel.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-action="restart"]') : null;
    if (!button) return;
    restartGame(false);
  });

  dom.soundToggle.addEventListener('click', function () {
    Sound.setEnabled(!Sound.isEnabled());
    updateSoundButton();
  });

  window.addEventListener('resize', function () {
    setAim(null);
    drawWinLine(false);
  });

  if ('ResizeObserver' in window) {
    var resizeObserver = new ResizeObserver(function () {
      drawWinLine(false);
    });
    resizeObserver.observe(dom.board);
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      setAim(null);
      if (dom.toast.classList.contains('is-visible')) {
        dom.toast.classList.remove('is-visible');
      }
    }
  });

  /* ---------------------------------------------------------
     Boot
     --------------------------------------------------------- */

  render();
})();
