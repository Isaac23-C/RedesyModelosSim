/**
 * Animation Layer for M/M/S Queue Simulation
 * Renders simulation events with visual pacing for human readability
 * Strictly separated from simulation engine
 */

class AnimationLayer {
    /**
     * @param {HTMLCanvasElement} canvas - Canvas element for rendering
     * @param {number} numServers - Number of servers to display
     * @param {MMSSimulator} simulator - Simulation engine instance
     */
    constructor(canvas, numServers, simulator) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.numServers = numServers;
        this.simulator = simulator;

        // Time scaling: 1 real second = 12 simulated seconds  
        // This is for clock display only, NOT for visual pacing
        this.TIME_SCALE = 12;

        // Visual pacing constants (independent of simulation speed)
        this.EVENT_BUDGET = 20; // Max events per second real
        this.MIN_TRANSITION_MS = 250; // Minimum duration for visual transitions
        this.MAX_INDIVIDUAL_QUEUE_DISPLAY = 40; // Max messages shown individually

        // Animation state
        this.animationStartTime = null;
        this.simulationStartTime = 0;
        this.currentSimTime = 0; // Current simulation time for rendering
        this.isPaused = false;
        this.pausedAt = 0;
        this.pausedSimTime = 0;

        // Event queue with visual pacing
        this.pendingVisualEvents = []; // Events waiting to be animated
        this.lastEventProcessedTime = 0; // Real time when last event was processed
        this.minEventInterval = 1000 / this.EVENT_BUDGET; // Milliseconds between events

        // Visual elements
        this.messages = new Map(); // messageId -> message visual state with transition info
        this.servers = Array.from({ length: numServers }, (_, i) => ({
            id: i,
            busy: false,
            currentMessage: null,
            serviceStartTime: 0,
            serviceEndTime: 0,
            totalServiceTime: 0,
            messagesProcessed: 0,
            // Visual transition state
            transitionProgress: 0,
            transitionStartRealTime: 0
        }));

        this.queue = [];
        this.maxQueueLengthSeen = 0;
        this.aggregatedEvents = {
            arrivals: 0,
            completions: 0
        };

        // Animation loop
        this.animationFrameId = null;

        // Message generation for continuous mode
        this.nextMessageGenerationTime = 0; // Simulation time for next message
        this.realTimeStarted = 0; // Real time when animation started

        // Layout constants
        this.QUEUE_AREA_HEIGHT = 150;
        this.SERVER_AREA_TOP = 200;
        this.SERVER_HEIGHT = 80;
        this.MESSAGE_SIZE = 20;
        this.MESSAGE_SPACING = 5;

