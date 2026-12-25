window.speechInterop = {
    dotNetRef: null,
    workerUrl: 'js/speech-worker.js?v=1.1', // relative to the editor; pages in sub-folders set their own
    worker: null,
    audioContext: null,
    mediaStream: null,
    processorNode: null,
    sourceNode: null,
    isListening: false,
    currentLanguage: 'kn-IN',
    
    // Audio recording buffer & VAD state
    audioBuffer: [],
    accumulatedSamples: 0,
    silenceSamples: 0,
    hasSpokenInSegment: false,
    silenceThreshold: 0.012, // RMS energy threshold
    targetSampleRate: 16000,
    actualSampleRate: 16000,
    requestIdCounter: 0,
    isWorkerReady: false,
    isModelLoading: false,

    // Segments sent to the worker and not answered yet; a replacement worker gets them again.
    pending: [],
    loadAttempts: 0,
    loadedBytes: {},
    shownPercent: -1,

    init: function (dotNetReference) {
        // The model (about 50 MB) is only fetched on the first microphone click, in start().
        this.dotNetRef = dotNetReference;
    },

    notify: function (method, ...args) {
        if (this.dotNetRef) this.dotNetRef.invokeMethodAsync(method, ...args);
    },

    initWorker: function () {
        if (this.worker) return;
        this.loadAttempts = 0;
        this.createWorker();
    },

    createWorker: function () {
        this.loadAttempts++;
        this.isWorkerReady = false;
        this.isModelLoading = true;
        this.loadedBytes = {};
        this.shownPercent = -1;
        this.notify('OnSpeechStatus', 'Loading speech model…');

        let worker;
        try {
            worker = new Worker(this.workerUrl, { type: 'module' });
        } catch (err) {
            this.loadFailed(err);
            return;
        }
        this.worker = worker;

        worker.onmessage = (e) => {
            const data = e.data;
            if (!data || worker !== this.worker) return; // from a worker that was replaced

            if (data.type === 'status') {
                console.log(`[SpeechInterop] Worker status: ${data.status} - ${data.message || ''}`);
                if (data.status === 'ready') {
                    this.isWorkerReady = true;
                    this.isModelLoading = false;
                    this.notify('OnSpeechStatus', '');
                } else if (data.status === 'error') {
                    this.loadFailed(data.error);
                }
            } else if (data.type === 'model_progress') {
                this.showProgress(data.progress);
            } else if (data.type === 'result') {
                this.pending = this.pending.filter(m => m.id !== data.id);
                if (data.text && data.text.length > 0) {
                    console.log(`[SpeechInterop] Transcription result: "${data.text}"`);
                    this.notify('OnSpeechResult', data.text);
                }
            } else if (data.type === 'error') {
                this.pending = this.pending.filter(m => m.id !== data.id);
                console.error('[SpeechInterop] Worker error:', data.error);
                this.notify('OnSpeechError', 'That speech could not be turned into text. Please try again.');
            }
        };

        worker.onerror = (err) => {
            if (worker !== this.worker) return;
            console.error('[SpeechInterop] Web Worker unhandled error:', err.message || err);
            if (this.isModelLoading) this.loadFailed('worker script failed'); // its own files did not download
        };

        worker.postMessage({ type: 'init' });
        this.pending.forEach(m => worker.postMessage(m));
    },

    // Percentage over the two model files, which are nearly all of the download.
    showProgress: function (p) {
        if (!this.isModelLoading || !p || p.status !== 'progress' || !/\.onnx$/.test(p.file || '')) return;
        this.loadedBytes[p.file] = p.loaded || 0;
        const loaded = Object.values(this.loadedBytes).reduce((a, b) => a + b, 0);
        const percent = Math.min(99, Math.floor(loaded / 40852675 * 100));
        if (percent > this.shownPercent) {
            this.shownPercent = percent;
            this.notify('OnSpeechStatus', `Loading speech model… ${percent}%`);
        }
    },

    // The library reports a dropped download as "Unsupported model type: whisper", so its text is
    // only logged. The retry uses a new worker because a failed WebAssembly start can't be repeated
    // in the same one; files that did arrive come from the browser cache.
    loadFailed: function (reason) {
        console.warn(`[SpeechInterop] Speech model did not load (attempt ${this.loadAttempts}):`, reason);
        if (this.worker) this.worker.terminate();
        this.worker = null;
        if (this.loadAttempts < 2) {
            this.notify('OnSpeechStatus', 'Download interrupted. Trying again…');
            setTimeout(() => { if (!this.worker) this.createWorker(); }, 2000);
            return;
        }
        this.isModelLoading = false;
        this.pending = [];
        this.hasSpokenInSegment = false; // nothing left to transcribe it
        this.stop();
        this.notify('OnSpeechStatus', '');
        this.notify('OnSpeechError', 'The speech model could not be downloaded. Check your internet connection, then press Start Speech again.');
    },

    isSupported: function () {
        return !!(
            navigator.mediaDevices &&
            navigator.mediaDevices.getUserMedia &&
            (window.AudioContext || window.webkitAudioContext) &&
            window.Worker
        );
    },

    start: async function (lang) {
        if (!this.isSupported()) {
            const msg = "Audio recording or Web Worker is not supported in this browser.";
            console.error(msg);
            if (this.dotNetRef) {
                this.dotNetRef.invokeMethodAsync('OnSpeechError', msg);
            }
            return false;
        }

        if (this.isListening) {
            this.stop();
        }

        this.currentLanguage = lang || 'kn-IN';

        try {
            // Request microphone access
            this.mediaStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                }
            });

            this.initWorker(); // once the microphone is allowed

            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            // Attempt 16kHz context directly, fallback to hardware rate
            try {
                this.audioContext = new AudioCtx({ sampleRate: this.targetSampleRate });
            } catch (e) {
                this.audioContext = new AudioCtx();
            }

            this.actualSampleRate = this.audioContext.sampleRate;
            this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

            // ScriptProcessorNode for recording audio buffers
            const bufferSize = 4096;
            this.processorNode = this.audioContext.createScriptProcessor(bufferSize, 1, 1);

            this.audioBuffer = [];
            this.accumulatedSamples = 0;
            this.silenceSamples = 0;
            this.hasSpokenInSegment = false;
            this.isListening = true;

            const sampleRatio = this.actualSampleRate / this.targetSampleRate;
            // 1.2 seconds of silence at native sample rate
            const silenceLimitSamples = Math.round(1.2 * this.actualSampleRate);
            // Minimum 0.6 seconds of speech before triggering transcription
            const minSpeechSamples = Math.round(0.6 * this.actualSampleRate);
            // Maximum 7 seconds before chunking continuous speech
            const maxSegmentSamples = Math.round(7.0 * this.actualSampleRate);

            this.processorNode.onaudioprocess = (e) => {
                if (!this.isListening) return;

                const inputChannel = e.inputBuffer.getChannelData(0);
                const frameCopy = new Float32Array(inputChannel.length);
                frameCopy.set(inputChannel);

                // Compute RMS volume
                let sum = 0;
                for (let i = 0; i < frameCopy.length; i++) {
                    sum += frameCopy[i] * frameCopy[i];
                }
                const rms = Math.sqrt(sum / frameCopy.length);

                this.audioBuffer.push(frameCopy);
                this.accumulatedSamples += frameCopy.length;

                if (rms > this.silenceThreshold) {
                    this.hasSpokenInSegment = true;
                    this.silenceSamples = 0;
                } else {
                    if (this.hasSpokenInSegment) {
                        this.silenceSamples += frameCopy.length;
                    }
                }

                // Check if we should segment and transcribe
                const shouldFlushSilence = this.hasSpokenInSegment &&
                    this.silenceSamples >= silenceLimitSamples &&
                    this.accumulatedSamples >= minSpeechSamples;

                const shouldFlushMax = this.hasSpokenInSegment &&
                    this.accumulatedSamples >= maxSegmentSamples;

                if (shouldFlushSilence || shouldFlushMax) {
                    this.flushCurrentSegment();
                }
            };

            // Connect nodes (mute through silent gain to avoid feedback loop)
            const silentGain = this.audioContext.createGain();
            silentGain.gain.value = 0;

            this.sourceNode.connect(this.processorNode);
            this.processorNode.connect(silentGain);
            silentGain.connect(this.audioContext.destination);

            if (this.dotNetRef) {
                this.dotNetRef.invokeMethodAsync('OnSpeechStarted');
            }
            return true;
        } catch (err) {
            console.error('[SpeechInterop] Error starting audio capture:', err);
            this.isListening = false;
            if (this.dotNetRef) {
                this.dotNetRef.invokeMethodAsync('OnSpeechError',
                    err.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this site in your browser, then press Start Speech again.'
                    : err.name === 'NotFoundError' ? 'No microphone was found.' : err.message || 'The microphone could not be started.');
            }
            return false;
        }
    },

    flushCurrentSegment: function () {
        if (this.audioBuffer.length === 0 || this.accumulatedSamples === 0) return;

        const totalLength = this.accumulatedSamples;
        const merged = new Float32Array(totalLength);
        let offset = 0;
        for (let i = 0; i < this.audioBuffer.length; i++) {
            merged.set(this.audioBuffer[i], offset);
            offset += this.audioBuffer[i].length;
        }

        // Reset buffer state
        this.audioBuffer = [];
        this.accumulatedSamples = 0;
        this.silenceSamples = 0;
        const hadSpeech = this.hasSpokenInSegment;
        this.hasSpokenInSegment = false;

        // Resample to 16,000 Hz if necessary
        const samples16k = this.resampleTo16k(merged, this.actualSampleRate);

        // Only send if had speech activity
        if (hadSpeech && samples16k.length > (0.4 * 16000) && (this.worker || this.isModelLoading)) {
            const reqId = ++this.requestIdCounter;
            const message = {
                type: 'transcribe',
                id: reqId,
                audio: samples16k,
                language: this.currentLanguage
            };
            this.pending.push(message);
            if (this.worker) this.worker.postMessage(message);
        }
    },

    resampleTo16k: function (audioBuffer, sourceRate) {
        if (sourceRate === 16000) return audioBuffer;
        const ratio = 16000 / sourceRate;
        const targetLength = Math.round(audioBuffer.length * ratio);
        const result = new Float32Array(targetLength);
        for (let i = 0; i < targetLength; i++) {
            const srcIndex = i / ratio;
            const indexLow = Math.floor(srcIndex);
            const indexHigh = Math.min(indexLow + 1, audioBuffer.length - 1);
            const weight = srcIndex - indexLow;
            result[i] = audioBuffer[indexLow] * (1 - weight) + audioBuffer[indexHigh] * weight;
        }
        return result;
    },

    stop: function () {
        if (!this.isListening) return;
        this.isListening = false;

        // Process any remaining audio
        if (this.hasSpokenInSegment && this.accumulatedSamples > 0) {
            this.flushCurrentSegment();
        }

        // Disconnect audio nodes
        if (this.processorNode) {
            this.processorNode.disconnect();
            this.processorNode.onaudioprocess = null;
            this.processorNode = null;
        }

        if (this.sourceNode) {
            this.sourceNode.disconnect();
            this.sourceNode = null;
        }

        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach(t => t.stop());
            this.mediaStream = null;
        }

        if (this.audioContext && this.audioContext.state !== 'closed') {
            this.audioContext.close().catch(() => {});
            this.audioContext = null;
        }

        this.audioBuffer = [];
        this.accumulatedSamples = 0;

        if (this.dotNetRef) {
            this.dotNetRef.invokeMethodAsync('OnSpeechEnded');
        }
    }
};
