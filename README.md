# 🎰 Tara Roulette

A **mobile-first, multiplayer roulette game** built with vanilla HTML, CSS, and JavaScript. Play with friends using peer-to-peer connections - no server required!

![Roulette Preview](https://res.cloudinary.com/kalispel/image/upload/f_auto,q_auto/v1714690433/Craft%20Images/Roulette_header_2750x1600_jsg1ap.jpg)

## ✨ Features

- **🎮 Single Player Mode** - Practice mode with virtual balance
- **👥 Multiplayer Mode** - Host a private game for up to 10 players
- **🎯 Dealer Dashboard** - Real-time bet tracking, player management, and spin history
- **📱 Mobile-First** - Optimized for touch devices
- **🔗 P2P Connection** - No backend server needed, uses WebRTC via PeerJS
- **🎨 Smooth Animations** - Canvas-rendered wheel with GSAP physics animations
- **⚡ Instant Setup** - Just share a 6-character Game ID to invite friends

## 🛠️ Tech Stack

| Technology | Purpose |
|------------|---------|
| **HTML5 Canvas** | Roulette wheel rendering |
| **CSS3** | Mobile-first responsive design |
| **JavaScript (ES6+)** | Game logic and UI |
| **PeerJS** | WebRTC peer-to-peer connections |
| **GSAP** | Smooth spin animations |

## 📁 Project Structure

```
roulette/
├── index.html      # Main HTML with game structure
├── style.css       # All styling (mobile-first)
├── script.js       # Main app logic, UI, multiplayer handling
├── game.js         # Core roulette game logic (bets, spins, payouts)
├── network.js      # PeerJS network manager (host/client)
└── README.md       # This file
```

## 🎲 Game Rules

| Bet Type | Payout |
|----------|--------|
| Single Number (0-36) | **3x** |
| Red / Black | **2x** |
| Odd / Even | **2x** |
| 1-18 / 19-36 | **2x** |

## 🚀 Getting Started

### Option 1: Static Hosting
Simply serve the files using any static file server:

```bash
# Using Python
python -m http.server 8000

# Using Node.js
npx serve .

# Using PHP
php -S localhost:8000
```

Then open `http://localhost:8000` in your browser.

### Option 2: Deploy to Vercel/Netlify
Just push to GitHub and connect to Vercel or Netlify - it works out of the box!

## 🎮 How to Play

### Single Player
1. Enter your name (optional)
2. Click "Single Player"
3. Select chip value (10, 50, 100, or 500)
4. Tap numbers or bet areas to place bets
5. Click "SPIN" to spin the wheel!

### Multiplayer (As Dealer)
1. Enter your name
2. Click "Create Private Game (Dealer)"
3. Share the 6-character Game ID with friends
4. Monitor bets in real-time on your dashboard
5. Click "SPIN" when players are ready

### Multiplayer (As Player)
1. Enter your name
2. Enter the Game ID shared by the dealer
3. Click "Join"
4. Place bets and wait for the dealer to spin!

## 🔧 Architecture

```
┌─────────────┐         WebRTC (PeerJS)         ┌─────────────┐
│   DEALER    │◄──────────────────────────────►│   PLAYER    │
│   (Host)    │         Peer-to-Peer           │  (Client)   │
│             │                                 │             │
│ - Dashboard │                                 │ - Betting   │
│ - Spin Ctrl │                                 │ - Balance   │
│ - Players   │                                 │ - Results   │
└─────────────┘                                 └─────────────┘
```

### Message Types
| Message | Direction | Description |
|---------|-----------|-------------|
| `JOIN_REQUEST` | Client → Host | Player wants to join |
| `SYNC_STATE` | Host → Client | Send initial balance |
| `BET_PLACED` | Client → Host | Player placed a bet |
| `BET_UNDO` | Client → Host | Player undid last bet |
| `BET_CLEAR` | Client → Host | Player cleared all bets |
| `SPIN_RESULT` | Host → Client | Wheel result + winnings |
| `BALANCE_UPDATE` | Host → Client | Updated player balance |

## 🤝 Contributing

Contributions are welcome! Feel free to:
- Report bugs
- Suggest new features
- Submit pull requests

## 📄 License

MIT License - feel free to use this for personal or commercial projects.

---

Made with ❤️ for fun casino nights with friends!
