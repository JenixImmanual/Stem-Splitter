import { Api } from "./api.js";
import { AudioEngine } from "./audioEngine.js";
import { TicTacToeGame } from "./tictactoe.js";

// Initialize audioEngine
const audioEngine = new AudioEngine();

// Application State
let currentTaskId = null;
let currentTrackName = "";
let pollInterval = null;
let autoContinueTimer = null;
let ticTacToe = null;

// DOM Elements
const views = {
    welcome: document.getElementById("state-welcome"),
    upload: document.getElementById("state-upload"),
    processing: document.getElementById("state-processing"),
    results: document.getElementById("state-results")
};

const welcomeContinueBtn = document.getElementById("welcome-continue-btn");

// Toast Elements
const toast = document.getElementById("toast");
const toastMessage = document.getElementById("toast-message");

// History Elements
const historyToggleBtn = document.getElementById("history-toggle-btn");
const historyCloseBtn = document.getElementById("history-close-btn");
const historyDrawer = document.getElementById("history-drawer");
const drawerBackdrop = document.getElementById("drawer-backdrop");
const historyList = document.getElementById("history-list");
const historyEmpty = document.getElementById("history-empty");

// Upload Elements
const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const browseBtn = document.getElementById("browse-btn");

// Processing Elements
const processingLoader = document.getElementById("processing-loader");
const processingCompleteIcon = document.getElementById("processing-complete-icon");
const processingTitle = document.getElementById("processing-title");
const processingSubtitle = document.getElementById("processing-subtitle");
const progressBarFill = document.getElementById("progress-bar-fill");
const progressPct = document.getElementById("progress-pct");
const stepSeparate = document.getElementById("step-separate");
const stepReady = document.getElementById("step-ready");
const extractionCompleteActions = document.getElementById("extraction-complete-actions");
const continueWorkBtn = document.getElementById("continue-work-btn");
const ticTacToePanel = document.getElementById("tictactoe-panel");

// Player Elements
const playerTrackTitle = document.getElementById("player-track-title");
const playPauseBtn = document.getElementById("play-pause-btn");
const playIcon = playPauseBtn.querySelector(".play-icon");
const pauseIcon = playPauseBtn.querySelector(".pause-icon");
const masterSeekbar = document.getElementById("master-seekbar");
const timeCurrent = document.getElementById("time-current");
const timeTotal = document.getElementById("time-total");
const abToggle = document.getElementById("ab-toggle");
const masterVolume = document.getElementById("master-volume");
const masterMuteBtn = document.getElementById("master-mute-btn");
const splitAnotherBtn = document.getElementById("split-another-btn");

// Export Elements
const downloadZipBtn = document.getElementById("download-zip-btn");
const downloadMixBtn = document.getElementById("download-mix-btn");

// Canvas Elements & Stem Card Configs
const stemConfigs = {
    vocals: {
        canvasId: "canvas-vocals",
        playedColor: "#a855f7",
        unplayedColor: "#334155"
    },
    drums: {
        canvasId: "canvas-drums",
        playedColor: "#10b981",
        unplayedColor: "#334155"
    },
    bass: {
        canvasId: "canvas-bass",
        playedColor: "#f97316",
        unplayedColor: "#334155"
    },
    other: {
        canvasId: "canvas-other",
        playedColor: "#f59e0b",
        unplayedColor: "#334155"
    }
};

// --- Initialization & Event Binding ---

document.addEventListener("DOMContentLoaded", () => {
    ticTacToe = new TicTacToeGame(ticTacToePanel);

    if (welcomeContinueBtn) {
        welcomeContinueBtn.addEventListener("click", () => {
            showState("upload");
        });
    }

    bindUploadEvents();
    bindTransportEvents();
    bindMixingBoardEvents();
    bindExportEvents();
    bindHistoryEvents();

    if (continueWorkBtn) {
        continueWorkBtn.addEventListener("click", () => {
            if (autoContinueTimer) {
                clearTimeout(autoContinueTimer);
                autoContinueTimer = null;
            }
            if (currentTaskId) {
                loadTaskResults(currentTaskId);
            }
        });
    }

    const urlParams = new URLSearchParams(window.location.search);
    const taskIdParam = urlParams.get("task");
    if (taskIdParam) {
        loadTaskResults(taskIdParam);
    } else {
        showState("welcome");
    }
});

