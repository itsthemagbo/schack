# Schack

Spela schack mot datorn i webbläsaren. En minimalistisk demo som fungerar på både dator och mobil och som går att installera som app (PWA).

## Funktioner

- Spel mot Stockfish med åtta nivåer, från nybörjare till full styrka
- Flytta pjäser med dra-och-släpp eller klick, med markering av tillåtna drag och senaste drag
- Draghistorik som går att bläddra i, ångra drag, vänd brädet, välj färg
- Besked vid schack, matt och remi
- Partiet sparas i webbläsaren och appen fungerar utan nät efter första besöket

## Utveckling

```bash
npm install
npm run dev      # startar en lokal utvecklingsserver
npm run build    # bygger till mappen dist
```

Koden ligger i `src/`:

| Fil | Innehåll |
| --- | --- |
| `main.ts` | Spelets gång, knappar, dialoger och sparat parti |
| `board.ts` | Brädet: utritning, animationer, dra-och-släpp |
| `engine.ts` | Kopplingen till Stockfish och nivåerna |
| `sound.ts` | Ljudeffekter |
| `style.css` | Utseende |

## Publicering

Varje ändring som hamnar på grenen `main` byggs och publiceras automatiskt på GitHub Pages (se `.github/workflows/deploy.yml`).

## Licenser

Projektet är licensierat under GPL-3.0-or-later (se `LICENSE`).

- Schackmotor: [Stockfish](https://stockfishchess.org/) via [stockfish.js](https://github.com/nmrugg/stockfish.js), GPL-3.0
- Regler: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause
- Pjäser: Colin M.L. Burnett (cburnett), GPLv2+
