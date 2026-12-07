import { Chess, DEFAULT_POSITION, type Move, type Square } from 'chess.js';
import './style.css';
import { Board, fenToPosition, pieceUrl, type Color, type PieceType, type Position } from './board';
import { Engine, LEVELS, levelById, type Level } from './engine';
import { playSound, setSoundEnabled } from './sound';

const STORAGE_KEY = 'schack.v1';
const PIECE_VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START_COUNTS: Record<PieceType, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };
const SWEDISH_PIECES: Record<string, string> = { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' };

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Saknar element #${id}`);
  return el as T;
}

// ---------- Tillstånd ----------

const chess = new Chess();
const engine = new Engine();
let playerColor: Color = 'w';
let level: Level = levelById(3);
let soundOn = true;
/** Vilket halvdrag som visas. null betyder aktuell ställning. */
let viewPly: number | null = null;
let thinking = false;
let engineError = false;
let choosingPromotion = false;
/** Ökas vid nytt parti och ångra, så att gamla motorsvar kan kastas. */
let gameToken = 0;

const board = new Board($('board'), {
  canPick: (square) =>
    viewPly === null &&
    !choosingPromotion &&
    !chess.isGameOver() &&
    chess.turn() === playerColor &&
    chess.get(square as Square)?.color === playerColor,
  dests: (square) => [...new Set(chess.moves({ square: square as Square, verbose: true }).map((m) => m.to))],
  onMove: (from, to) => void playerMove(from, to),
});

// ---------- Spelets gång ----------

async function playerMove(from: string, to: string): Promise<void> {
  const options = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
  if (options.length === 0) {
    render();
    return;
  }
  let promotion: PieceType | undefined;
  if (options[0].promotion) {
    const token = gameToken;
    choosingPromotion = true;
    const choice = await board.askPromotion(to, playerColor);
    choosingPromotion = false;
    if (token !== gameToken) return;
    if (!choice) {
      render();
      return;
    }
    promotion = choice;
  }
  commitMove(chess.move({ from, to, promotion }));
}

function commitMove(move: Move): void {
  viewPly = null;
  save();
  render();
  if (chess.isGameOver()) playSound('end');
  else if (chess.inCheck()) playSound('check');
  else playSound(move.captured ? 'capture' : 'move');
  afterMove();
}

function afterMove(): void {
  if (chess.isGameOver()) {
    const token = gameToken;
    setTimeout(() => {
      if (token === gameToken) showGameOver();
    }, 700);
  } else if (chess.turn() !== playerColor) {
    void engineTurn();
  }
}