// Auto-delete local uploaded and separated files when the user closes the page/tab
function triggerSessionCleanup() {
    if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/cleanup-session");
    }
}
window.addEventListener("pagehide", triggerSessionCleanup);
window.addEventListener("beforeunload", triggerSessionCleanup);

async function checkSessionAndRoute() {
    try {
        const res = await Api.getMe();
        if (res.authenticated && res.user) {
            setAuthenticatedUser(res.user);
            const urlParams = new URLSearchParams(window.location.search);
            const taskIdParam = urlParams.get("task");
            if (taskIdParam) {
                loadTaskResults(taskIdParam);
            } else {
                showState("upload");
            }
        } else {
            setAuthenticatedUser(null);
            showState("welcome");
        }
    } catch (e) {
        setAuthenticatedUser(null);
        showState("welcome");
    }
}

function setAuthenticatedUser(user) {
    currentUser = user;
    if (user) {
        headerUsername.textContent = user.username;
        headerUserActions.classList.remove("hidden");
    } else {
        headerUsername.textContent = "User";
        headerUserActions.classList.add("hidden");
    }
}

function bindAuthEvents() {
    authTabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            authMode = tab.dataset.authMode;
            authTabs.forEach((t) => t.classList.toggle("active", t.dataset.authMode === authMode));
            authSubmitText.textContent = authMode === "login" ? "Sign In" : "Create Account";
            authPinInput.setAttribute("autocomplete", authMode === "login" ? "current-password" : "new-password");
            authErrorEl.classList.add("hidden");
        });
    });

    // Enforce numeric-only 4-digit PIN input
    authPinInput.addEventListener("input", () => {
        authPinInput.value = authPinInput.value.replace(/\D/g, "").slice(0, 4);
    });

    togglePinBtn.addEventListener("click", () => {
        const isPassword = authPinInput.type === "password";
        authPinInput.type = isPassword ? "text" : "password";
        const icon = togglePinBtn.querySelector("i");
        icon.className = isPassword ? "fa-solid fa-eye-slash" : "fa-solid fa-eye";
    });

    authForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        authErrorEl.classList.add("hidden");

        const username = authUsernameInput.value.trim();
        const pin = authPinInput.value.trim();

        if (username.length < 2 || username.length > 32) {
            showAuthError("Username must be between 2 and 32 characters.");
            return;
        }
        if (!/^\d{4}$/.test(pin)) {
            showAuthError("Please enter a valid 4-digit numeric PIN.");
            return;
        }

        authSubmitBtn.disabled = true;
        const prevText = authSubmitText.textContent;
        authSubmitText.textContent = authMode === "login" ? "Signing in..." : "Creating account...";

        try {
            const data = authMode === "login"
                ? await Api.login(username, pin)
                : await Api.register(username, pin);

            setAuthenticatedUser(data.user);
            authForm.reset();
            showToast(`Welcome, ${data.user.username}!`, false);

            const urlParams = new URLSearchParams(window.location.search);
            const taskIdParam = urlParams.get("task");
            if (taskIdParam) {
                loadTaskResults(taskIdParam);
            } else {
                showState("upload");
            }
        } catch (err) {
            showAuthError(err.message || "Authentication failed.");
        } finally {
            authSubmitBtn.disabled = false;
            authSubmitText.textContent = prevText;
        }
    });

    logoutBtn.addEventListener("click", async () => {
        await fetch("/api/cleanup-session", { method: "POST", credentials: "same-origin" }).catch(() => {});
        await Api.logout();
        setAuthenticatedUser(null);
        if (historyDrawer.classList.contains("open")) {
            toggleHistoryDrawer();
        }
        const url = new URL(window.location);
        url.searchParams.delete("task");
        window.history.pushState({}, "", url);
        showState("login");
        showToast("Signed out successfully.", false);
    });
}

