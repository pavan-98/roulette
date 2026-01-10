class RouletteGame {
    constructor(updateBalanceCallback, toastCallback) {
        this.balance = 1000;
        this.currentBets = [];
        this.updateBalanceCallback = updateBalanceCallback;
        this.toastCallback = toastCallback;
        this.wheelNumbers = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
    }

    setBalance(amount) {
        this.balance = amount;
        this.updateBalanceCallback(this.balance);
    }

    placeBet(type, value, amount) {
        if (this.balance < amount) {
            this.toastCallback('Insufficient Balance!', 'error');
            return false;
        }
        this.balance -= amount;
        const betId = Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        this.currentBets.push({ id: betId, type, value, amount });
        this.updateBalanceCallback(this.balance);
        return betId;
    }

    undoLastBet() {
        if (this.currentBets.length === 0) return null;
        const lastBet = this.currentBets.pop();
        this.balance += lastBet.amount;
        this.updateBalanceCallback(this.balance);
        return lastBet;
    }

    clearBets() {
        this.currentBets.forEach(bet => this.balance += bet.amount);
        this.currentBets = [];
        this.updateBalanceCallback(this.balance);
    }

    spin() {
        const winningIndex = Math.floor(Math.random() * this.wheelNumbers.length);
        const winningNumber = this.wheelNumbers[winningIndex];
        const winningColor = this.getColor(winningNumber);

        let totalWinnings = 0;
        let totalBetAmount = 0;

        this.currentBets.forEach(bet => {
            totalBetAmount += bet.amount;
            let win = false;
            if (bet.type === 'number' && bet.value === winningNumber) win = true;
            else if (bet.type === 'color' && bet.value === winningColor) win = true;
            else if (bet.type === 'parity') {
                if (bet.value === 'even' && winningNumber !== 0 && winningNumber % 2 === 0) win = true;
                if (bet.value === 'odd' && winningNumber !== 0 && winningNumber % 2 !== 0) win = true;
            }
            else if (bet.type === 'range') {
                if (bet.value === '1-18' && winningNumber >= 1 && winningNumber <= 18) win = true;
                if (bet.value === '19-36' && winningNumber >= 19 && winningNumber <= 36) win = true;
            }

            if (win) {
                // NEW PAYOUTS: 3x for numbers only, 2x for all others
                let multiplier = 1; // 2x total (1x profit + original)
                if (bet.type === 'number') multiplier = 2; // 3x total (2x profit + original)
                totalWinnings += bet.amount + (bet.amount * multiplier);
            }
        });

        this.balance += totalWinnings;
        this.updateBalanceCallback(this.balance);
        this.currentBets = [];

        return { winningNumber, winningColor, winningIndex, totalWinnings, totalBetAmount };
    }

    getColor(number) {
        if (number === 0) return 'green';
        const redNumbers = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
        return redNumbers.includes(number) ? 'red' : 'black';
    }
}
