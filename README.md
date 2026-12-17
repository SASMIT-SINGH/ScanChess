# ScanChess ♟️

A fast, local-first chess game review and analysis web app powered by **Stockfish**, **FastAPI**, and **React + Vite**. Review your games with real-time WebSocket evaluation streaming, move classifications, accuracy scores, an interactive evaluation graph, and direct game import from Chess.com and Lichess.

> *Note: ScanChess is an independent open-source project and is not affiliated with Chess.com or Lichess.*

---

## Features

- **Real-Time Stockfish Analysis (`WS /ws/analyze`)**
  - Streams per-ply evaluations over WebSockets so the UI stays responsive while analyzing.
  - Supports configurable search depth and MultiPV lines for deeper exploration (`POST /api/analyze/fen`).
- **Move Classifications & Accuracy**
  - Labels moves as **Book**, **Forced**, **Brilliant (`!!`)**, **Great (`!`)**, **Best (`★`)**, **Excellent**, **Good**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`×`)**, and **Blunder (`??`)**.
  - Calculates Win%, Accuracy%, clamped **ACPL** (Average Centipawn Loss), and an approximate Stockfish-driven game rating estimate.
- **Interactive Review Board**
  - Evaluation bar synced smoothly to the active move.
  - Best-move arrows, last-move highlights, classification badges anchored directly on destination squares, and Web Audio sound effects.
  - **Retry Mode** lets you rewind a mistake or blunder and find a better move with instant engine feedback.
- **Evaluation Graph & Coach Commentary**
  - Clickable advantage chart across the entire game to jump directly to any ply.
  - Dynamic coaching explanations and a **Key Moments** stepper.
- **Direct Game Import**
  - Import standard games by **PGN / FEN** paste.
  - Fetch recent games directly by username from **Chess.com** and **Lichess** via the FastAPI backend proxy.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Python, FastAPI, Uvicorn, WebSockets, `python-chess`, `httpx` |
| **Engine** | Native Stockfish binary (UCI protocol, CPU) |
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, `chess.js`, `react-chessboard` v5, Recharts, Lucide Icons |

---

## Project Structure

```text
ScanChess/
├── backend/                  # FastAPI + Stockfish UCI server
│   ├── engine/
│   │   └── stockfish.exe     # Place downloaded Stockfish binary here (gitignored)
│   ├── analyzer.py           # Stockfish wrapper, Win%, Accuracy%, ACPL & classification logic
│   ├── importer.py           # Chess.com & Lichess public API proxy
│   ├── main.py               # FastAPI app, REST & WebSocket routes
│   └── requirements.txt
├── frontend/                 # React + Vite + TypeScript client
│   ├── src/
│   │   ├── config.ts         # Backend API & WebSocket URLs
│   │   ├── hooks/            # WebSocket streaming hook
│   │   └── ...
│   └── package.json
├── .gitignore
└── README.md
```

*(Adjust folder names above if your local backend/frontend directories are named differently.)*

---

## Getting Started

### Prerequisites

- **Python 3.10+**
- **Node.js 18+** & `npm`
- **Stockfish** pre-compiled binary from [stockfishchess.org/download](https://stockfishchess.org/download/) (the **AVX2** build is recommended for most modern 64-bit CPUs)

### 1. Place the Stockfish Binary

Download and extract Stockfish, rename the executable to `stockfish.exe` (or `stockfish` on Linux/macOS), and place it inside:

```text
backend/engine/stockfish.exe
```

> Binaries and `engine/` are listed in `.gitignore` so Stockfish is never committed to Git.

### 2. Start the Backend (FastAPI)

Open a terminal inside your backend directory:

```bash
# Optional: create & activate a virtual environment
python -m venv venv
# Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# Linux/macOS:
# source venv/bin/activate

# Install dependencies
pip install fastapi uvicorn python-chess websockets httpx

# Start the server
uvicorn main:app --reload
```

If `uvicorn` is not on your `PATH`, run:

```bash
python -m uvicorn main:app --reload
```

- API runs at: `http://127.0.0.1:8000`
- Interactive docs: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/api/health`

### 3. Start the Frontend (Vite)

Open a second terminal inside your frontend directory:

```bash
npm install
npm run dev
```

- App runs at: `http://localhost:5173`

---

## Environment Variables

### Backend

| Variable | Default | Description |
| --- | --- | --- |
| `STOCKFISH_PATH` | `./engine/stockfish.exe` | Path to the Stockfish executable |
| `STOCKFISH_THREADS` | `6` | CPU threads allocated to Stockfish (best matched to physical P-cores) |
| `STOCKFISH_HASH` | `512` | Hash table size in MB |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated CORS origins |

### Frontend

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | Base URL for FastAPI REST endpoints |
| `VITE_WS_BASE_URL` | `ws://127.0.0.1:8000` | Base URL for WebSocket analysis stream |

---

## API Overview

- `GET /api/health` — Checks whether the backend is running and the Stockfish binary is found.
- `WS /ws/analyze` — Streams per-ply evaluations, classifications, top engine lines, and a final game summary for a submitted PGN.
- `POST /api/analyze/fen` — Evaluates a single FEN position on demand (used for live exploration and Retry feedback).
- `GET /api/games/chesscom/{username}?limit=20` — Fetches recent standard games from Chess.com.
- `GET /api/games/lichess/{username}?limit=20` — Fetches recent standard games from Lichess.

---

## Performance Tips

- **CPU Only:** Stockfish uses your CPU (not your GPU). On laptops, keep the charger plugged in and use **Balance** or **Performance** power mode for consistent speeds.
- **Threads & Hash:** Match `STOCKFISH_THREADS` roughly to your physical Performance cores (e.g., `6` on an i7-13650HX) rather than all logical threads.
- **Faster Full-Game Scans:** Use `multipv=1` with a hybrid depth/time limit (e.g., `depth=14, time=0.2s`) during full-game reviews, and run `multipv=3` only when inspecting a specific position.

---

## Notes on Game Rating Estimates

Stockfish only outputs position evaluations and best moves—it does not compute Elo ratings natively. Any **Est. Game Rating** shown in ScanChess is an unofficial heuristic derived from clamped Stockfish ACPL (and optionally anchored to PGN `WhiteElo` / `BlackElo` headers), not Chess.com's proprietary formula.

---

## License

MIT License — feel free to use, modify, and build on ScanChess.