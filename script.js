const app = {
    game: null, network: null, mode: 'single', selectedChipValue: 100,
    players: {}, dealerEarnings: 0, gameStarted: false, spinCount: 0,
    betLog: [], spinHistory: [],
    canvas: null, ctx: null, wheelRotation: 0,

    init() {
        this.game = new RouletteGame(
            (b) => this.onBalanceChange(b),
            (m, t) => this.showToast(m, t)
        );
        this.cacheDOM();
        this.initCanvas();
        this.bindEvents();
        this.renderBettingBoard();
        this.drawWheel();
        this.setupWarnings();
        window.addEventListener('resize', () => { this.initCanvas(); this.drawWheel(); });
    },

    setupWarnings() {
        // Reload warning
        window.onbeforeunload = () => {
            if (this.gameStarted) return 'You have an active game. Are you sure you want to leave?';
        };
        // Back button warning
        if (window.history && window.history.pushState) {
            window.history.pushState('forward', null, './');
            window.onpopstate = () => {
                if (this.gameStarted) {
                    if (!confirm('You have an active game. Leave?')) {
                        window.history.pushState('forward', null, './');
                    } else {
                        window.onbeforeunload = null;
                        location.reload();
                    }
                }
            };
        }
    },

    cacheDOM() {
        this.dom = {
            views: { lobby: document.getElementById('lobby-view'), game: document.getElementById('game-view') },
            buttons: {
                single: document.getElementById('btn-single-player'), create: document.getElementById('btn-create-game'),
                join: document.getElementById('btn-join-game'), home: document.getElementById('btn-home'),
                spin: document.getElementById('btn-spin'), clear: document.getElementById('btn-clear-bets'),
                undo: document.getElementById('btn-undo'), copy: document.getElementById('btn-copy-id'),
                dealerSpin: document.getElementById('btn-dealer-spin')
            },
            inputs: { joinCode: document.getElementById('join-code-input'), username: document.getElementById('username-input') },
            display: {
                balance: document.getElementById('balance-display'), balanceArea: document.getElementById('balance-area'),
                board: document.getElementById('betting-board'), status: document.getElementById('status-text'),
                statusBar: document.getElementById('game-status-bar'), toast: document.getElementById('toast-container'),
                roomInfo: document.getElementById('room-info'), gameId: document.getElementById('display-game-id'),
                playerBettingArea: document.getElementById('player-betting-area'), playerControls: document.getElementById('player-controls'),
                dealerDashboard: document.getElementById('dealer-dashboard'), betLog: document.getElementById('bet-log'),
                playerList: document.getElementById('player-list'), spinHistory: document.getElementById('spin-history'),
                statEarnings: document.getElementById('stat-earnings'), statPlayers: document.getElementById('stat-players'),
                statSpins: document.getElementById('stat-spins'), totalBetsCount: document.getElementById('total-bets-count')
            },
            chips: document.querySelectorAll('.chip')
        };
        this.canvas = document.getElementById('roulette-canvas');
        this.ctx = this.canvas.getContext('2d');
    },

    initCanvas() {
        if (!this.canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.getBoundingClientRect();
        this.canvas.width = rect.width * dpr; this.canvas.height = rect.height * dpr;
        this.ctx.scale(dpr, dpr);
        this.canvasSize = { width: rect.width, height: rect.height };
    },

    drawWheel() {
        if (!this.canvasSize) return;
        const { width, height } = this.canvasSize;
        const ctx = this.ctx, cx = width / 2, cy = height / 2, r = (Math.min(width, height) / 2) - 8;
        ctx.clearRect(0, 0, width, height); ctx.save(); ctx.translate(cx, cy);
        ctx.rotate(this.wheelRotation * Math.PI / 180);
        const nums = this.game.wheelNumbers, slice = (2 * Math.PI) / nums.length;
        ctx.beginPath(); ctx.arc(0, 0, r + 4, 0, 2 * Math.PI); ctx.fillStyle = '#b8860b'; ctx.fill();
        ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); ctx.fillStyle = '#111'; ctx.fill();
        nums.forEach((n, i) => {
            const a = i * slice, c = this.game.getColor(n);
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r - 3, a, a + slice);
            ctx.fillStyle = c === 'red' ? '#c0392b' : c === 'black' ? '#2c3e50' : '#27ae60';
            ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 0.5; ctx.stroke();
            ctx.save(); ctx.rotate(a + slice / 2); ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
            ctx.font = 'bold 11px Outfit'; ctx.fillText(n, r - 10, 4); ctx.restore();
        });
        ctx.beginPath(); ctx.arc(0, 0, 20, 0, 2 * Math.PI); ctx.fillStyle = '#daa520'; ctx.fill();
        ctx.restore();
    },

    bindEvents() {
        this.dom.buttons.single.addEventListener('click', () => this.startSinglePlayer());
        this.dom.buttons.create.addEventListener('click', () => this.startHost());
        this.dom.buttons.join.addEventListener('click', () => {
            const c = this.dom.inputs.joinCode.value.trim().toUpperCase();
            if (c) this.startClient(c); else this.showToast('Enter Game ID', 'error');
        });
        this.dom.buttons.home.addEventListener('click', () => { if (!this.gameStarted || confirm('Leave?')) location.reload(); });
        this.dom.buttons.spin.addEventListener('click', () => this.handleSpin());
        this.dom.buttons.dealerSpin.addEventListener('click', () => this.handleSpin());
        this.dom.buttons.clear.addEventListener('click', () => {
            this.game.clearBets(); if (this.mode === 'client') this.network.sendToHost('BET_CLEAR', {});
            document.querySelectorAll('.mini-chip').forEach(c => c.remove());
        });
        this.dom.buttons.undo.addEventListener('click', () => this.handleUndo());
        this.dom.buttons.copy.addEventListener('click', () => {
            navigator.clipboard.writeText(this.dom.display.gameId.textContent)
                .then(() => this.showToast('Copied!', 'success')).catch(() => this.showToast('Failed', 'error'));
        });
        this.dom.chips.forEach(chip => chip.addEventListener('click', (e) => {
            document.querySelectorAll('.chip').forEach(c => c.classList.remove('selected'));
            e.currentTarget.classList.add('selected');
            this.selectedChipValue = parseInt(e.currentTarget.dataset.value);
        }));
    },

    getUsername() { return this.dom.inputs.username.value.trim(); },

    showRulesPopup() {
        const o = document.createElement('div'); o.className = 'modal-overlay';
        o.innerHTML = `<div class="modal-content"><h2>🎰 Rules</h2><ul>
            <li><strong>Number:</strong> 3x payout</li>
            <li><strong>Red/Black:</strong> 2x payout</li>
            <li><strong>Odd/Even:</strong> 2x payout</li>
            <li><strong>1-18/19-36:</strong> 2x payout</li>
            </ul><p style="color:#888;font-size:0.8rem;margin-top:10px;">Example: Bet ₹100 on #7 → Win ₹300</p>
            <button class="btn btn-primary" id="close-rules">Got it!</button></div>`;
        document.body.appendChild(o);
        document.getElementById('close-rules').addEventListener('click', () => o.remove());
        o.addEventListener('click', (e) => { if (e.target === o) o.remove(); });
    },

    startSinglePlayer() {
        this.mode = 'single'; this.gameStarted = true; this.switchView('game');
        this.dom.display.roomInfo.style.display = 'none';
        this.dom.display.dealerDashboard.classList.add('hidden');
        this.dom.display.playerBettingArea.classList.remove('hidden');
        this.dom.display.playerControls.classList.remove('hidden');
        this.showRulesPopup();
    },

    startHost() {
        const name = this.getUsername();
        if (!name) { this.showToast('Enter name!', 'error'); return; }
        this.mode = 'host'; this.gameStarted = true; this.dealerEarnings = 0;
        this.hostName = name;
        this.showToast('Creating game...', 'info');
        this.dom.display.status.textContent = '⏳ Creating game...';
        this.switchView('game');

        this.network = new NetworkManager({
            onReady: (id) => {
                this.dom.display.gameId.textContent = id;
                this.dom.display.roomInfo.style.display = 'flex';
                this.dom.display.dealerDashboard.classList.remove('hidden');
                this.dom.display.playerBettingArea.classList.add('hidden');
                this.dom.display.playerControls.classList.add('hidden');
                this.dom.display.balanceArea.style.display = 'none';
                this.dom.display.status.textContent = 'Waiting for players...';
                this.showToast('Game Created!', 'success');
                this.updateDealerStats();
                this.saveHostState();
            },
            onError: (err) => {
                this.showToast(err.message || 'Failed to create game', 'error');
                this.dom.display.status.textContent = '❌ ' + (err.message || 'Failed');
            },
            onDisconnect: () => {
                this.dom.display.status.textContent = '⚠️ Reconnecting...';
                this.showToast('Reconnecting...', 'info');
            },
            onPeerConnect: (peerId, isReconnect) => {
                if (isReconnect && this.players[peerId]) {
                    // Player reconnected - send their saved state
                    this.showToast(`${this.players[peerId].name} reconnected!`, 'success');
                    this.network.sendTo(peerId, 'SYNC_STATE', { balance: this.players[peerId].balance });
                } else {
                    this.showToast('Player connecting...', 'info');
                }
            },
            onPeerDisconnect: (peerId) => {
                const player = this.players[peerId];
                if (player) {
                    this.showToast(`${player.name} disconnected (may reconnect)`, 'info');
                    // Don't delete - they might reconnect
                    // Mark as disconnected instead
                    player.disconnected = true;
                    this.renderPlayerList();
                }
            },
            onData: (d, p) => this.handleHostData(d, p)
        });
        this.network.initHost();
    },

    saveHostState() {
        const state = { players: this.players, dealerEarnings: this.dealerEarnings, spinHistory: this.spinHistory };
        sessionStorage.setItem('taraHostState', JSON.stringify(state));
    },

    loadHostState() {
        const saved = sessionStorage.getItem('taraHostState');
        if (saved) {
            const state = JSON.parse(saved);
            this.players = state.players || {};
            this.dealerEarnings = state.dealerEarnings || 0;
            this.spinHistory = state.spinHistory || [];
        }
    },

    startClient(hostId) {
        const name = this.getUsername();
        if (!name) { this.showToast('Enter name!', 'error'); return; }
        this.mode = 'client'; this.gameStarted = true;
        this.clientName = name;
        this.switchView('game');
        this.dom.display.status.textContent = '⏳ Connecting...';
        this.dom.display.dealerDashboard.classList.add('hidden');
        this.dom.display.playerBettingArea.classList.remove('hidden');
        this.dom.display.playerControls.classList.remove('hidden');
        this.dom.buttons.spin.style.display = 'none';
        this.dom.display.roomInfo.style.display = 'flex';
        this.dom.display.gameId.textContent = hostId;

        this.network = new NetworkManager({
            onError: (err) => {
                this.showToast(err.message || 'Connection failed!', 'error');
                this.dom.display.status.textContent = '❌ ' + (err.message || 'Failed');
            },
            onRetry: (count, max) => {
                this.dom.display.status.textContent = `⏳ Retrying (${count}/${max})...`;
            },
            onDisconnect: () => {
                this.dom.display.status.textContent = '⚠️ Reconnecting...';
                this.showToast('Disconnected, reconnecting...', 'info');
            },
            onHostDisconnect: () => {
                this.dom.display.status.textContent = '⚠️ Dealer disconnected, waiting...';
                this.showToast('Dealer disconnected, waiting for reconnect...', 'info');
            },
            onConnect: () => {
                this.showToast('Connected!', 'success');
                this.network.sendToHost('JOIN_REQUEST', { name, rejoin: !!sessionStorage.getItem('taraClientBalance') });
                this.dom.display.status.textContent = 'Waiting for dealer...';
                this.showRulesPopup();
            },
            onData: (d) => this.handleClientData(d)
        });
        this.network.initClient(hostId);
    },

    switchView(v) {
        this.dom.views.lobby.classList.remove('active'); this.dom.views.lobby.classList.add('hidden');
        this.dom.views.game.classList.remove('active'); this.dom.views.game.classList.add('hidden');
        this.dom.views[v].classList.remove('hidden');
        setTimeout(() => { this.dom.views[v].classList.add('active'); this.initCanvas(); this.drawWheel(); }, 50);
    },

    handleHostData(d, peerId) {
        if (d.type === 'JOIN_REQUEST') {
            const existingPlayer = this.players[peerId];
            if (existingPlayer && existingPlayer.disconnected) {
                // Player reconnecting - restore their state
                existingPlayer.disconnected = false;
                this.network.sendTo(peerId, 'SYNC_STATE', { balance: existingPlayer.balance });
                this.showToast(`${existingPlayer.name} reconnected!`, 'success');
            } else if (existingPlayer) {
                // Already connected, just sync
                this.network.sendTo(peerId, 'SYNC_STATE', { balance: existingPlayer.balance });
            } else {
                // New player
                this.players[peerId] = { balance: 0, name: d.payload.name || 'Player', bets: [], disconnected: false };
                this.network.sendTo(peerId, 'SYNC_STATE', { balance: 0 });
                this.showToast(`${this.players[peerId].name} joined!`, 'success');
            }
            this.renderPlayerList(); this.updateDealerStats();
            this.saveHostState();
        } else if (d.type === 'BET_PLACED') {
            const { bet, amount } = d.payload, p = this.players[peerId];
            if (p && p.balance >= amount) {
                p.balance -= amount; p.bets.push(bet);
                this.addBetLog(p.name, bet, amount);
                this.renderPlayerList(); this.updateDealerStats();
            }
        } else if (d.type === 'BET_UNDO') {
            const p = this.players[peerId];
            if (p && p.bets.length) {
                const b = p.bets.pop(); p.balance += b.amount;
                // Remove last bet from this player in log
                const idx = this.betLog.findIndex(l => l.name === p.name);
                if (idx !== -1) this.betLog.splice(idx, 1);
                this.renderBetLog(); this.renderPlayerList();
            }
        } else if (d.type === 'BET_CLEAR') {
            const p = this.players[peerId];
            if (p && p.bets) {
                p.bets.forEach(b => p.balance += b.amount); p.bets = [];
                // Remove all bets from this player in log
                this.betLog = this.betLog.filter(l => l.name !== p.name);
                this.renderBetLog(); this.renderPlayerList();
            }
        }
    },

    handleClientData(d) {
        if (d.type === 'SYNC_STATE') { this.game.setBalance(d.payload.balance); sessionStorage.setItem('taraClientBalance', d.payload.balance); this.dom.display.status.textContent = 'Place your bets...'; }
        else if (d.type === 'SPIN_RESULT') this.animateSpinClient(d.payload.result, d.payload.finalRot, d.payload.playerWon, d.payload.playerWinnings);
        else if (d.type === 'BALANCE_UPDATE') { this.game.setBalance(d.payload.balance); this.showToast('Balance updated', 'info'); }
    },

    addBetLog(name, bet, amount) {
        this.betLog.unshift({ name, bet, amount, time: new Date().toLocaleTimeString() });
        if (this.betLog.length > 50) this.betLog.pop();
        this.renderBetLog();
    },

    renderBetLog() {
        const el = this.dom.display.betLog;
        if (!this.betLog.length) { el.innerHTML = '<div class="empty-state">No bets yet</div>'; return; }
        let total = 0;
        el.innerHTML = this.betLog.map(b => {
            total++;
            const betDesc = b.bet.type === 'number' ? `#${b.bet.value}` : b.bet.value.toUpperCase();
            return `<div class="bet-log-item"><span class="player-name">${b.name}</span><span class="bet-info">${betDesc}</span><span class="bet-amount">₹${b.bet.amount}</span></div>`;
        }).join('');
        this.dom.display.totalBetsCount.textContent = total;
    },

    renderPlayerList() {
        const el = this.dom.display.playerList;
        const keys = Object.keys(this.players);
        if (!keys.length) { el.innerHTML = '<div class="empty-state">Waiting for players...</div>'; return; }
        el.innerHTML = keys.map(k => {
            const p = this.players[k];
            return `<div class="player-item"><span class="player-name">${p.name}</span>
                <div><input type="number" value="${p.balance}" id="bal-${k}" style="width:60px;background:#000;color:gold;border:1px solid #444;padding:4px;">
                <button class="btn btn-sm btn-primary" onclick="app.updatePlayerBalance('${k}')" style="padding:2px 6px;">✓</button></div></div>`;
        }).join('');
    },

    renderSpinHistory() {
        const el = this.dom.display.spinHistory;
        if (!this.spinHistory.length) { el.innerHTML = '<div class="empty-state">No spins yet</div>'; return; }
        el.innerHTML = this.spinHistory.slice(0, 10).map(h => {
            const cls = h.dealerWon ? 'win' : 'loss';
            return `<div class="history-item ${cls}"><div class="result-num ${h.color}">${h.num}</div>
                <span>${h.dealerWon ? '+' : '-'}₹${Math.abs(h.dealerChange)}</span></div>`;
        }).join('');
    },

    updateDealerStats() {
        this.dom.display.statEarnings.textContent = '₹' + this.dealerEarnings;
        this.dom.display.statPlayers.textContent = Object.keys(this.players).length;
        this.dom.display.statSpins.textContent = this.spinCount;
    },

    updatePlayerBalance(k) {
        const v = parseInt(document.getElementById(`bal-${k}`).value);
        if (!isNaN(v) && this.players[k]) {
            this.players[k].balance = v;
            this.network.sendTo(k, 'BALANCE_UPDATE', { balance: v });
            this.showToast('Updated', 'success');
        }
    },

    onBalanceChange(b) { this.dom.display.balance.innerText = b; },

    handleBetClick(type, value, el) {
        const amt = this.selectedChipValue;
        let ok = false;
        if (this.mode === 'client') {
            if (this.game.placeBet(type, value, amt)) { ok = true; this.network.sendToHost('BET_PLACED', { bet: { type, value, amount: amt }, amount: amt }); }
        } else ok = this.game.placeBet(type, value, amt);
        if (ok) this.visualizeChip(el, amt);
    },

    handleUndo() {
        const b = this.game.undoLastBet();
        if (b) {
            const chips = document.querySelectorAll('.mini-chip');
            if (chips.length) chips[chips.length - 1].remove();
            if (this.mode === 'client') this.network.sendToHost('BET_UNDO', {});
            this.showToast('Undone', 'info');
        } else this.showToast('Nothing to undo', 'error');
    },

    visualizeChip(el, amt) {
        const c = document.createElement('div'); c.className = 'mini-chip'; c.textContent = amt;
        c.style.marginLeft = (-9 + Math.random() * 10 - 5) + 'px';
        c.style.marginTop = (-9 + Math.random() * 10 - 5) + 'px';
        el.appendChild(c);
    },

    handleSpin() {
        if (this.mode === 'client') return;
        let hasBets = this.game.currentBets.length > 0;
        if (this.mode === 'host') Object.values(this.players).forEach(p => { if (p.bets && p.bets.length) hasBets = true; });
        if (!hasBets && this.mode === 'single') { this.showToast('Place a bet!', 'error'); return; }

        this.dom.buttons.spin.disabled = true;
        if (this.dom.buttons.dealerSpin) this.dom.buttons.dealerSpin.disabled = true;
        this.dom.display.status.textContent = "Spinning...";

        const result = this.game.spin();
        const slice = 360 / 37, winAngle = result.winningIndex * slice, rounds = 5;
        let nextRot = this.wheelRotation + 360 * rounds + (270 - winAngle - (this.wheelRotation % 360));
        if (nextRot <= this.wheelRotation) nextRot += 360;

        if (this.mode === 'host') this.calculateMultiplayerWins(result, nextRot);
        this.spinCount++;
        this.animateWheelGSAP(nextRot, result);
    },

    calculateMultiplayerWins(result, finalRot) {
        let totalLost = 0, totalPaid = 0;
        Object.keys(this.players).forEach(k => {
            const p = this.players[k];
            if (!p.bets || !p.bets.length) { this.network.sendTo(k, 'SPIN_RESULT', { result, finalRot, playerWon: null, playerWinnings: 0 }); return; }
            let win = 0, bet = 0;
            p.bets.forEach(b => {
                bet += b.amount; let w = false;
                if (b.type === 'number' && b.value === result.winningNumber) w = true;
                else if (b.type === 'color' && b.value === result.winningColor) w = true;
                else if (b.type === 'parity') { if (b.value === 'even' && result.winningNumber && result.winningNumber % 2 === 0) w = true; if (b.value === 'odd' && result.winningNumber % 2 !== 0) w = true; }
                else if (b.type === 'range') { if (b.value === '1-18' && result.winningNumber >= 1 && result.winningNumber <= 18) w = true; if (b.value === '19-36' && result.winningNumber >= 19) w = true; }
                if (w) { const m = b.type === 'number' ? 2 : 1; win += b.amount + b.amount * m; }
            });
            if (win === 0) totalLost += bet; else totalPaid += (win - bet);
            p.balance += win; p.bets = [];
            this.network.sendTo(k, 'SPIN_RESULT', { result, finalRot, playerWon: win > 0, playerWinnings: win });
            this.network.sendTo(k, 'BALANCE_UPDATE', { balance: p.balance });
        });
        this.dealerEarnings += totalLost - totalPaid;
        this.spinHistory.unshift({ num: result.winningNumber, color: result.winningColor, dealerWon: totalLost > totalPaid, dealerChange: totalLost - totalPaid });
        this.betLog = [];
        this.renderBetLog(); this.renderPlayerList(); this.renderSpinHistory(); this.updateDealerStats();
    },

    animateWheelGSAP(target, result) {
        if (!window.gsap) { this.dom.buttons.spin.disabled = false; return; }
        gsap.to(this, {
            wheelRotation: target, duration: 6, ease: "power4.out",
            onUpdate: () => this.drawWheel(),
            onComplete: () => {
                this.dom.buttons.spin.disabled = false;
                if (this.dom.buttons.dealerSpin) this.dom.buttons.dealerSpin.disabled = false;
                let msg = `🎯 ${result.winningNumber} (${result.winningColor.toUpperCase()})`;
                if (this.mode === 'single') {
                    if (result.totalWinnings > 0) { msg += ` — WON ₹${result.totalWinnings}!`; this.showToast(`WON ₹${result.totalWinnings}!`, 'success'); this.dom.display.statusBar.className = 'game-status winner'; }
                    else if (result.totalBetAmount > 0) { msg += ` — Lost ₹${result.totalBetAmount}`; this.showToast(`Lost ₹${result.totalBetAmount}`, 'error'); this.dom.display.statusBar.className = 'game-status loser'; }
                }
                this.dom.display.status.textContent = msg;
                setTimeout(() => { document.querySelectorAll('.mini-chip').forEach(c => c.remove()); this.dom.display.statusBar.className = 'game-status'; }, 4000);
            }
        });
    },

    animateSpinClient(result, finalRot, won, winnings) {
        this.dom.display.status.textContent = "Spinning...";
        gsap.to(this, {
            wheelRotation: finalRot, duration: 6, ease: "power4.out",
            onUpdate: () => this.drawWheel(),
            onComplete: () => {
                let msg = `🎯 ${result.winningNumber}`;
                if (won === true) { msg += ` — WON ₹${winnings}!`; this.showToast(`WON ₹${winnings}!`, 'success'); this.dom.display.statusBar.className = 'game-status winner'; }
                else if (won === false) { msg += ` — Lost`; this.showToast('Lost', 'error'); this.dom.display.statusBar.className = 'game-status loser'; }
                this.dom.display.status.textContent = msg; this.game.currentBets = [];
                setTimeout(() => { document.querySelectorAll('.mini-chip').forEach(c => c.remove()); this.dom.display.statusBar.className = 'game-status'; }, 4000);
            }
        });
    },

    showToast(m, t = 'info') {
        const e = document.createElement('div'); e.className = `toast toast-${t}`; e.textContent = m;
        this.dom.display.toast.appendChild(e); setTimeout(() => e.remove(), 3000);
    },

    renderBettingBoard() {
        const b = this.dom.display.board; b.innerHTML = '';
        this.createBetZone(b, '0', 'number', 0, 'green', '1 / -1');
        const g = document.createElement('div'); g.className = 'numbers-grid'; b.appendChild(g);
        for (let i = 1; i <= 36; i++) this.createBetZone(g, i, 'number', i, this.game.getColor(i));
        const s = document.createElement('div'); s.className = 'side-bets-row'; b.appendChild(s);
        this.createBtn(s, 'RED', 'color', 'red'); this.createBtn(s, 'BLACK', 'color', 'black');
        this.createBtn(s, 'EVEN', 'parity', 'even'); this.createBtn(s, 'ODD', 'parity', 'odd');
        this.createBtn(s, '1-18', 'range', '1-18'); this.createBtn(s, '19-36', 'range', '19-36');
    },
    createBetZone(p, l, t, v, c, gc = '') {
        const e = document.createElement('div'); e.className = `bet-zone zone-${c}`; e.textContent = l;
        if (gc) e.style.gridColumn = gc;
        e.addEventListener('click', () => this.handleBetClick(t, v, e)); p.appendChild(e);
    },
    createBtn(p, l, t, v) {
        const e = document.createElement('button'); e.className = 'bet-btn'; e.textContent = l;
        e.addEventListener('click', () => this.handleBetClick(t, v, e)); p.appendChild(e);
    }
};
window.addEventListener('DOMContentLoaded', () => app.init());