function showAuthError(message) {
    authErrorEl.textContent = message;
    authErrorEl.classList.remove("hidden");
}

// --- Toast notification utility ---
function showToast(message, isError = true) {
    toastMessage.textContent = message;
    toast.className = `toast visible ${isError ? "" : "toast-success"}`;
    
    // Change icon based on status
    const icon = toast.querySelector(".toast-icon");
    if (isError) {
        icon.className = "fa-solid fa-circle-exclamation toast-icon";
        toast.style.backgroundColor = "rgba(239, 68, 68, 0.95)";
    } else {
        icon.className = "fa-solid fa-circle-check toast-icon";
        toast.style.backgroundColor = "rgba(16, 185, 129, 0.95)";
    }

    setTimeout(() => {
        toast.classList.remove("visible");
    }, 4000);
}

// --- View State Switcher ---
function showState(state) {
    audioEngine.pause();
    if (autoContinueTimer) {
        clearTimeout(autoContinueTimer);
        autoContinueTimer = null;
    }

    for (const key in views) {
        views[key].classList.remove("active");
    }
    views[state].classList.add("active");

    if (state !== "processing" && ticTacToe) {
        ticTacToe.close();
    }

    if (state === "upload" || state === "login") {
        currentTaskId = null;
        currentTrackName = "";
        if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
        }
    }
}

// --- Upload State Logic ---
function bindUploadEvents() {
    browseBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (e) => {
        if (e.target.files.length > 0) {
            handleUploadedFile(e.target.files[0]);
        }
    });

    // Quality selection toggles active class
    const radioFt = document.getElementById("model-ft");
    const radioStd = document.getElementById("model-std");
    const labelFt = document.getElementById("quality-ft-label");
    const labelStd = document.getElementById("quality-std-label");

    if (radioFt && radioStd && labelFt && labelStd) {
        radioFt.addEventListener("change", () => {
            if (radioFt.checked) {
                labelFt.classList.add("active");
                labelStd.classList.remove("active");
            }
        });
        radioStd.addEventListener("change", () => {
            if (radioStd.checked) {
                labelStd.classList.add("active");
                labelFt.classList.remove("active");
            }
        });
    }

    // Stems selection mode toggles active class
    const radio4s = document.getElementById("stems-4");
    const radio2s = document.getElementById("stems-2");
    const label4s = document.getElementById("mode-4stems-label");
    const label2s = document.getElementById("mode-2stems-label");

    if (radio4s && radio2s && label4s && label2s) {
        radio4s.addEventListener("change", () => {
            if (radio4s.checked) {
                label4s.classList.add("active");
                label2s.classList.remove("active");
            }
        });
        radio2s.addEventListener("change", () => {
            if (radio2s.checked) {
                label2s.classList.add("active");
                label4s.classList.remove("active");
            }
        });
    }

    // Drag and Drop
    ["dragenter", "dragover"].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            dropZone.classList.add("dragover");
        }, false);
    });

    ["dragleave", "drop"].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            dropZone.classList.remove("dragover");
        }, false);
    });

    dropZone.addEventListener("drop", (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files.length > 0) {
            handleUploadedFile(files[0]);
        }
    });
}

