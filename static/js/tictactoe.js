/**
 * Tic-Tac-Toe mini-game displayed on the right side while audio extraction runs.
 * Supports 2-Player local mode and Bot mode (Easy, Normal, Hard).
 */

const WIN_LINES = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6]
];

export class TicTacToeGame {
    constructor(panelEl) {
        this.panelEl = panelEl;
        this.layoutEl = panelEl ? panelEl.closest(".processing-layout") : null;
        this.cells = Array.from(document.querySelectorAll(".ttt-cell"));
        this.statusEl = document.getElementById("ttt-status");
        this.difficultyRowEl = document.getElementById("ttt-difficulty-row");
        this.modeButtons = Array.from(document.querySelectorAll(".ttt-mode-btn"));
        this.diffButtons = Array.from(document.querySelectorAll(".ttt-diff-btn"));
        this.newRoundBtn = document.getElementById("ttt-new-round-btn");
        this.resetScoreBtn = document.getElementById("ttt-reset-score-btn");

        this.scoreXEl = document.getElementById("ttt-score-x");
        this.scoreDrawEl = document.getElementById("ttt-score-draw");
        this.scoreOEl = document.getElementById("ttt-score-o");
        this.labelOEl = document.getElementById("ttt-label-o");

        this.board = Array(9).fill(null);
        this.currentPlayer = "X";
        this.mode = "bot"; // 'bot' | 'pvp'
        this.difficulty = "normal"; // 'easy' | 'normal' | 'hard'
        this.gameOver = false;
        this.botThinking = false;
        this.botTimeout = null;
        this.scores = { X: 0, O: 0, draw: 0 };

        this.bindEvents();
        this.render();
    }

    bindEvents() {
        this.cells.forEach((cell) => {
            cell.addEventListener("click", () => {
                const idx = parseInt(cell.dataset.index, 10);
                this.handleCellClick(idx);
            });
        });

        this.modeButtons.forEach((btn) => {
            btn.addEventListener("click", () => {
                const nextMode = btn.dataset.mode;
                if (nextMode === this.mode) return;
                this.mode = nextMode;
                this.modeButtons.forEach((b) => b.classList.toggle("active", b.dataset.mode === this.mode));
                if (this.difficultyRowEl) {
                    this.difficultyRowEl.classList.toggle("hidden", this.mode !== "bot");
                }
                if (this.labelOEl) {
                    this.labelOEl.textContent = this.mode === "bot" ? "Bot (O)" : "Player O";
                }
                this.resetScores();
                this.resetBoard();
            });
        });

        this.diffButtons.forEach((btn) => {
            btn.addEventListener("click", () => {
                const nextDiff = btn.dataset.difficulty;
                if (nextDiff === this.difficulty) return;
                this.difficulty = nextDiff;
                this.diffButtons.forEach((b) => b.classList.toggle("active", b.dataset.difficulty === this.difficulty));
                this.resetBoard();
            });
        });

        if (this.newRoundBtn) {
            this.newRoundBtn.addEventListener("click", () => this.resetBoard());
        }
        if (this.resetScoreBtn) {
            this.resetScoreBtn.addEventListener("click", () => {
                this.resetScores();
                this.resetBoard();
            });
        }
    }

    open() {
        if (!this.panelEl) return;
        this.panelEl.classList.remove("hidden");
        if (this.layoutEl) {
            this.layoutEl.classList.add("with-game");
        }
        this.resetScores();
        this.resetBoard();
    }

    close() {
        if (this.botTimeout) {
            clearTimeout(this.botTimeout);
            this.botTimeout = null;
        }
        this.botThinking = false;
        if (this.panelEl) {
            this.panelEl.classList.add("hidden");
        }
        if (this.layoutEl) {
            this.layoutEl.classList.remove("with-game");
        }
    }

    resetScores() {
        this.scores = { X: 0, O: 0, draw: 0 };
        this.updateScoreboard();
    }

    resetBoard() {
        if (this.botTimeout) {
            clearTimeout(this.botTimeout);
            this.botTimeout = null;
        }
        this.board = Array(9).fill(null);
        this.currentPlayer = "X";
        this.gameOver = false;
        this.botThinking = false;
        this.render();
    }

    handleCellClick(index) {
        if (this.gameOver || this.botThinking) return;
        if (this.board[index] !== null) return;
        if (this.mode === "bot" && this.currentPlayer === "O") return;

        this.makeMove(index, this.currentPlayer);

        if (!this.gameOver && this.mode === "bot" && this.currentPlayer === "O") {
            this.botThinking = true;
            this.renderStatus();
            this.botTimeout = setTimeout(() => {
                this.botThinking = false;
                if (this.gameOver) return;
                const botMove = this.chooseBotMove();
                if (botMove !== -1) {
                    this.makeMove(botMove, "O");
                }
            }, 320);
        }
    }