async function engineTurn(): Promise<void> {
  const token = gameToken;
  thinking = true;
  engineError = false;
  renderStatus();
  const started = performance.now();
  let uci: string | null = null;
  try {
    if (Math.random() < (level.random ?? 0)) {
      const legal = chess.moves({ verbose: true });
      uci = legal[Math.floor(Math.random() * legal.length)].lan;
    } else {
      uci = await engine.bestMove(
        chess.history({ verbose: true }).map((m) => m.lan),
        level,
      );
    }
  } catch {
    if (token !== gameToken) return;
    thinking = false;
    engineError = true;
    renderStatus();
    return;
  }
  // Lite betänketid även på låga nivåer, så att dragen inte kommer blixtsnabbt.
  const wait = 450 + Math.random() * 300 - (performance.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (token !== gameToken || !uci) return;
  thinking = false;
  commitMove(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
}

function newGame(color: Color, newLevel: Level): void {
  gameToken++;
  engine.stop();
  thinking = false;
  choosingPromotion = false;
  chess.reset();
  playerColor = color;
  level = newLevel;
  viewPly = null;
  hideGameOver();
  board.setOrientation(color);
  save();
  render();
  afterMove();
}

function canUndo(): boolean {
  const count = chess.history().length;
  return chess.turn() === playerColor ? count >= 2 : count >= 1;
}

function undo(): void {
  if (!canUndo()) return;
  gameToken++;
  engine.stop();
  thinking = false;
  choosingPromotion = false;
  hideGameOver();
  // Står spelaren på tur backar vi både datorns svar och spelarens eget drag.
  const steps = chess.turn() === playerColor ? 2 : 1;
  for (let i = 0; i < steps; i++) chess.undo();
  viewPly = null;
  save();
  render();
  playSound('move');
}

function setView(ply: number): void {
  const count = chess.history().length;
  const clamped = Math.max(0, Math.min(count, ply));
  viewPly = clamped === count ? null : clamped;
  render();
}

// ---------- Utritning ----------

function render(): void {
  const history = chess.history({ verbose: true });
  const ply = viewPly ?? history.length;
  const last = ply > 0 ? history[ply - 1] : null;
  const position = fenToPosition(last ? last.after : DEFAULT_POSITION);

  let check: string | null = null;
  if (last && /[+#]/.test(last.san)) {
    const side: Color = last.color === 'w' ? 'b' : 'w';
    for (const [square, piece] of position) {
      if (piece.type === 'k' && piece.color === side) check = square;
    }
  }

  board.render(position, { lastMove: last ? { from: last.from, to: last.to } : null, check });
  renderStrips(position, last ? (last.color === 'w' ? 'b' : 'w') : 'w');
  renderMoves(history, ply);
  renderStatus();

  $<HTMLButtonElement>('undo').disabled = !canUndo();
  $<HTMLButtonElement>('nav-first').disabled = ply === 0;
  $<HTMLButtonElement>('nav-prev').disabled = ply === 0;
  $<HTMLButtonElement>('nav-next').disabled = ply === history.length;
  $<HTMLButtonElement>('nav-last').disabled = ply === history.length;
}

function renderStrips(position: Position, turn: Color): void {
  const counts: Record<Color, Record<PieceType, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
  };
  let balance = 0; // positivt = vit leder i material
  for (const piece of position.values()) {
    counts[piece.color][piece.type]++;
    balance += PIECE_VALUES[piece.type] * (piece.color === 'w' ? 1 : -1);
  }

  const bottom = board.getOrientation();
  const top: Color = bottom === 'w' ? 'b' : 'w';
  const live = viewPly === null && !chess.isGameOver();

  for (const [id, color] of [
    ['strip-top', top],
    ['strip-bottom', bottom],
  ] as const) {
    const strip = $(id);
    const isPlayer = color === playerColor;
    const other: Color = color === 'w' ? 'b' : 'w';
    strip.classList.toggle('active', live && turn === color);

    const avatar = document.createElement('span');
    avatar.className = `avatar ${color === 'w' ? 'white' : 'black'}`;

    const who = document.createElement('div');
    who.className = 'who';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = isPlayer ? 'Du' : 'Datorn';
    who.append(name);
    if (!isPlayer) {
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = `${level.name} · ${level.rating}`;
      who.append(sub);
    }

    const captured = document.createElement('div');
    captured.className = 'captured';
    for (const type of ['q', 'r', 'b', 'n', 'p'] as PieceType[]) {
      const missing = Math.max(0, START_COUNTS[type] - counts[other][type]);
      if (missing === 0) continue;
      const group = document.createElement('span');
      group.className = 'captured-group';
      for (let i = 0; i < missing; i++) {
        const img = document.createElement('img');
        img.src = pieceUrl({ color: other, type });
        img.alt = '';
        group.append(img);
      }
      captured.append(group);
    }
    const lead = color === 'w' ? balance : -balance;
    if (lead > 0) {
      const plus = document.createElement('span');
      plus.className = 'lead';
      plus.textContent = `+${lead}`;
      captured.append(plus);
    }

    const dots = document.createElement('span');
    dots.className = 'thinking';
    dots.hidden = !(thinking && !isPlayer && viewPly === null);
    dots.setAttribute('aria-hidden', 'true');
    dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));

    strip.replaceChildren(avatar, who, captured, dots);
  }
}

function swedish(san: string): string {
  return san.replace(/[KQRBN]/g, (c) => SWEDISH_PIECES[c]);
}

function renderMoves(history: Move[], ply: number): void {
  const list = $('moves');
  const fragment = document.createDocumentFragment();
  let current: HTMLElement | null = null;
  if (history.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'moves-empty';
    empty.textContent = 'Dragen visas här när partiet har börjat.';
    fragment.append(empty);
  }
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';
    const number = document.createElement('span');
    number.className = 'move-number';
    number.textContent = `${i / 2 + 1}.`;
    row.append(number);
    for (let j = i; j < Math.min(i + 2, history.length); j++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'move';
      button.textContent = swedish(history[j].san);
      if (j + 1 === ply) {
        button.classList.add('current');
        button.setAttribute('aria-current', 'true');
        current = button;
      }
      button.addEventListener('click', () => setView(j + 1));
      row.append(button);
    }
    fragment.append(row);
  }
  list.replaceChildren(fragment);

  // Håll det aktuella draget synligt utan att rulla själva sidan.
  if (current) {
    const box = list.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.right > box.right || item.left < box.left) {
      list.scrollLeft += item.left - box.left - box.width / 2 + item.width / 2;
    }
    if (item.bottom > box.bottom || item.top < box.top) {
      list.scrollTop += item.top - box.top - box.height / 2 + item.height / 2;
    }
  } else {
    list.scrollLeft = 0;
    list.scrollTop = 0;
  }
}

function result(): { title: string; reason: string } | null {
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) {
    const playerWon = chess.turn() !== playerColor;
    return { title: playerWon ? 'Du vann!' : 'Datorn vann', reason: 'Schackmatt' };
  }
  if (chess.isStalemate()) return { title: 'Remi', reason: 'Patt' };
  if (chess.isInsufficientMaterial()) return { title: 'Remi', reason: 'Otillräckligt material' };
  if (chess.isThreefoldRepetition()) return { title: 'Remi', reason: 'Trefaldig upprepning' };
  return { title: 'Remi', reason: '50-dragsregeln' };
}