function handleUploadedFile(file) {
    const ext = file.name.split(".").pop().toLowerCase();
    const allowed = ["mp3", "wav", "flac", "m4a", "ogg", "mp4", "aac", "wma", "opus"];
    
    if (!allowed.includes(ext)) {
        showToast("Unsupported file type. Please upload a standard audio or video file.");
        return;
    }

    // Get selected model quality
    let model = "htdemucs_ft";
    const selectedModelInput = document.querySelector('input[name="separation-model"]:checked');
    if (selectedModelInput) {
        model = selectedModelInput.value;
    }

    // Get selected stems mode
    let stems = "4";
    const selectedStemsInput = document.querySelector('input[name="extraction-stems"]:checked');
    if (selectedStemsInput) {
        stems = selectedStemsInput.value;
    }

    // Go to processing screen and open Tic-Tac-Toe on the right side
    showState("processing");
    processingLoader.classList.remove("hidden");
    processingCompleteIcon.classList.add("hidden");
    extractionCompleteActions.classList.add("hidden");
    processingTitle.textContent = "Uploading song...";
    processingSubtitle.textContent = `Preparing "${file.name}" for stem extraction...`;
    progressBarFill.style.width = "0%";
    progressPct.textContent = "0%";

    // Reset tracker steps
    stepSeparate.classList.remove("active");
    stepSeparate.querySelector(".step-icon-progress").classList.remove("hidden");
    stepSeparate.querySelector(".step-icon-done").classList.add("hidden");
    stepReady.classList.remove("active");

    if (ticTacToe) {
        ticTacToe.open();
    }

    currentTrackName = file.name;

    // Call Upload API
    Api.uploadFile(file, model, stems, (progress) => {
        progressBarFill.style.width = `${progress}%`;
        progressPct.textContent = `${progress}%`;
    }).then(response => {
        currentTaskId = response.task_id;
        startPolling(currentTaskId);
    }).catch(error => {
        if (ticTacToe) ticTacToe.close();
        showToast(error.message || "Failed to upload file");
        showState("upload");
    });
}

// --- Polling Task Separation ---
function startPolling(taskId) {
    processingTitle.textContent = "Extracting stems...";
    processingSubtitle.textContent = "AI separation running. Play Tic-Tac-Toe on the right while you wait!";
    stepSeparate.classList.add("active");

    if (pollInterval) clearInterval(pollInterval);

    pollInterval = setInterval(() => {
        Api.getTaskStatus(taskId).then(data => {
            const progress = data.progress;
            progressBarFill.style.width = `${progress}%`;
            progressPct.textContent = `${progress}%`;

            if (data.status === "separating") {
                if (progress < 50) {
                    processingSubtitle.textContent = "Extracting vocals and instruments...";
                } else if (progress < 80) {
                    processingSubtitle.textContent = "Refining stem alignment and quality...";
                } else {
                    processingSubtitle.textContent = "Finalizing separated audio stems...";
                }
            }

            if (data.status === "completed") {
                clearInterval(pollInterval);
                pollInterval = null;

                // Close Tic-Tac-Toe game when extraction completes
                if (ticTacToe) {
                    ticTacToe.close();
                }

                // Complete tracker steps and show "Continue to work"
                stepSeparate.querySelector(".step-icon-progress").classList.add("hidden");
                stepSeparate.querySelector(".step-icon-done").classList.remove("hidden");
                stepReady.classList.add("active");

                processingLoader.classList.add("hidden");
                processingCompleteIcon.classList.remove("hidden");
                processingTitle.textContent = "Extraction Complete!";
                processingSubtitle.textContent = "Continue to work — opening your stem mixer...";
                extractionCompleteActions.classList.remove("hidden");

                showToast("Extraction complete! Continue to work.", false);

                autoContinueTimer = setTimeout(() => {
                    autoContinueTimer = null;
                    loadTaskResults(taskId);
                }, 2500);
            } else if (data.status === "failed") {
                clearInterval(pollInterval);
                pollInterval = null;
                if (ticTacToe) {
                    ticTacToe.close();
                }
                showToast(`Separation failed: ${data.error || "Unknown server error"}`);
                showState("upload");
            }
        }).catch(err => {
            // Log error but keep polling momentarily to handle minor network glitches
            console.error("Status check failed:", err);
        });
    }, 2000);
}

