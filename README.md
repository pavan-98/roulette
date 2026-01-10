# 🎰 Tara Roulette

A **mobile-first, multiplayer roulette game** built with vanilla HTML, CSS, and JavaScript. Play with friends using peer-to-peer connections - no server required!

![Roulette Preview](https://res.cloudinary.com/kalispel/image/upload/f_auto,q_auto/v1714690433/Craft%20Images/Roulette_header_2750x1600_jsg1ap.jpg)

## ✨ Features

- **🎮 Single Player Mode** - Practice mode with ₹1000 starting balance
- **👥 Multiplayer Mode** - Host a private game for up to 10 players
- **🎯 Dealer Dashboard** - Real-time bet tracking, player management, spin history
- **💰 Dealer-Controlled Economy** - Players start with ₹0, dealer sets their balance
- **📱 Mobile-First** - Optimized for touch devices
- **🔗 Reliable P2P** - WebRTC with STUN/TURN servers for better connectivity
- **🎨 Smooth Animations** - Canvas-rendered wheel with GSAP physics
- **⚡ Instant Setup** - Just share a 6-character Game ID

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
├── index.html      # Main HTML with OG meta tags
├── style.css       # All styling (mobile-first)
├── script.js       # Main app logic, UI, multiplayer
├── game.js         # Core roulette logic (bets, spins, payouts)
├── network.js      # PeerJS with TURN servers & retries
└── README.md       # This file
```

## 🎲 Game Rules

| Bet Type | Payout |
|----------|--------|
| Single Number (0-36) | **3x** (bet ₹100, win ₹300) |
| Red / Black | **2x** (bet ₹100, win ₹200) |
| Odd / Even | **2x** |
| 1-18 / 19-36 | **2x** |

## 🌐 Network Features

- **Multiple STUN Servers** - Google & Twilio for redundancy
- **TURN Servers** - OpenRelay for NAT traversal across networks
- **Auto-Retry** - Up to 3 connection attempts
- **Auto-Reconnect** - Handles temporary disconnects
- **Connection Timeout** - 10-12 second timeouts with retry

## 🚀 Getting Started

### Option 1: Static Hosting
```bash
# Using Python
python -m http.server 8000

# Using Node.js
npx serve .
```

### Option 2: Deploy to Vercel/Netlify
Push to GitHub and connect - works out of the box!

## 🎮 How to Play

### Single Player
1. Click "Single Player" (name optional)
2. Select chip value (10, 50, 100, 500)
3. Tap numbers or bet areas
4. Click "SPIN"

### Multiplayer - Dealer
1. Enter your name
2. Click "Create Private Game"
3. Share the 6-character Game ID
4. **Set player balances** (they start at ₹0)
5. Monitor bets in real-time
6. Click "SPIN" when ready

### Multiplayer - Player
1. Enter your name
2. Enter Game ID from dealer
3. Click "Join"
4. Wait for dealer to set your balance
5. Place bets and wait for spin!

## 🔧 Architecture

```
┌─────────────┐         WebRTC (PeerJS)         ┌─────────────┐
│   DEALER    │◄──────────────────────────────►│   PLAYER    │
│   (Host)    │         Peer-to-Peer           │  (Client)   │
│             │      with TURN servers          │             │
│ - Dashboard │                                 │ - Betting   │
│ - Set $$$   │                                 │ - Starts ₹0 │
│ - Spin Ctrl │                                 │ - Results   │
└─────────────┘                                 └─────────────┘
```

### Message Types
| Message | Direction | Description |
|---------|-----------|-------------|
| `JOIN_REQUEST` | Client → Host | Player wants to join |
| `SYNC_STATE` | Host → Client | Send initial balance (₹0) |
| `BET_PLACED` | Client → Host | Player placed a bet |
| `BET_UNDO` | Client → Host | Player undid last bet |
| `BET_CLEAR` | Client → Host | Player cleared all bets |
| `SPIN_RESULT` | Host → Client | Wheel result + winnings |
| `BALANCE_UPDATE` | Host → Client | Dealer updated balance |

## 🤝 Contributing

Contributions welcome! Feel free to:
- Report bugs
- Suggest features
- Submit pull requests

## 📄 License

MIT License - use freely for personal or commercial projects.

---

Made with ❤️ for fun casino nights with friends!