        this.setupCanvas();
    }

    setupCanvas() {
        // Set canvas size
        this.canvas.width = 1200;
        this.canvas.height = Math.max(500, this.SERVER_AREA_TOP + this.numServers * (this.SERVER_HEIGHT + 20) + 50);

        // Enable high DPI rendering
        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.getBoundingClientRect();
        this.canvas.width = rect.width * dpr;
        this.canvas.height = rect.height * dpr;
        this.ctx.scale(dpr, dpr);

        // Set actual display size
        this.canvas.style.width = rect.width + 'px';
        this.canvas.style.height = rect.height + 'px';

        this.displayWidth = rect.width;
        this.displayHeight = rect.height;
    }

    /**
     * Start animation in continuous mode
     */
    start() {
        this.isPaused = false;
        this.animationStartTime = performance.now();
        this.realTimeStarted = this.animationStartTime;
        this.pausedSimTime = 0;
        this.currentSimTime = 0;
        this.simulationStartTime = 0;
        this.nextMessageGenerationTime = 0;
        this.lastEventProcessedTime = this.animationStartTime;

        this.simulator.startContinuous();
        this.animate();
    }

    /**
     * Pause animation
     */
    pause() {
        this.isPaused = true;
        this.pausedAt = performance.now();
        this.pausedSimTime = this.currentSimTime;
        this.simulator.stopContinuous();

        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    /**
     * Resume animation
     */
    resume() {
        if (!this.isPaused) return;
        this.isPaused = false;

        const pauseDuration = performance.now() - this.pausedAt;
        this.animationStartTime += pauseDuration;
        this.realTimeStarted += pauseDuration;

        this.simulator.startContinuous();
        this.animate();
    }

    /**
     * Reset animation
     */
    reset() {
        this.pause();
        this.messages.clear();
        this.queue = [];
        this.servers.forEach(s => {
            s.busy = false;
            s.currentMessage = null;
            s.serviceStartTime = 0;
            s.serviceEndTime = 0;
            s.totalServiceTime = 0;
            s.messagesProcessed = 0;
            s.transitionProgress = 0;
        });
        this.currentSimTime = 0;
        this.animationStartTime = null;
        this.maxQueueLengthSeen = 0;
        this.pendingVisualEvents = [];
        this.aggregatedEvents = { arrivals: 0, completions: 0 };

        this.simulator.reset();
        this.draw();
    }

    /**
     * Get current simulation time for display (with 12× scaling)
     * This affects the clock, not the visual pacing
     */
    getCurrentDisplayTime() {
        if (this.isPaused) return this.pausedSimTime;
        if (!this.animationStartTime) return 0;

        const realElapsed = (performance.now() - this.animationStartTime) / 1000;
        return realElapsed * this.TIME_SCALE;
    }

    /**
     * Generate message batches and queue visual events with pacing
     */
    generateAndQueueMessages(realTimeNow) {
        // Generate messages from simulator based on where we should be
        const displayTime = this.getCurrentDisplayTime();

        // Keep generating batches until we're ahead of display time
        while (this.simulator.currentSecond < displayTime && !this.simulator.stopRequested) {
            const batch = this.simulator.generateBatchForNextSecond();

            // Create visual events for entire batch
            for (const message of batch) {
                // Create visual events with pacing
                this.pendingVisualEvents.push({
                    type: 'arrival',
                    messageId: message.id,
                    simTime: message.arrivalTime,
                    burstSize: message.burstSize,
                    scheduledRealTime: null // Will be assigned when processed
                });

                this.pendingVisualEvents.push({
                    type: 'serviceStart',
                    messageId: message.id,
                    serverId: message.serverId,
                    serviceTime: message.serviceTime,
                    simTime: message.serviceStart,
                    scheduledRealTime: null
                });

                this.pendingVisualEvents.push({
                    type: 'serviceEnd',
                    messageId: message.id,
                    serverId: message.serverId,
                    simTime: message.completionTime,
                    scheduledRealTime: null
                });
            }
        }
    }

    /**
     * Process events with visual pacing (event budget)
     */
    processVisualEvents(realTimeNow) {
        // Check if we can process next event (respecting event budget)
        const timeSinceLastEvent = realTimeNow - this.lastEventProcessedTime;

        if (timeSinceLastEvent < this.minEventInterval) {
            return; // Too soon, respect event budget
        }

        // Process next pending event
        if (this.pendingVisualEvents.length > 0) {
            const event = this.pendingVisualEvents.shift();

            // Assign scheduled real time if not set
            if (event.scheduledRealTime === null) {
                event.scheduledRealTime = realTimeNow;
            }

            this.handleVisualEvent(event, realTimeNow);
            this.lastEventProcessedTime = realTimeNow;

            // Update current sim time for rendering
            this.currentSimTime = event.simTime;
        }
    }

    /**
     * Handle a single visual event with transitions
     */
    handleVisualEvent(event, realTimeNow) {
        switch (event.type) {
            case 'arrival':
                this.handleArrival(event, realTimeNow);
                break;
            case 'serviceStart':
                this.handleServiceStart(event, realTimeNow);
                break;
            case 'serviceEnd':
                this.handleServiceEnd(event, realTimeNow);
                break;
        }
    }

    handleArrival(event, realTimeNow) {
        const message = {
            id: event.messageId,
            state: 'queue',
            arrivalTime: event.simTime,
            serverId: null,
            transitionStartTime: realTimeNow,
            transitionProgress: 0
        };

        this.messages.set(event.messageId, message);

        // Visual pacing: animate entry to queue
        if (this.queue.length < this.MAX_INDIVIDUAL_QUEUE_DISPLAY) {
            this.queue.push(event.messageId);
        } else {
            // Aggregate into counter
            this.aggregatedEvents.arrivals++;
        }

        this.maxQueueLengthSeen = Math.max(this.maxQueueLengthSeen, this.queue.length + this.aggregatedEvents.arrivals);
    }

    handleServiceStart(event, realTimeNow) {
        const message = this.messages.get(event.messageId);
        if (!message) return;

        // Remove from queue (with minimum visual duration)
        const queueIndex = this.queue.indexOf(event.messageId);
        if (queueIndex !== -1) {
            this.queue.splice(queueIndex, 1);
        } else {
            // Was aggregated
            if (this.aggregatedEvents.arrivals > 0) {
                this.aggregatedEvents.arrivals--;
            }
        }

        // Transition to server
        message.state = 'service';
        message.serverId = event.serverId;
        message.transitionStartTime = realTimeNow;

        const server = this.servers[event.serverId];
        server.busy = true;
        server.currentMessage = event.messageId;
        server.serviceStartTime = event.simTime;
        server.serviceEndTime = event.simTime + event.serviceTime;
        server.totalServiceTime += event.serviceTime;
        server.transitionStartRealTime = realTimeNow;
        server.transitionProgress = 0;
    }

    handleServiceEnd(event, realTimeNow) {
        const message = this.messages.get(event.messageId);
        if (!message) return;

        message.state = 'completed';

        const server = this.servers[event.serverId];
        server.busy = false;
        server.currentMessage = null;
        server.messagesProcessed++;

        // Remove message after visual feedback
        setTimeout(() => {
            this.messages.delete(event.messageId);
        }, this.MIN_TRANSITION_MS);
    }

    /**
     * Main animation loop
     */
    animate() {
        if (this.isPaused) return;

        const realTimeNow = performance.now();

        // Generate messages to stay ahead
        this.generateAndQueueMessages(realTimeNow);

        // Process events with visual pacing
        this.processVisualEvents(realTimeNow);

        // Update visual transitions
        this.updateTransitions(realTimeNow);

        // Render
        this.draw();

        // Continue animation
        this.animationFrameId = requestAnimationFrame(() => this.animate());
    }

    /**
     * Update transition progress for smooth animations
     */
    updateTransitions(realTimeNow) {
        // Update server transitions
        this.servers.forEach(server => {
            if (server.busy && server.transitionStartRealTime > 0) {
                const elapsed = realTimeNow - server.transitionStartRealTime;
                const totalDuration = Math.max(
                    (server.serviceEndTime - server.serviceStartTime) * 1000 / this.TIME_SCALE,
                    this.MIN_TRANSITION_MS
                );
                server.transitionProgress = Math.min(elapsed / totalDuration, 1);
            }
        });

        // Update message transitions
        this.messages.forEach(message => {
            if (message.transitionStartTime > 0) {
                const elapsed = realTimeNow - message.transitionStartTime;
                message.transitionProgress = Math.min(elapsed / this.MIN_TRANSITION_MS, 1);
            }
        });
    }

    /**
     * Draw current state
     */
    draw() {
        const ctx = this.ctx;
        const width = this.displayWidth;
        const height = this.displayHeight;

        // Clear canvas
        ctx.fillStyle = '#0a0e27';
        ctx.fillRect(0, 0, width, height);

        // Draw title
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Simulación de Cola M/M/S', width / 2, 30);

        // Draw simulation clock (display time with 12× scaling)
        const displayTime = this.getCurrentDisplayTime();
        ctx.font = '18px "Inter", sans-serif';
        ctx.fillStyle = '#00ff88';
        ctx.fillText(`Tiempo Simulado: ${displayTime.toFixed(2)}s (${(displayTime / 60).toFixed(2)} min)`, width / 2, 60);

        // Draw queue
        this.drawQueue();

        // Draw servers
        this.drawServers();
    }

    drawQueue() {
        const ctx = this.ctx;
        const width = this.displayWidth;

        // Queue header
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 16px "Inter", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('Cola', 20, 100);

        // Queue count
        const totalInQueue = this.queue.length + this.aggregatedEvents.arrivals;
        ctx.fillStyle = '#00d4ff';
        ctx.font = '14px "Inter", sans-serif';
        ctx.fillText(`Mensajes en cola: ${totalInQueue}`, 20, 120);
        ctx.fillStyle = '#888';
        ctx.fillText(`Máximo visto: ${this.maxQueueLengthSeen}`, 20, 140);

        // Draw individual messages (up to MAX_INDIVIDUAL_QUEUE_DISPLAY)
        const startX = 200;
        const y = 110;
        const displayCount = Math.min(this.queue.length, this.MAX_INDIVIDUAL_QUEUE_DISPLAY);

        for (let i = 0; i < displayCount; i++) {
            const messageId = this.queue[i];
            const message = this.messages.get(messageId);
            const x = startX + i * (this.MESSAGE_SIZE + this.MESSAGE_SPACING);

            // Apply fade-in transition
            const alpha = message ? message.transitionProgress : 1;

            // Message circle
            ctx.globalAlpha = alpha;
            ctx.fillStyle = '#00d4ff';
            ctx.beginPath();
            ctx.arc(x, y, this.MESSAGE_SIZE / 2, 0, 2 * Math.PI);
            ctx.fill();

            // Message ID
            ctx.fillStyle = '#0a0e27';
            ctx.font = '10px "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(messageId.toString().slice(-2), x, y + 4);
            ctx.globalAlpha = 1;
        }

        // Show aggregated count if applicable
        if (this.aggregatedEvents.arrivals > 0 || this.queue.length > this.MAX_INDIVIDUAL_QUEUE_DISPLAY) {
            const x = startX + displayCount * (this.MESSAGE_SIZE + this.MESSAGE_SPACING);
            ctx.fillStyle = '#00d4ff';
            ctx.font = '14px "Inter", sans-serif';
            ctx.textAlign = 'left';
            const aggregatedTotal = this.aggregatedEvents.arrivals + Math.max(0, this.queue.length - this.MAX_INDIVIDUAL_QUEUE_DISPLAY);
            ctx.fillText(`+${aggregatedTotal} más`, x, y + 5);
        }
    }

    drawServers() {
        const ctx = this.ctx;
        const width = this.displayWidth;

        // Servers header
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 16px "Inter", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('Servidores', 20, this.SERVER_AREA_TOP - 10);

        this.servers.forEach((server, i) => {
            const y = this.SERVER_AREA_TOP + i * (this.SERVER_HEIGHT + 20);
            const serverWidth = width - 40;

            // Server background
            ctx.fillStyle = server.busy ? 'rgba(0, 136, 255, 0.1)' : 'rgba(0, 255, 136, 0.05)';
            ctx.fillRect(20, y, serverWidth, this.SERVER_HEIGHT);

            // Server border
            ctx.strokeStyle = server.busy ? '#0088ff' : '#00ff88';
            ctx.lineWidth = 2;
            ctx.strokeRect(20, y, serverWidth, this.SERVER_HEIGHT);

            // Server label
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 14px "Inter", sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(`Servidor ${i + 1}`, 30, y + 25);

            // Server status
            ctx.font = '12px "Inter", sans-serif';
            if (server.busy) {
                ctx.fillStyle = '#0088ff';
                ctx.fillText(`Procesando: MSG ${server.currentMessage}`, 30, y + 45);

                // Progress bar with smooth transition
                const progressBarY = y + 55;
                const progressBarWidth = serverWidth - 20;
                const progress = server.transitionProgress;

                // Progress bar background
                ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
                ctx.fillRect(30, progressBarY, progressBarWidth, 15);

                // Progress bar fill (smooth)
                ctx.fillStyle = '#0088ff';
                ctx.fillRect(30, progressBarY, progressBarWidth * progress, 15);

                // Progress percentage
                ctx.fillStyle = '#ffffff';
                ctx.font = '10px "Inter", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(`${(progress * 100).toFixed(0)}%`, 30 + progressBarWidth / 2, progressBarY + 11);
            } else {
                ctx.fillStyle = '#00ff88';
                ctx.fillText('Inactivo', 30, y + 45);
            }

            // Server statistics
            ctx.font = '11px "Inter", sans-serif';
            ctx.textAlign = 'right';
            ctx.fillStyle = '#888';
            ctx.fillText(`Procesados: ${server.messagesProcessed}`, width - 30, y + 25);

            const utilization = this.currentSimTime > 0 ? (server.totalServiceTime / this.currentSimTime * 100) : 0;
            ctx.fillText(`Utilización: ${utilization.toFixed(1)}%`, width - 30, y + 45);
        });
    }

    /**
     * Get current animation statistics
     */
    getStats() {
        return {
            queueLength: this.queue.length + this.aggregatedEvents.arrivals,
            maxQueueLength: this.maxQueueLengthSeen,
            messagesProcessed: this.simulator.messageCounter,
            currentSimTime: this.currentSimTime,
            servers: this.servers.map(s => ({
                busy: s.busy,
                messagesProcessed: s.messagesProcessed,
                utilization: this.currentSimTime > 0
                    ? s.totalServiceTime / this.currentSimTime
                    : 0
            }))
        };
    }
}

// Export for use in browser
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AnimationLayer };
}