// --- Loading Results into Web Audio Engine ---
async function loadTaskResults(taskId) {
    currentTaskId = taskId;
    showState("results");
    
    // Clear and reset audio engine
    audioEngine.reset();
    
    // Show spinner on canvases
    document.querySelectorAll(".waveform-loading-overlay").forEach(el => el.classList.remove("hidden"));
    
    // Get URLs
    try {
        const result = await Api.getTaskResults(taskId);
        currentTrackName = result.filename;
        playerTrackTitle.textContent = result.filename;
        
        // Map backend 'instrumental' to frontend 'other' if in 2-stems mode
        if (result.stems && result.stems.instrumental) {
            result.stems.other = result.stems.instrumental;
            delete result.stems.instrumental;
        }

        // Toggle layout for 2-stems vs 4-stems mode
        const hasDrums = !!result.stems.drums;
        const cardDrums = document.querySelector('.stem-card[data-stem="drums"]');
        const cardBass = document.querySelector('.stem-card[data-stem="bass"]');
        const cardOther = document.querySelector('.stem-card[data-stem="other"]');
        const checkDrums = document.querySelector('.export-stem-check[value="drums"]').closest('.checkbox-container');
        const checkBass = document.querySelector('.export-stem-check[value="bass"]').closest('.checkbox-container');
        const checkOther = document.querySelector('.export-stem-check[value="other"]').closest('.checkbox-container');

        if (hasDrums) {
            cardDrums.classList.remove('hidden');
            cardBass.classList.remove('hidden');
            cardOther.querySelector('.stem-name').textContent = "Other (Melody)";
            checkDrums.classList.remove('hidden');
            checkBass.classList.remove('hidden');
            checkOther.querySelector('input').nextSibling.nextSibling.textContent = "\n                                Other";
        } else {
            cardDrums.classList.add('hidden');
            cardBass.classList.add('hidden');
            cardOther.querySelector('.stem-name').textContent = "Instrumental";
            checkDrums.classList.add('hidden');
            checkBass.classList.add('hidden');
            checkOther.querySelector('input').nextSibling.nextSibling.textContent = "\n                                Instrumental";
        }
        
        // Listen to audio engine ticks
        audioEngine.onTimeUpdate((currentTime, duration) => {
            updatePlaybackClocks(currentTime, duration);
            drawWaveforms();
        });
        
        // Trigger canvas resize
        initCanvases();

        // Load tracks asynchronously in parallel
        const loadPromises = [];
        
        // Stems
        for (const stemName of Object.keys(stemConfigs)) {
            const stemUrl = result.stems[stemName];
            if (stemUrl) {
                loadPromises.push(
                    audioEngine.loadTrack(stemName, stemUrl).then(() => {
                        const card = document.querySelector(`.stem-card[data-stem="${stemName}"]`);
                        card.querySelector(".waveform-loading-overlay").classList.add("hidden");
                        drawWaveform(stemName);
                    })
                );
            }
        }
        
        // Original comparison track
        if (result.original) {
            loadPromises.push(audioEngine.loadTrack("original", result.original));
        }
        
        await Promise.all(loadPromises);
        
        // Configure Initial UI states
        abToggle.checked = true; // Default to Stems Mix
        audioEngine.setCompareMode(true);
        resetMixingDeskUI();
        
    } catch (e) {
        showToast("Error loading audio tracks: " + e.message);
        showState("upload");
    }
}

