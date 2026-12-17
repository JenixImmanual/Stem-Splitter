/**
 * StemSplit AudioEngine
 * Wraps Web Audio API for sample-accurate synchronized multi-track playback
 */

export class AudioEngine {
    constructor() {
        this.ctx = null;
        this.masterGain = null;
        this.isPlaying = false;
        
        // Time tracking
        this.startTime = 0;
        this.startOffset = 0;
        this.duration = 0;
        
        // Track definitions
        this.tracks = {
            vocals: { url: null, buffer: null, source: null, gainNode: null, pannerNode: null, volume: 0.8, isMuted: false, isSoloed: false },
            drums:  { url: null, buffer: null, source: null, gainNode: null, pannerNode: null, volume: 0.8, isMuted: false, isSoloed: false },
            bass:   { url: null, buffer: null, source: null, gainNode: null, pannerNode: null, volume: 0.8, isMuted: false, isSoloed: false },
            other:  { url: null, buffer: null, source: null, gainNode: null, pannerNode: null, volume: 0.8, isMuted: false, isSoloed: false },
            original: { url: null, buffer: null, source: null, gainNode: null, pannerNode: null, volume: 0.8, isMuted: false, isSoloed: false }
        };

        this.peaks = {
            vocals: [],
            drums: [],
            bass: [],
            other: [],
            original: []
        };

        // Comparison mode: true = Stems, false = Original Track
        this.compareMode = true; 

        // Time updates ticker
        this.ticker = null;
        this.timeUpdateCallbacks = [];
        this.trackLoadedCallbacks = [];
    }

    /**
     * Initializes the AudioContext (must be triggered by user gesture)
     */
    initContext() {
        if (!this.ctx) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioContextClass();
            
            // Master gain node
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.setValueAtTime(0.8, this.ctx.currentTime);
            this.masterGain.connect(this.ctx.destination);
            
            // Initialize gain and panner nodes for all tracks
            for (const key of Object.keys(this.tracks)) {
                const track = this.tracks[key];
                
                track.gainNode = this.ctx.createGain();
                track.pannerNode = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
                
                // Connect Nodes: Source -> Panner -> Gain -> MasterGain
                if (track.pannerNode) {
                    track.pannerNode.pan.setValueAtTime(0, this.ctx.currentTime);
                    track.pannerNode.connect(track.gainNode);
                }
                
                track.gainNode.connect(this.masterGain);
                
                // Apply default volume setting
                this.updateTrackGain(key);
            }
        }
        
