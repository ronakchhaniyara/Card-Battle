# AGENTS.md

This file provides guidance to WARP (warp.dev) when working with code in this repository.

## Project Overview

Card Battle is a real-time 4-player online card game (a trick-taking trump game called "Sir"). Players form two 2v2 teams and compete to win 7 tricks first. The app uses a Node.js/Socket.IO backend and a React Native/Expo frontend.

## Commands

### Backend (`backend/card-battle-server/`)

```bash
# Install dependencies
npm install

# Start the server (port 5000, host 0.0.0.0)
npm start

# Simulate a full automated 4-player game (server must be running)
npm run simulate

# Connect bots to a running room
npm run join-bots

# Test connection to the server
node scripts/test-connection.js
```

There are no automated tests — the `test` script is a placeholder.

### Frontend (`frontend/`)

```bash
# Install dependencies
npm install

# Start Expo dev server (scan QR code with Expo Go or physical device)
npm start

# Open on specific platform
npm run android
npm run ios
npm run web

# Lint (uses eslint-config-expo)
npm run lint
```

## Architecture

### Backend

The server is entirely Socket.IO-driven — there are no REST endpoints beyond a health-check `GET /`. All game logic happens through events.

**Entry point:** `server.js` creates the HTTP + Socket.IO server, then delegates all game events to `sockets/gameSocket.js`.

**Game logic layer** (`game/`):
- `roomManager.js` — Owns all in-memory room state (`const rooms = {}`). Contains every game operation: `createRoom`, `addPlayer`, `startToss`, `selectSirDeclarer`, `firstDistribution`, `declareSir`, `finalDistribution`, `playCard`, `evaluateRound`. This is the primary file to edit for game rule changes.
- `gameState.js` — Factory for the initial room state object.
- `deck.js` — Creates and shuffles a standard 52-card deck. Each card is `{ suit, rank, value }` where value is 1–13 (2–A).
- `trickLogic.js` — `getWinningCard(roundCards, roundSuit, sirSuit)` implements trump/sir priority: Sir (trump) beats all, otherwise highest card of the lead suit wins.
- `config/constants.js` — `GAME_STATES` enum: `WAITING → TOSS → SIR_SELECTION → DISTRIBUTING → PLAYING → GAME_OVER`.

**Team assignment:** Players alternate teams — join order 0,2 → Team A (captain = first on team), join order 1,3 → Team B.

**Card distribution:** First phase deals 5 cards to each player. After Sir is declared, two more rounds of 4 cards each are dealt (total 13 per player).

### Frontend

**Entry point:** `App.js` shows `IntroSplashScreen` for 5 seconds, then mounts `<GameProvider><AppNavigator /></GameProvider>`.

**State management:** `src/context/GameContext.js` is the central hub — a React Context + `useReducer` that holds all game state. It also owns the navigation ref (used by `navigateTo`). All socket events are handled here via `socketService`.

**Critical pattern in GameContext:** Socket listeners **must be registered before `connect()` is called**. `socketService` queues listeners in `_pendingListeners` and applies them on connect. Breaking this order will cause missed events on room creation/join.

**Socket service:** `src/services/socketService.js` is a singleton class wrapping `socket.io-client`. It handles pending-listener queuing, deduplication, and graceful reconnect. Always use `socketService.emit()` (returns `false` if disconnected) rather than calling `socket.emit` directly.

**Navigation:** `src/navigation/AppNavigator.js` registers all screens as a static stack (Home → Lobby → Toss → SirSelection → Game → Result). Screens **never** conditionally render based on game state in the navigator. Each screen individually calls `navigation.navigate(...)` from a `useEffect` watching `gameState`. Do not change the navigator to be state-conditional — this was a deliberate fix to prevent "fall back to Home" bugs.

**Server URL:** `src/utils/constants.js` auto-detects the host IP from Expo's `hostUri`/`debuggerHost` at runtime. The `FALLBACK_LOCAL_IP` constant (`10.169.37.247`) must be updated if developing on a different machine and auto-detection fails.

**Frontend game states** (`src/utils/constants.js` `GAME_STATES`) differ slightly from backend states — notably `WAITING_FOR_SIR` is frontend-only (set after `sirDeclarerSelected` event, before the sir declaration screen).

### Socket Event Flow

```
Client                          Server
------                          ------
createRoom ──────────────────► roomCreated + roomUpdate
joinRoom ────────────────────► roomJoined + roomUpdate
                                (4th player joins) → tossCallRequest → host only
callToss ────────────────────► tossResult → chooseSirDeclarer (2.5s delay)
selectSirDeclarer ───────────► sirDeclarerSelected + receiveCards (5 cards, firstPhase:true)
declareSir ──────────────────► sirDeclared + receiveCards (8 more cards, firstPhase:false) + gameStart
playCard ────────────────────► handUpdated (to player) + cardPlayed (broadcast)
                                (after 4 cards on table, 2s delay) → roundResult
                                (if score reaches 7) → gameOver
```

### Key Game Rules Encoded

- Players **must follow the lead suit** if they have it (`trickLogic` and `playCard` validation in `roomManager.js`).
- Sir (trump) beats any non-trump card; higher Sir beats lower Sir.
- The Sir declarer always goes first after cards are dealt (`gameStart` sends `firstTurn: room.sirDeclarerId`).
- Round winner leads the next trick.
- First team to 7 tricks wins.