// --- Player Transport Controls Logic ---
function bindTransportEvents() {
    playPauseBtn.addEventListener("click", () => {
        if (!audioEngine.isPlaying) {
            audioEngine.play();
            playIcon.classList.add("hidden");
            pauseIcon.classList.remove("hidden");
        } else {
            audioEngine.pause();
            playIcon.classList.remove("hidden");
            pauseIcon.classList.add("hidden");
        }
    });

    // Seek bar changes
    masterSeekbar.addEventListener("input", (e) => {
        // Dragging: only update timer text
        const targetSeconds = (e.target.value / 100) * audioEngine.duration;
        timeCurrent.textContent = formatTime(targetSeconds);
    });

    masterSeekbar.addEventListener("change", (e) => {
        // Drag released: seek audio engine
        const targetSeconds = (e.target.value / 100) * audioEngine.duration;
        audioEngine.seek(targetSeconds);
    });

    // A/B switch compare
    abToggle.addEventListener("change", (e) => {
        audioEngine.setCompareMode(e.target.checked);
        updateABToggleVisual(e.target.checked);
    });

    // Master volume slider
    masterVolume.addEventListener("input", (e) => {
        const val = parseFloat(e.target.value);
        audioEngine.setVolume("master", val);
        updateMasterVolumeIcon(val);
    });

    // Master volume mute toggle
    masterMuteBtn.addEventListener("click", () => {
        if (masterVolume.value > 0) {
            masterVolume.dataset.prevVal = masterVolume.value;
            masterVolume.value = 0;
            audioEngine.setVolume("master", 0);
            updateMasterVolumeIcon(0);
        } else {
            const prev = masterVolume.dataset.prevVal || 0.8;
            masterVolume.value = prev;
            audioEngine.setVolume("master", parseFloat(prev));
            updateMasterVolumeIcon(parseFloat(prev));
        }
    });

    splitAnotherBtn.addEventListener("click", () => {
        // Clean URL parameter
        const url = new URL(window.location);
        url.searchParams.delete("task");
        window.history.pushState({}, "", url);
        showState("upload");
    });
}

function updateABToggleVisual(isStems) {
    const cards = document.querySelectorAll(".stem-card");
    cards.forEach(card => {
        if (isStems) {
            card.classList.remove("compare-muted");
        } else {
            card.classList.add("compare-muted");
        }
    });
}

function updateMasterVolumeIcon(val) {
    if (val === 0) {
        masterMuteBtn.className = "fa-solid fa-volume-xmark volume-icon";
    } else if (val < 0.4) {
        masterMuteBtn.className = "fa-solid fa-volume-low volume-icon";
    } else {
        masterMuteBtn.className = "fa-solid fa-volume-high volume-icon";
    }
}

function updatePlaybackClocks(currentTime, duration) {
    timeCurrent.textContent = formatTime(currentTime);
    timeTotal.textContent = formatTime(duration);
    
    // Seekbar value
    if (duration > 0) {
        masterSeekbar.value = (currentTime / duration) * 100;
    }
    
    // Revert play button if ended
    if (currentTime >= duration && !audioEngine.isPlaying) {
        playIcon.classList.remove("hidden");
        pauseIcon.classList.add("hidden");
    }
}

