// Motorn: Stockfish körs i en egen tråd (web worker) och pratar UCI-protokollet.

export interface Level {
  id: number;
  name: string;
  /** Ungefärlig spelstyrka, bara som vägledning i gränssnittet. */
  rating: string;
  /** Sannolikhet att datorn gör ett slumpdrag i stället för att tänka. */
  random?: number;
  /** Stockfish "Skill Level" 0–20 (används när elo saknas). */
  skill?: number;
  /** Begränsa styrkan till ungefär denna Elo (lägst 1320). */
  elo?: number;
  /** Sökdjup i halvdrag. */
  depth?: number;
  /** Betänketid i millisekunder. */
  movetime?: number;
}

export const LEVELS: Level[] = [
  { id: 1, name: 'Nybörjare', rating: 'ca 400', random: 0.4, skill: 0, depth: 1 },
  { id: 2, name: 'Lätt', rating: 'ca 700', random: 0.2, skill: 0, depth: 2 },
  { id: 3, name: 'Medel', rating: 'ca 1000', random: 0.05, skill: 2, depth: 4 },
  { id: 4, name: 'Motionär', rating: 'ca 1300', elo: 1320, movetime: 300 },
  { id: 5, name: 'Klubbspelare', rating: 'ca 1600', elo: 1600, movetime: 500 },
  { id: 6, name: 'Avancerad', rating: 'ca 1900', elo: 1900, movetime: 700 },
  { id: 7, name: 'Expert', rating: 'ca 2200', elo: 2200, movetime: 1000 },
  { id: 8, name: 'Maximal', rating: 'full styrka', skill: 20, movetime: 1500 },
];

export function levelById(id: number): Level {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[2];
}

interface Search {
  resolve(move: string | null): void;
  cancelled: boolean;
}

export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private searches: Search[] = [];

  /** Startar motorn i bakgrunden. Går bra att anropa flera gånger. */
  load(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      let worker: Worker;
      try {
        worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
      } catch (error) {
        reject(error);
        return;
      }
      this.worker = worker;
      worker.onerror = () => {
        reject(new Error('Motorn kunde inte laddas'));
        this.fail();
      };
      worker.onmessage = (event: MessageEvent) => {
        const line = String(event.data);
        if (line === 'uciok') {
          worker.postMessage('setoption name Hash value 32');
          worker.postMessage('isready');
        } else if (line === 'readyok') {
          resolve();
        } else if (line.startsWith('bestmove')) {
          const search = this.searches.shift();
          if (!search) return;
          const move = line.split(' ')[1];
          search.resolve(search.cancelled || !move || move === '(none)' ? null : move);
        }
      };
      worker.postMessage('uci');
    });
    this.ready.catch(() => {
      this.ready = null;
    });
    return this.ready;
  }

  /**
   * Ber motorn om ett drag i ställningen efter de givna dragen (t ex "e2e4").
   * Ger null om sökningen avbröts.
   */
  async bestMove(moves: string[], level: Level): Promise<string | null> {
    await this.load();
    const worker = this.worker;
    if (!worker) throw new Error('Motorn är inte igång');
    this.stop();
    const send = (command: string) => worker.postMessage(command);
    if (level.elo) {
      send('setoption name UCI_LimitStrength value true');
      send(`setoption name UCI_Elo value ${level.elo}`);
    } else {
      send('setoption name UCI_LimitStrength value false');
      send(`setoption name Skill Level value ${level.skill ?? 20}`);
    }
    send(`position startpos${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
    return new Promise<string | null>((resolve) => {
      this.searches.push({ resolve, cancelled: false });
      send(level.depth ? `go depth ${level.depth}` : `go movetime ${level.movetime ?? 1000}`);
    });
  }

  /** Avbryter pågående sökning. Dess svar ignoreras. */
  stop(): void {
    let running = false;
    for (const search of this.searches) {
      if (!search.cancelled) running = true;
      search.cancelled = true;
    }
    if (running) this.worker?.postMessage('stop');
  }

  private fail(): void {
    for (const search of this.searches) search.resolve(null);
    this.searches = [];
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
  }
}