    makeMove(index, player) {
        this.board[index] = player;
        const result = this.checkWinner(this.board);

        if (result) {
            this.gameOver = true;
            if (result.winner === "draw") {
                this.scores.draw += 1;
            } else {
                this.scores[result.winner] += 1;
            }
            this.updateScoreboard();
            this.render(result.line);
            return;
        }

        this.currentPlayer = player === "X" ? "O" : "X";
        this.render();
    }

    checkWinner(board) {
        for (const line of WIN_LINES) {
            const [a, b, c] = line;
            if (board[a] && board[a] === board[b] && board[a] === board[c]) {
                return { winner: board[a], line };
            }
        }
        if (board.every((cell) => cell !== null)) {
            return { winner: "draw", line: null };
        }
        return null;
    }

    getEmptyIndices(board) {
        const empty = [];
        for (let i = 0; i < board.length; i++) {
            if (board[i] === null) empty.push(i);
        }
        return empty;
    }

    findWinningMove(board, player) {
        for (const idx of this.getEmptyIndices(board)) {
            const copy = board.slice();
            copy[idx] = player;
            const res = this.checkWinner(copy);
            if (res && res.winner === player) {
                return idx;
            }
        }
        return -1;
    }

    chooseBotMove() {
        const empty = this.getEmptyIndices(this.board);
        if (empty.length === 0) return -1;

        if (this.difficulty === "easy") {
            return empty[Math.floor(Math.random() * empty.length)];
        }

        if (this.difficulty === "normal") {
            // Take immediate win if available
            const winMove = this.findWinningMove(this.board, "O");
            if (winMove !== -1 && Math.random() < 0.85) return winMove;

            // Block player win most of the time
            const blockMove = this.findWinningMove(this.board, "X");
            if (blockMove !== -1 && Math.random() < 0.7) return blockMove;

            // Otherwise 50% best move / 50% random
            if (Math.random() < 0.5) {
                return this.minimaxBestMove(this.board);
            }
            return empty[Math.floor(Math.random() * empty.length)];
        }

        // Hard: unbeatable minimax
        return this.minimaxBestMove(this.board);
    }

    minimaxBestMove(board) {
        let bestScore = -Infinity;
        let bestMove = -1;
        for (const idx of this.getEmptyIndices(board)) {
            board[idx] = "O";
            const score = this.minimax(board, 0, false);
            board[idx] = null;
            if (score > bestScore) {
                bestScore = score;
                bestMove = idx;
            }
        }
        return bestMove;
    }

    minimax(board, depth, isMaximizing) {
        const res = this.checkWinner(board);
        if (res) {
            if (res.winner === "O") return 10 - depth;
            if (res.winner === "X") return depth - 10;
            return 0;
        }

        if (isMaximizing) {
            let best = -Infinity;
            for (const idx of this.getEmptyIndices(board)) {
                board[idx] = "O";
                best = Math.max(best, this.minimax(board, depth + 1, false));
                board[idx] = null;
            }
            return best;
        } else {
            let best = Infinity;
            for (const idx of this.getEmptyIndices(board)) {
                board[idx] = "X";
                best = Math.min(best, this.minimax(board, depth + 1, true));
                board[idx] = null;
            }
            return best;
        }
    }

    updateScoreboard() {
        if (this.scoreXEl) this.scoreXEl.textContent = String(this.scores.X);
        if (this.scoreDrawEl) this.scoreDrawEl.textContent = String(this.scores.draw);
        if (this.scoreOEl) this.scoreOEl.textContent = String(this.scores.O);
    }

    renderStatus(winLine = null) {
        if (!this.statusEl) return;

        if (this.gameOver) {
            if (winLine) {
                const winner = this.board[winLine[0]];
                if (this.mode === "bot") {
                    this.statusEl.textContent = winner === "X" ? "You Win!" : "Bot Wins!";
                } else {
                    this.statusEl.textContent = `Player ${winner} Wins!`;
                }
                this.statusEl.className = "ttt-status ttt-status-win";
            } else {
                this.statusEl.textContent = "It's a Draw!";
                this.statusEl.className = "ttt-status ttt-status-draw";
            }
            return;
        }

        if (this.botThinking) {
            this.statusEl.textContent = "Bot is thinking...";
            this.statusEl.className = "ttt-status";
            return;
        }

        if (this.mode === "bot") {
            this.statusEl.textContent = this.currentPlayer === "X" ? "Your Turn (X)" : "Bot's Turn (O)";
        } else {
            this.statusEl.textContent = `Player ${this.currentPlayer}'s Turn`;
        }
        this.statusEl.className = "ttt-status";
    }

    render(winLine = null) {
        this.cells.forEach((cell, idx) => {
            const val = this.board[idx];
            cell.textContent = val || "";
            cell.classList.remove("ttt-x", "ttt-o", "ttt-win");
            if (val === "X") cell.classList.add("ttt-x");
            if (val === "O") cell.classList.add("ttt-o");
            if (winLine && winLine.includes(idx)) {
                cell.classList.add("ttt-win");
            }
            cell.disabled = this.gameOver || val !== null;
        });

        this.renderStatus(winLine);
    }
}