function formatTime(seconds) {
    if (isNaN(seconds)) return "00:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

// --- Mixing Board Controls Logic ---
function bindMixingBoardEvents() {
    const cards = document.querySelectorAll(".stem-card");
    
    cards.forEach(card => {
        const stem = card.dataset.stem;
        const volumeFader = card.querySelector(".stem-volume");
        const panSlider = card.querySelector(".stem-pan");
        const soloBtn = card.querySelector(".stem-solo");
        const muteBtn = card.querySelector(".stem-mute");
        const canvas = card.querySelector(".waveform-canvas");

        // Fader volume changes
        volumeFader.addEventListener("input", (e) => {
            const val = parseFloat(e.target.value);
            audioEngine.setVolume(stem, val);
        });

        // Pan slider changes
        panSlider.addEventListener("input", (e) => {
            const val = parseFloat(e.target.value);
            audioEngine.setPan(stem, val);
        });

        // Mute button click
        muteBtn.addEventListener("click", () => {
            const isMuted = !muteBtn.classList.contains("mute-active");
            audioEngine.setMute(stem, isMuted);
            
            if (isMuted) {
                muteBtn.classList.add("mute-active");
                card.classList.add("muted");
            } else {
                muteBtn.classList.remove("mute-active");
                card.classList.remove("muted");
            }
        });

        // Solo button click
        soloBtn.addEventListener("click", () => {
            const isSoloed = !soloBtn.classList.contains("solo-active");
            audioEngine.setSolo(stem, isSoloed);
            
            if (isSoloed) {
                soloBtn.classList.add("solo-active");
                card.classList.add("solo-active");
            } else {
                soloBtn.classList.remove("solo-active");
                card.classList.remove("solo-active");
            }
        });

        // Click waveform canvas to seek
        canvas.addEventListener("click", (e) => {
            const rect = canvas.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            const pct = clickX / rect.width;
            audioEngine.seek(pct * audioEngine.duration);
        });
    });

    // Handle canvas resizing
    window.addEventListener("resize", () => {
        if (views.results.classList.contains("active")) {
            initCanvases();
            drawWaveforms();
        }
    });
}

function initCanvases() {
    for (const key of Object.keys(stemConfigs)) {
        const config = stemConfigs[key];
        const canvas = document.getElementById(config.canvasId);
        if (canvas) {
            const rect = canvas.parentNode.getBoundingClientRect();
            canvas.width = rect.width;
            canvas.height = 70; // Hardcoded container height in css
        }
    }
}

function resetMixingDeskUI() {
    const cards = document.querySelectorAll(".stem-card");
    cards.forEach(card => {
        card.classList.remove("muted", "solo-active", "compare-muted");
        card.querySelector(".stem-volume").value = 0.8;
        card.querySelector(".stem-pan").value = 0;
        card.querySelector(".stem-solo").classList.remove("solo-active");
        card.querySelector(".stem-mute").classList.remove("mute-active");
    });
    
    // Play button to play state
    playIcon.classList.remove("hidden");
    pauseIcon.classList.add("hidden");
    masterSeekbar.value = 0;
    timeCurrent.textContent = "00:00";
    timeTotal.textContent = formatTime(audioEngine.duration);
}

// --- Waveform Canvas Render Coordinator ---
function drawWaveform(stem) {
    const config = stemConfigs[stem];
    const canvas = document.getElementById(config.canvasId);
    if (canvas) {
        audioEngine.drawWaveform(stem, canvas, config.playedColor, config.unplayedColor);
    }
}

function drawWaveforms() {
    for (const key of Object.keys(stemConfigs)) {
        drawWaveform(key);
    }
}

// --- Export Options Logic ---
function bindExportEvents() {
    // Format selection toggles active class
    const formatMp3 = document.getElementById("format-mp3");
    const formatWav = document.getElementById("format-wav");
    const labelMp3 = document.getElementById("format-mp3-label");
    const labelWav = document.getElementById("format-wav-label");
    
    if (formatMp3 && formatWav && labelMp3 && labelWav) {
        formatMp3.addEventListener("change", () => {
            if (formatMp3.checked) {
                labelMp3.classList.add("active");
                labelWav.classList.remove("active");
            }
        });
        formatWav.addEventListener("change", () => {
            if (formatWav.checked) {
                labelWav.classList.add("active");
                labelMp3.classList.remove("active");
            }
        });
    }

    // ZIP Download
    downloadZipBtn.addEventListener("click", () => {
        const selectedStems = getSelectedExportStems();
        if (selectedStems.length === 0) {
            showToast("Please select at least one stem to download.");
            return;
        }
        
        // Read selected format
        let format = "mp3";
        const selectedFormatInput = document.querySelector('input[name="download-format"]:checked');
        if (selectedFormatInput) format = selectedFormatInput.value;
        
        const url = Api.getZipDownloadUrl(currentTaskId, selectedStems, format);
        
        // Trigger download natively
        const a = document.createElement("a");
        a.href = url;
        a.download = "";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    });

    // Server-Side Audio Mixing Download
    downloadMixBtn.addEventListener("click", () => {
        const selectedStems = getSelectedExportStems();
        if (selectedStems.length === 0) {
            showToast("Please select at least one stem to mix.");
            return;
        }
        
        // Read selected format
        let format = "mp3";
        const selectedFormatInput = document.querySelector('input[name="download-format"]:checked');
        if (selectedFormatInput) format = selectedFormatInput.value;
        
        // UI loading state
        downloadMixBtn.disabled = true;
        const originalHtml = downloadMixBtn.innerHTML;
        downloadMixBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mixing Stems...';
        
        Api.mixStems(currentTaskId, selectedStems, format).then(blob => {
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            
            // Format download name using track name and stem(s)
            let songName = "track";
            if (currentTrackName) {
                const lastDot = currentTrackName.lastIndexOf('.');
                songName = lastDot !== -1 ? currentTrackName.substring(0, lastDot) : currentTrackName;
            }
            
            let downloadName = "";
            if (selectedStems.length === 1) {
                const stemName = selectedStems[0] === "other" ? "others" : selectedStems[0];
                downloadName = `${songName} ${stemName}.${format}`;
            } else {
                downloadName = `${songName} mix.${format}`;
            }
            
            a.download = downloadName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
            
            showToast("Mix downloaded successfully!", false);
        }).catch(err => {
            showToast(`Mixing failed: ${err.message}`);
        }).finally(() => {
            downloadMixBtn.disabled = false;
            downloadMixBtn.innerHTML = originalHtml;
        });
    });
}

function getSelectedExportStems() {
    const checks = document.querySelectorAll(".export-stem-check:checked");
    const stems = [];
    checks.forEach(c => stems.push(c.value));
    return stems;
}

// --- History Drawer (Supabase Database Backed) ---
function bindHistoryEvents() {
    historyToggleBtn.addEventListener("click", toggleHistoryDrawer);
    historyCloseBtn.addEventListener("click", toggleHistoryDrawer);
    drawerBackdrop.addEventListener("click", toggleHistoryDrawer);
}

function toggleHistoryDrawer() {
    const isOpen = historyDrawer.classList.contains("open");
    if (isOpen) {
        historyDrawer.classList.remove("open");
        drawerBackdrop.classList.remove("active");
    } else {
        renderHistoryList();
        historyDrawer.classList.add("open");
        drawerBackdrop.classList.add("active");
    }
}

async function deleteFromHistory(taskId, event) {
    event.stopPropagation(); // Prevent loading track
    try {
        await Api.deleteHistoryItem(taskId);
        renderHistoryList();
        showToast("Track removed from database.", false);
    } catch (err) {
        showToast(err.message || "Failed to delete track");
    }
}

async function renderHistoryList() {
    historyList.innerHTML = "";
    historyEmpty.classList.add("hidden");

    let history = [];
    try {
        history = await Api.getHistory();
    } catch (err) {
        showToast(err.message || "Failed to load history");
        historyEmpty.classList.remove("hidden");
        return;
    }

    if (history.length === 0) {
        historyEmpty.classList.remove("hidden");
        return;
    }

    historyEmpty.classList.add("hidden");

    history.forEach(item => {
        const li = document.createElement("li");
        li.className = "history-item";
        const dateLabel = item.created_at ? new Date(item.created_at).toLocaleDateString() : "";

        const infoDiv = document.createElement("div");
        infoDiv.className = "history-track-info";

        const nameDiv = document.createElement("div");
        nameDiv.className = "history-track-name";
        nameDiv.title = item.filename;
        nameDiv.textContent = item.filename;

        const dateDiv = document.createElement("div");
        dateDiv.className = "history-track-date";
        dateDiv.textContent = dateLabel;

        infoDiv.appendChild(nameDiv);
        infoDiv.appendChild(dateDiv);

        const delBtn = document.createElement("button");
        delBtn.className = "btn-history-delete";
        delBtn.title = "Remove from History";
        delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
        delBtn.addEventListener("click", (e) => {
            deleteFromHistory(item.task_id, e);
        });

        li.appendChild(infoDiv);
        li.appendChild(delBtn);

        // Click item to load results
        li.addEventListener("click", () => {
            toggleHistoryDrawer();

            const url = new URL(window.location);
            url.searchParams.set("task", item.task_id);
            window.history.pushState({}, "", url);

            loadTaskResults(item.task_id);
        });

        historyList.appendChild(li);
    });
}
