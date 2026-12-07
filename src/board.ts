// Brädet: ritar rutor och pjäser, animerar drag och sköter dra-och-släpp och klick.
// Brädet kan inga schackregler. Det frågar spelet vilka drag som är tillåtna.

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Piece {
  color: Color;
  type: PieceType;
}
export type Position = Map<string, Piece>;

export interface BoardOptions {
  /** Får pjäsen på rutan plockas upp just nu? */
  canPick(square: string): boolean;
  /** Vilka rutor får pjäsen på rutan gå till? */
  dests(square: string): string[];
  /** Spelaren har gjort ett drag på brädet. */
  onMove(from: string, to: string): void;
}

export interface RenderOptions {
  lastMove?: { from: string; to: string } | null;
  check?: string | null;
  animate?: boolean;
}

interface PieceEl {
  el: HTMLDivElement;
  piece: Piece;
  square: string;
}

interface Drag {
  item: PieceEl;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  touch: boolean;
  wasSelected: boolean;
}

const FILES = 'abcdefgh';
const PIECE_NAMES: Record<PieceType, string> = {
  p: 'bonde',
  n: 'springare',
  b: 'löpare',
  r: 'torn',
  q: 'dam',
  k: 'kung',
};

export function pieceUrl(piece: Piece): string {
  return `${import.meta.env.BASE_URL}pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
}

export function fenToPosition(fen: string): Position {
  const position: Position = new Map();
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, r) => {
    let file = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
      } else {
        const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
        position.set(`${FILES[file]}${8 - r}`, { color, type: ch.toLowerCase() as PieceType });
        file += 1;
      }
    }
  });
  return position;
}

export class Board {
  private readonly root: HTMLElement;
  private readonly opts: BoardOptions;
  private readonly squaresEl: HTMLDivElement;
  private readonly piecesEl: HTMLDivElement;
  private readonly promoEl: HTMLDivElement;
  private readonly squares = new Map<string, HTMLDivElement>();
  private pieces: PieceEl[] = [];
  private orientation: Color = 'w';
  private selected: string | null = null;
  private dests: string[] = [];
  private drag: Drag | null = null;
  private hover: string | null = null;
  private lastMove: { from: string; to: string } | null = null;
  private check: string | null = null;
  private closePromotion: (() => void) | null = null;

  constructor(root: HTMLElement, opts: BoardOptions) {
    this.root = root;
    this.opts = opts;
    this.squaresEl = document.createElement('div');
    this.squaresEl.className = 'squares';
    this.piecesEl = document.createElement('div');
    this.piecesEl.className = 'pieces';
    this.promoEl = document.createElement('div');
    this.promoEl.className = 'promotion';
    this.promoEl.hidden = true;
    root.append(this.squaresEl, this.piecesEl, this.promoEl);
    this.buildSquares();

    root.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    root.addEventListener('pointermove', (e) => this.onPointerMove(e));
    root.addEventListener('pointerup', (e) => this.onPointerUp(e));
    root.addEventListener('pointercancel', () => this.cancelDrag());
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setOrientation(color: Color): void {
    if (color === this.orientation) return;
    this.orientation = color;
    this.cancelDrag();
    this.buildSquares();
    for (const item of this.pieces) this.place(item, false);
    this.paintHighlights();
  }

  getOrientation(): Color {
    return this.orientation;
  }

  /** Visar en ställning. Pjäser som flyttats glider till sin nya ruta. */
  render(position: Position, options: RenderOptions = {}): void {
    const animate = options.animate ?? true;
    this.cancelDrag();
    this.closePromotion?.();
    this.selected = null;
    this.dests = [];
    this.lastMove = options.lastMove ?? null;
    this.check = options.check ?? null;

    // 1. Pjäser som redan står rätt får stå kvar.
    const claimed = new Set<string>();
    const loose: PieceEl[] = [];
    for (const item of this.pieces) {
      const want = position.get(item.square);
      if (want && !claimed.has(item.square) && same(want, item.piece)) claimed.add(item.square);
      else loose.push(item);
    }

    // 2. Övriga pjäser flyttas till närmaste lediga ruta som väntar på samma sorts pjäs.
    const keep = new Set<PieceEl>(this.pieces.filter((p) => !loose.includes(p)));
    for (const [square, want] of position) {
      if (claimed.has(square)) continue;
      let best: PieceEl | null = null;
      let bestDist = Infinity;
      for (const item of loose) {
        if (keep.has(item) || !same(item.piece, want)) continue;
        const d = distance(item.square, square);
        if (d < bestDist) {
          best = item;
          bestDist = d;
        }
      }
      if (best) {
        best.square = square;
        keep.add(best);
        this.place(best, animate);
      } else {
        const item = this.createPiece(want, square);
        keep.add(item);
        if (animate) item.el.classList.add('appear');
      }
      claimed.add(square);
    }

    // 3. Det som blir över är slagna pjäser.
    for (const item of this.pieces) {
      if (keep.has(item)) continue;
      if (animate) {
        item.el.classList.add('gone');
        setTimeout(() => item.el.remove(), 200);
      } else {
        item.el.remove();
      }
    }
    this.pieces = [...keep];
    this.paintHighlights();
  }

  /** Låter spelaren välja pjäs vid bondeförvandling. Ger null om valet avbryts. */
  askPromotion(square: string, color: Color): Promise<PieceType | null> {
    this.closePromotion?.();
    return new Promise((resolve) => {
      const { col, row } = this.coords(square);
      const down = row === 0;
      this.promoEl.replaceChildren();
      const column = document.createElement('div');
      column.className = 'promotion-column';
      column.style.left = `${col * 12.5}%`;
      column.style[down ? 'top' : 'bottom'] = '0';
      const order: PieceType[] = ['q', 'n', 'r', 'b'];
      if (!down) order.reverse();
      const finish = (choice: PieceType | null) => {
        this.promoEl.hidden = true;
        this.promoEl.replaceChildren();
        this.closePromotion = null;
        resolve(choice);
      };
      for (const type of order) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'promotion-choice';
        button.setAttribute('aria-label', `Förvandla till ${PIECE_NAMES[type]}`);
        button.style.backgroundImage = `url(${pieceUrl({ color, type })})`;
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          finish(type);
        });
        column.append(button);
      }
      this.promoEl.append(column);
      this.promoEl.onclick = () => finish(null);
      this.promoEl.hidden = false;
      this.closePromotion = () => finish(null);
    });
  }

  // ---------- Uppbyggnad ----------

  private buildSquares(): void {
    this.squaresEl.replaceChildren();
    this.squares.clear();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = this.orientation === 'w' ? col : 7 - col;
        const rank = this.orientation === 'w' ? 7 - row : row;
        const name = `${FILES[file]}${rank + 1}`;
        const sq = document.createElement('div');
        sq.className = `sq ${(file + rank) % 2 === 0 ? 'dark' : 'light'}`;
        if (col === 0) {
          const label = document.createElement('span');
          label.className = 'coord rank';
          label.textContent = String(rank + 1);
          sq.append(label);
        }
        if (row === 7) {
          const label = document.createElement('span');
          label.className = 'coord file';
          label.textContent = FILES[file];
          sq.append(label);
        }
        this.squares.set(name, sq);
        this.squaresEl.append(sq);
      }
    }
  }

  private createPiece(piece: Piece, square: string): PieceEl {
    const el = document.createElement('div');
    el.className = 'piece';
    el.style.backgroundImage = `url(${pieceUrl(piece)})`;
    const item: PieceEl = { el, piece, square };
    this.place(item, false);
    this.piecesEl.append(el);
    return item;
  }

  private coords(square: string): { col: number; row: number } {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return this.orientation === 'w' ? { col: file, row: 7 - rank } : { col: 7 - file, row: rank };
  }

  private place(item: PieceEl, animate: boolean): void {
    const { col, row } = this.coords(item.square);
    const el = item.el;
    if (animate) {
      el.classList.add('moving');
      setTimeout(() => el.classList.remove('moving'), 220);
    } else {
      el.classList.add('instant');
    }
    el.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
    if (!animate) {
      void el.offsetWidth; // tvinga webbläsaren att hoppa direkt utan glidning
      el.classList.remove('instant');
    }
  }

  private paintHighlights(): void {
    for (const [name, sq] of this.squares) {
      sq.classList.toggle('last', name === this.lastMove?.from || name === this.lastMove?.to);
      sq.classList.toggle('selected', name === this.selected);
      sq.classList.toggle('check', name === this.check);
      sq.classList.toggle('hover', name === this.hover);
      const isDest = this.dests.includes(name);
      const occupied = this.pieces.some((p) => p.square === name);
      sq.classList.toggle('dest', isDest && !occupied);
      sq.classList.toggle('dest-capture', isDest && occupied);
    }
  }

  // ---------- Pekare (mus och finger) ----------

  private squareAt(x: number, y: number): string | null {
    const rect = this.root.getBoundingClientRect();
    const col = Math.floor(((x - rect.left) / rect.width) * 8);
    const row = Math.floor(((y - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    const file = this.orientation === 'w' ? col : 7 - col;
    const rank = this.orientation === 'w' ? 7 - row : row;
    return `${FILES[file]}${rank + 1}`;
  }

  private select(square: string | null): void {
    this.selected = square;
    this.dests = square ? this.opts.dests(square) : [];
    this.paintHighlights();
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.promoEl.hidden) return;
    if (e.button !== 0 || this.drag) return;
    const square = this.squareAt(e.clientX, e.clientY);
    if (!square) return;

    if (this.selected && this.dests.includes(square)) {
      const from = this.selected;
      this.select(null);
      this.opts.onMove(from, square);
      return;
    }

    const item = this.pieces.find((p) => p.square === square);
    if (item && this.opts.canPick(square)) {
      e.preventDefault();
      const wasSelected = this.selected === square;
      this.select(square);
      this.drag = {
        item,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        touch: e.pointerType === 'touch',
        wasSelected,
      };
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // Pekaren kan redan vara släppt, då behövs ingen låsning.
      }
    } else {
      this.select(null);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (moved < (drag.touch ? 8 : 4)) return;
      drag.active = true;
      drag.item.el.classList.add('dragging');
      if (drag.touch) drag.item.el.classList.add('touch');
    }
    const rect = this.root.getBoundingClientRect();
    const size = rect.width / 8;
    const x = e.clientX - rect.left - size / 2;
    // Med finger lyfts pjäsen upp en bit så att den syns ovanför fingret.
    const y = e.clientY - rect.top - size / 2 - (drag.touch ? size * 0.9 : 0);
    drag.item.el.style.transform = `translate(${x}px, ${y}px)`;
    const over = this.squareAt(e.clientX, e.clientY);
    const hover = over && this.dests.includes(over) ? over : null;
    if (hover !== this.hover) {
      this.hover = hover;
      this.paintHighlights();
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    this.drag = null;
    this.hover = null;
    const { item } = drag;
    item.el.classList.remove('dragging', 'touch');

    if (!drag.active) {
      // Ett vanligt klick: andra klicket på samma pjäs avmarkerar den.
      if (drag.wasSelected) this.select(null);
      else this.paintHighlights();
      return;
    }

    const target = this.squareAt(e.clientX, e.clientY);
    if (target && this.dests.includes(target)) {
      const from = item.square;
      item.square = target;
      this.place(item, false);
      this.select(null);
      this.opts.onMove(from, target);
    } else {
      this.place(item, true);
      this.paintHighlights();
    }
  }

  private cancelDrag(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.hover = null;
    drag.item.el.classList.remove('dragging', 'touch');
    this.place(drag.item, true);
    this.paintHighlights();
  }
}

function same(a: Piece, b: Piece): boolean {
  return a.color === b.color && a.type === b.type;
}

function distance(a: string, b: string): number {
  return Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(Number(a[1]) - Number(b[1]));
}