        if (this.ctx.state === "suspended") {
            this.ctx.resume();
        }
    }

    /**
     * Resets the entire audio engine state (clearing buffers and URLs)
     */
    reset() {
        this.pause();
        this.ctx = null;
        this.masterGain = null;
        this.isPlaying = false;
        this.startTime = 0;
        this.startOffset = 0;
        this.duration = 0;
        this.compareMode = true;
        this.timeUpdateCallbacks = [];
        
        for (const key of Object.keys(this.tracks)) {
            const track = this.tracks[key];
            track.url = null;
            track.buffer = null;
            track.source = null;
            track.gainNode = null;
            track.pannerNode = null;
            track.volume = 0.8;
            track.isMuted = false;
            track.isSoloed = false;
            this.peaks[key] = [];
        }
    }

    /**
     * Loads and decodes a track stem
     * @param {string} name - stem name ('vocals', 'drums', 'bass', 'other', 'original')
     * @param {string} url - audio file URL
     */
    async loadTrack(name, url) {
        this.initContext();
        this.tracks[name].url = url;
        
        try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            
            // Decode audio data asynchronously
            const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
            this.tracks[name].buffer = audioBuffer;
            
            // Duration is set by the maximum length track loaded
            if (audioBuffer.duration > this.duration) {
                this.duration = audioBuffer.duration;
            }
            
            // Precompute peaks for visual rendering
            this.precomputePeaks(name, 1000);
            
            // Fire callback
            this.trackLoadedCallbacks.forEach(cb => cb(name));
        } catch (error) {
            console.error(`Error loading stem "${name}":`, error);
            throw error;
        }
    }

    /**
     * Downsamples the audio buffer channel data into peaks for drawing
     */
    precomputePeaks(name, samplesCount) {
        const buffer = this.tracks[name].buffer;
        if (!buffer) return;
        
        const channelData = buffer.getChannelData(0); // Use Left channel
        const step = Math.ceil(channelData.length / samplesCount);
        const peaks = [];
        
        for (let i = 0; i < samplesCount; i++) {
            let max = 0;
            const start = i * step;
            const end = Math.min(start + step, channelData.length);
            
            for (let j = start; j < end; j++) {
                const val = Math.abs(channelData[j]);
                if (val > max) max = val;
            }
            peaks.push(max);
        }
        
        this.peaks[name] = peaks;
    }

    /**
     * Starts synchronized playback from the specified offset
     * @param {number} offset - start position in seconds
     */
    play(offset = null) {
        this.initContext();
        
        if (this.isPlaying) {
            this.stopSources();
        }
        
        if (offset !== null) {
            this.startOffset = Math.max(0, Math.min(offset, this.duration));
        }
        
        this.startTime = this.ctx.currentTime;
        
        // Start source nodes for all loaded tracks
        for (const key of Object.keys(this.tracks)) {
            const track = this.tracks[key];
            if (!track.buffer) continue;
            
            // Create a new AudioBufferSourceNode (can only be played once)
            track.source = this.ctx.createBufferSource();
            track.source.buffer = track.buffer;
            
            // Connect to Panner (or Gain directly if no panner)
            if (track.pannerNode) {
                track.source.connect(track.pannerNode);
            } else {
                track.source.connect(track.gainNode);
            }
            
            // Start playing in sync
            track.source.start(this.ctx.currentTime, this.startOffset);
        }
        
        this.isPlaying = true;
        this.startTicker();
    }

    /**
     * Pauses the playback, saving current offset
     */
    pause() {
        if (!this.isPlaying) return;
        
        this.stopSources();
        this.startOffset += this.ctx.currentTime - this.startTime;
        this.startOffset = Math.min(this.startOffset, this.duration);
        this.isPlaying = false;
        this.stopTicker();
    }

    /**
     * Seeks to a specific time position
     * @param {number} seconds 
     */
    seek(seconds) {
        const wasPlaying = this.isPlaying;
        if (wasPlaying) {
            this.pause();
        }
        
        this.startOffset = Math.max(0, Math.min(seconds, this.duration));
        
        if (wasPlaying) {
            this.play(this.startOffset);
        } else {
            // Trigger time update once to refresh seekbar visually
            this.triggerTimeUpdate();
        }
    }

    /**
     * Stops all active audio source nodes
     */
    stopSources() {
        for (const key of Object.keys(this.tracks)) {
            const track = this.tracks[key];
            if (track.source) {
                try {
                    track.source.stop();
                } catch (e) {}
                track.source = null;
            }
        }
    }

    /**
     * Gets current time position in seconds
     */
    getCurrentTime() {
        if (!this.isPlaying) {
            return this.startOffset;
        }
        const elapsed = this.ctx.currentTime - this.startTime;
        const current = this.startOffset + elapsed;
        
        // Loop or end handling
        if (current >= this.duration) {
            // Auto pause on completion
            setTimeout(() => {
                this.seek(0);
                this.pause();
                this.triggerTimeUpdate();
            }, 0);
            return this.duration;
        }
        return current;
    }

    /**
     * Dynamic Gain Node updating logic based on mute, solo, and compare mode
     */
    updateTrackGain(name) {
        const track = this.tracks[name];
        if (!track.gainNode) return;
        
        let targetGain = 0;
        
        if (this.compareMode) {
            // STEMS MODE: play stems, mute original track
            if (name === "original") {
                targetGain = 0;
            } else {
                // Determine if any other stem is soloed
                const anySoloed = Object.keys(this.tracks)
                    .filter(key => key !== "original")
                    .some(key => this.tracks[key].isSoloed);
                
                if (track.isMuted) {
                    targetGain = 0;
                } else if (anySoloed && !track.isSoloed) {
                    targetGain = 0; // Silenced because another track is soloed
                } else {
                    targetGain = track.volume;
                }
            }
        } else {
            // ORIGINAL COMPARE MODE: play original track, mute all stems
            if (name === "original") {
                targetGain = track.volume;
            } else {
                targetGain = 0;
            }
        }
        
        // Smoothly transition volume to avoid popping sounds (50ms ramp)
        if (this.ctx) {
            track.gainNode.gain.setValueAtTime(track.gainNode.gain.value, this.ctx.currentTime);
            track.gainNode.gain.linearRampToValueAtTime(targetGain, this.ctx.currentTime + 0.05);
        } else {
            track.gainNode.gain.value = targetGain;
        }
    }

    /**
     * Updates fader volume of a track
     */
    setVolume(name, volume) {
        if (name === "master") {
            if (this.masterGain && this.ctx) {
                this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, this.ctx.currentTime);
                this.masterGain.gain.linearRampToValueAtTime(volume, this.ctx.currentTime + 0.05);
            }
            return;
        }
        
        if (this.tracks[name]) {
            this.tracks[name].volume = volume;
            this.updateTrackGain(name);
        }
    }

    /**
     * Updates stereo panning value
     * @param {string} name 
     * @param {number} value - -1 (Left) to 1 (Right)
     */
    setPan(name, value) {
        const track = this.tracks[name];
        if (track && track.pannerNode && this.ctx) {
            track.pannerNode.pan.setValueAtTime(value, this.ctx.currentTime);
        }
    }

    /**
     * Mutes/Unmutes a track
     */
    setMute(name, isMuted) {
        if (this.tracks[name]) {
            this.tracks[name].isMuted = isMuted;
            this.updateTrackGain(name);
        }
    }

    /**
     * Solos/Unsolos a track
     */
    setSolo(name, isSoloed) {
        if (this.tracks[name]) {
            this.tracks[name].isSoloed = isSoloed;
            
            // Recalculate gains for all stems
            for (const key of Object.keys(this.tracks)) {
                if (key !== "original") {
                    this.updateTrackGain(key);
                }
            }
        }
    }

    /**
     * Toggles compare mode between Stems (true) and Original (false)
     */
    setCompareMode(isStemsMode) {
        this.compareMode = isStemsMode;
        
        // Recalculate gains for all tracks
        for (const key of Object.keys(this.tracks)) {
            this.updateTrackGain(key);
        }
    }

    /* --- Canvas Renders --- */

    /**
     * Renders waveform on a Canvas element
     * @param {string} name - track name
     * @param {HTMLCanvasElement} canvas 
     * @param {string} playedColor 
     * @param {string} unplayedColor 
     */
    drawWaveform(name, canvas, playedColor = "#6366f1", unplayedColor = "#334155") {
        const ctx = canvas.getContext("2d");
        const peaks = this.peaks[name];
        if (!peaks || peaks.length === 0) return;
        
        const width = canvas.width;
        const height = canvas.height;
        const progress = this.getCurrentTime() / this.duration;
        const progressIndex = Math.floor(progress * peaks.length);
        
        // Clear canvas
        ctx.clearRect(0, 0, width, height);
        
        const barWidth = 2;
        const gap = 1;
        const totalBars = Math.floor(width / (barWidth + gap));
        const step = peaks.length / totalBars;
        
        for (let i = 0; i < totalBars; i++) {
            const peakIndex = Math.floor(i * step);
            const peakVal = peaks[peakIndex] || 0;
            const barHeight = Math.max(2, peakVal * height * 0.95);
            
            const x = i * (barWidth + gap);
            const y = (height - barHeight) / 2;
            
            // Color according to playhead progress
            if (peakIndex < progressIndex) {
                ctx.fillStyle = playedColor;
            } else {
                ctx.fillStyle = unplayedColor;
            }
            
            // Draw rounded bar
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barHeight, 1);
            ctx.fill();
        }
    }

    /* --- Timing & Event Callbacks --- */

    startTicker() {
        this.stopTicker();
        const tick = () => {
            this.triggerTimeUpdate();
            this.ticker = requestAnimationFrame(tick);
        };
        this.ticker = requestAnimationFrame(tick);
    }

    stopTicker() {
        if (this.ticker) {
            cancelAnimationFrame(this.ticker);
            this.ticker = null;
        }
    }

    triggerTimeUpdate() {
        const currentTime = this.getCurrentTime();
        this.timeUpdateCallbacks.forEach(cb => cb(currentTime, this.duration));
    }

    onTimeUpdate(callback) {
        this.timeUpdateCallbacks.push(callback);
    }

    onTrackLoaded(callback) {
        this.trackLoadedCallbacks.push(callback);
    }
}