function renderStatus(): void {
  const status = $('status');
  const over = result();
  let text: string;
  if (viewPly !== null) text = 'Du tittar på ett tidigare drag';
  else if (over) text = `${over.title} · ${over.reason}`;
  else if (engineError) text = 'Motorn kunde inte laddas. Kontrollera nätet och ladda om sidan.';
  else if (thinking) text = 'Datorn tänker …';
  else if (chess.inCheck()) text = 'Schack! Din tur.';
  else text = 'Din tur';
  status.textContent = text;
  status.classList.toggle('alert', engineError && viewPly === null && !over);
  for (const dots of document.querySelectorAll<HTMLElement>('.strip .thinking')) {
    const own = dots.parentElement?.querySelector('.name')?.textContent === 'Du';
    dots.hidden = !(thinking && !own && viewPly === null);
  }
}

function showGameOver(): void {
  const over = result();
  if (!over) return;
  $('gameover-title').textContent = over.title;
  $('gameover-reason').textContent = over.reason;
  $('gameover').hidden = false;
}

function hideGameOver(): void {
  $('gameover').hidden = true;
}

// ---------- Sparat parti ----------

interface Saved {
  moves: string[];
  color: Color;
  level: number;
  sound: boolean;
}

function save(): void {
  const data: Saved = { moves: chess.history(), color: playerColor, level: level.id, sound: soundOn };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Går det inte att spara (t ex privat läge) spelar vi vidare ändå.
  }
}

function restore(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Partial<Saved>;
    if (data.color === 'w' || data.color === 'b') playerColor = data.color;
    if (typeof data.level === 'number') level = levelById(data.level);
    if (typeof data.sound === 'boolean') soundOn = data.sound;
    if (Array.isArray(data.moves)) {
      for (const san of data.moves) chess.move(san);
    }
  } catch {
    chess.reset();
  }
}

// ---------- Knappar och dialog ----------

function applySound(): void {
  setSoundEnabled(soundOn);
  const button = $('sound');
  button.setAttribute('aria-pressed', String(soundOn));
  button.classList.toggle('off', !soundOn);
}

const dialog = $<HTMLDialogElement>('newgame');
const levelInput = $<HTMLInputElement>('level');

function showLevelLabel(): void {
  const chosen = levelById(Number(levelInput.value));
  $('level-label').textContent = `${chosen.name} · ${chosen.rating}`;
  const share = ((chosen.id - 1) / (LEVELS.length - 1)) * 100;
  levelInput.style.setProperty('--fill', `${share}%`);
}

function openNewGame(): void {
  const radio = dialog.querySelector<HTMLInputElement>(`input[name="color"][value="${playerColor}"]`);
  if (radio) radio.checked = true;
  levelInput.value = String(level.id);
  showLevelLabel();
  dialog.showModal();
}

levelInput.addEventListener('input', showLevelLabel);
$('newgame-cancel').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close();
});
$<HTMLFormElement>('newgame-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const picked = new FormData(e.currentTarget as HTMLFormElement).get('color');
  const color: Color = picked === 'w' || picked === 'b' ? picked : Math.random() < 0.5 ? 'w' : 'b';
  dialog.close();
  newGame(color, levelById(Number(levelInput.value)));
});

$('new').addEventListener('click', openNewGame);
$('undo').addEventListener('click', undo);
$('flip').addEventListener('click', () => {
  board.setOrientation(board.getOrientation() === 'w' ? 'b' : 'w');
  render();
});
$('sound').addEventListener('click', () => {
  soundOn = !soundOn;
  applySound();
  save();
  if (soundOn) playSound('move');
});
$('nav-first').addEventListener('click', () => setView(0));
$('nav-prev').addEventListener('click', () => setView((viewPly ?? chess.history().length) - 1));
$('nav-next').addEventListener('click', () => setView((viewPly ?? chess.history().length) + 1));
$('nav-last').addEventListener('click', () => setView(chess.history().length));
$('gameover-close').addEventListener('click', hideGameOver);
$('gameover-again').addEventListener('click', () => newGame(playerColor, level));
$('gameover-settings').addEventListener('click', openNewGame);

document.addEventListener('keydown', (e) => {
  if (dialog.open || e.metaKey || e.ctrlKey || e.altKey) return;
  const count = chess.history().length;
  const ply = viewPly ?? count;
  if (e.key === 'ArrowLeft') setView(ply - 1);
  else if (e.key === 'ArrowRight') setView(ply + 1);
  else if (e.key === 'Home') setView(0);
  else if (e.key === 'End') setView(count);
  else return;
  e.preventDefault();
});

// ---------- Start ----------

restore();
applySound();
board.setOrientation(playerColor);
render();
engine.load().catch(() => {
  engineError = true;
  renderStatus();
});
if (chess.isGameOver()) showGameOver();
else afterMove();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js');
  });
  // När en ny version har installerats laddas sidan om. Partiet är sparat.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) window.location.reload();
  });
}
