/**
 * M/M/S Queue Simulation Engine
 * Discrete event simulator for SMS traffic with homogeneous servers
 */

/**
 * Seeded Random Number Generator using Linear Congruential Generator (LCG)
 * Ensures reproducibility across simulation runs
 */
class SeededRandom {
    constructor(seed) {
        this.seed = seed % 2147483647;
        if (this.seed <= 0) this.seed += 2147483646;
    }

    /**
     * Generate next random number in [0, 1)
     * Uses LCG: seed = (a * seed + c) mod m
     */
    next() {
        this.seed = (this.seed * 16807) % 2147483647;
        return (this.seed - 1) / 2147483646;
    }
}

/**
 * Generate exponentially distributed random variable using inverse transform
 * @param {number} lambda - Rate parameter (1/mean)
 * @param {number} u - Uniform random number in (0, 1)
 * @returns {number} Exponentially distributed value
 */
function exponential(lambda, u) {
    return -Math.log(1 - u) / lambda;
}

/**
 * Calculate percentile from sorted array
 * @param {number[]} sortedArray - Sorted array of values
 * @param {number} percentile - Percentile to calculate (0-100)
 * @returns {number} Percentile value
 */
function calculatePercentile(sortedArray, percentile) {
    if (sortedArray.length === 0) return 0;
    const index = (percentile / 100) * (sortedArray.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;

    if (upper >= sortedArray.length) return sortedArray[sortedArray.length - 1];
    return sortedArray[lower] * (1 - weight) + sortedArray[upper] * weight;
}

/**
 * M/M/S Queue Simulator
 * Implements discrete event simulation with exact Excel logic replication
 */
class MMSSimulator {
    /**
     * @param {Object} config - Simulation configuration
     * @param {number} config.S - Number of homogeneous servers
     * @param {number} config.mu - Service rate per server in TPS (messages per second)
     * @param {number} config.seed - Random seed for reproducibility
     * @param {boolean} config.continuous - If true, generate events continuously (no limit)
     * @param {number} config.burstMin - Minimum messages per second (batch arrivals)
     * @param {number} config.burstMax - Maximum messages per second (batch arrivals)
     */
    constructor(config) {
        this.S = config.S;
        this.mu = config.mu;
        this.continuous = config.continuous || false;

        // Batch arrivals configuration
        this.burstMin = config.burstMin || 1;
        this.burstMax = config.burstMax || 10;

        // Initialize RNG with seed
        this.rng = new SeededRandom(config.seed);

        // Server states: F[j] = finish time of last message served by server j
        this.serverFinishTimes = new Array(this.S).fill(0);

        // Server statistics
        this.serverServiceTimes = new Array(this.S).fill(0); // Sum of service times per server
        this.serverIdleTimes = new Array(this.S).fill(0);    // Sum of idle times per server

        // Message records
        this.messages = [];

        // Event subscribers
        this.subscribers = [];

        // Simulation state
        this.currentTime = 0;
        this.queueLengthOverTime = []; // Track queue length at each event

        // Continuous mode state
        this.messageCounter = 0;
        this.currentSecond = 0; // Current simulated second
        this.isRunning = false;
        this.stopRequested = false;

        // Pending arrivals for current second (batch arrivals)
        this.pendingArrivals = [];
    }

    /**
     * Subscribe to simulation events
     * @param {Function} callback - Called with event object
     */
    subscribe(callback) {
        this.subscribers.push(callback);
    }

    /**
     * Emit event to all subscribers
     * @param {Object} event - Event object
     */
    emit(event) {
        this.subscribers.forEach(cb => cb(event));
    }

    /**
     * Run the complete simulation
     * @returns {Object} Simulation results with metrics
     */
    run() {
        let previousArrivalTime = 0;

        for (let i = 0; i < this.numMessages; i++) {
            // Generate interarrival time using exponential distribution
            const u = this.rng.next();
            const interarrivalTime = exponential(this.lambda, u);
            const arrivalTime = previousArrivalTime + interarrivalTime;

            // Generate service time using exponential distribution
            const v = this.rng.next();
            const serviceTime = exponential(this.mu, v);

            // Find server with minimum finish time (Excel logic: argmin F[j])
            let minFinishTime = this.serverFinishTimes[0];
            let selectedServer = 0;

            for (let j = 1; j < this.S; j++) {
                if (this.serverFinishTimes[j] < minFinishTime) {
                    minFinishTime = this.serverFinishTimes[j];
                    selectedServer = j;
                }
            }

            // Calculate service start time: S[i] = max(A[i], F[j*])
            const serviceStart = Math.max(arrivalTime, this.serverFinishTimes[selectedServer]);

            // Calculate waiting time in queue: Wq[i] = S[i] - A[i]
            const waitingTime = serviceStart - arrivalTime;

            // Calculate completion time: C[i] = S[i] + ST[i]
            const completionTime = serviceStart + serviceTime;

            // Calculate total time in system: Ws[i] = C[i] - A[i]
            const systemTime = completionTime - arrivalTime;

            // Calculate idle time for selected server
            // Idle[i] = max(0, S[i] - F_previous[j*])
            const idleTime = Math.max(0, serviceStart - this.serverFinishTimes[selectedServer]);

            // Update server state
            const previousFinishTime = this.serverFinishTimes[selectedServer];
            this.serverFinishTimes[selectedServer] = completionTime;

            // Update server statistics
            this.serverServiceTimes[selectedServer] += serviceTime;
            this.serverIdleTimes[selectedServer] += idleTime;

            // Record message
            const message = {
                id: i + 1,
                arrivalTime: arrivalTime,
                serviceStart: serviceStart,
                serviceTime: serviceTime,
                completionTime: completionTime,
                waitingTime: waitingTime,
                systemTime: systemTime,
                serverId: selectedServer,
                idleTime: idleTime
            };

            this.messages.push(message);

            // Emit events
            this.emit({
                type: 'arrival',
                time: arrivalTime,
                messageId: i + 1
            });

            this.emit({
                type: 'serviceStart',
                time: serviceStart,
                messageId: i + 1,
                serverId: selectedServer,
                serviceTime: serviceTime
            });

            this.emit({
                type: 'serviceEnd',
                time: completionTime,
                messageId: i + 1,
                serverId: selectedServer
            });

            previousArrivalTime = arrivalTime;
            this.currentTime = completionTime;
        }

        return this.collectMetrics();
    }

    /**
     * Generate batch of arrivals for next second (batch arrivals model)
     * @returns {Array} Array of message objects for current second
     */
    generateBatchForNextSecond() {
        // Determine how many messages arrive in this second (uniform distribution)
        const numArrivals = Math.floor(this.rng.next() * (this.burstMax - this.burstMin + 1)) + this.burstMin;

        // All messages in this batch arrive at the start of this second
        const arrivalTime = this.currentSecond;

        const batch = [];

        for (let i = 0; i < numArrivals; i++) {
            // Generate service time using exponential distribution
            const v = this.rng.next();
            const serviceTime = exponential(this.mu, v);

            // Find server with minimum finish time (Excel logic: argmin F[j])
            let minFinishTime = this.serverFinishTimes[0];
            let selectedServer = 0;

            for (let j = 1; j < this.S; j++) {
                if (this.serverFinishTimes[j] < minFinishTime) {
                    minFinishTime = this.serverFinishTimes[j];
                    selectedServer = j;
                }
            }

            // Calculate service start time: S[i] = max(A[i], F[j*])
            const serviceStart = Math.max(arrivalTime, this.serverFinishTimes[selectedServer]);

            // Calculate waiting time in queue: Wq[i] = S[i] - A[i]
            const waitingTime = serviceStart - arrivalTime;

            // Calculate completion time: C[i] = S[i] + ST[i]
            const completionTime = serviceStart + serviceTime;

            // Calculate total time in system: Ws[i] = C[i] - A[i]
            const systemTime = completionTime - arrivalTime;

            // Calculate idle time for selected server
            const idleTime = Math.max(0, serviceStart - this.serverFinishTimes[selectedServer]);

            // Update server state
            this.serverFinishTimes[selectedServer] = completionTime;

            // Update server statistics
            this.serverServiceTimes[selectedServer] += serviceTime;
            this.serverIdleTimes[selectedServer] += idleTime;

            // Record message
            const message = {
                id: this.messageCounter + 1,
                arrivalTime: arrivalTime,
                serviceStart: serviceStart,
                serviceTime: serviceTime,
                completionTime: completionTime,
                waitingTime: waitingTime,
                systemTime: systemTime,
                serverId: selectedServer,
                idleTime: idleTime,
                burstSize: numArrivals // Track burst size for metrics
            };

            this.messages.push(message);
            this.messageCounter++;
            this.currentTime = Math.max(this.currentTime, completionTime);

            batch.push(message);
        }

        // Advance to next second
        this.currentSecond++;

        return batch;
    }

    /**
     * Start continuous simulation
     */
    startContinuous() {
        this.isRunning = true;
        this.stopRequested = false;
    }

    /**
     * Stop continuous simulation
     */
    stopContinuous() {
        this.isRunning = false;
        this.stopRequested = true;
    }

    /**
     * Reset simulation state
     */
    reset() {
        this.serverFinishTimes.fill(0);
        this.serverServiceTimes.fill(0);
        this.serverIdleTimes.fill(0);
        this.messages = [];
        this.currentTime = 0;
        this.messageCounter = 0;
        this.currentSecond = 0;
        this.isRunning = false;
        this.stopRequested = false;
        this.pendingArrivals = [];
    }

    /**
     * Calculate aggregate metrics from simulation
     * @returns {Object} Metrics object
     */
    collectMetrics() {
        const n = this.messages.length;

        // Sort waiting times and system times for percentile calculations
        const waitingTimes = this.messages.map(m => m.waitingTime).sort((a, b) => a - b);
        const systemTimes = this.messages.map(m => m.systemTime).sort((a, b) => a - b);

        // Calculate averages
        const avgWaitingTime = waitingTimes.reduce((sum, w) => sum + w, 0) / n;
        const avgSystemTime = systemTimes.reduce((sum, w) => sum + w, 0) / n;
        const avgServiceTime = this.messages.reduce((sum, m) => sum + m.serviceTime, 0) / n;

        // Calculate percentiles
        const p50Wq = calculatePercentile(waitingTimes, 50);
        const p95Wq = calculatePercentile(waitingTimes, 95);
        const p99Wq = calculatePercentile(waitingTimes, 99);

        const p50Ws = calculatePercentile(systemTimes, 50);
        const p95Ws = calculatePercentile(systemTimes, 95);
        const p99Ws = calculatePercentile(systemTimes, 99);

        // Total simulation time
        const totalSimTime = this.messages[n - 1].completionTime;

        // Calculate server utilization and idle percentages
        const utilization = this.serverServiceTimes.map(st => st / totalSimTime);
        const idlePercentage = this.serverIdleTimes.map(it => it / totalSimTime);

        // Average utilization across all servers
        const avgUtilization = utilization.reduce((sum, u) => sum + u, 0) / this.S;
        const avgIdlePercentage = idlePercentage.reduce((sum, i) => sum + i, 0) / this.S;

        // Calculate queue length statistics
        // For each message, calculate how many messages are in queue when it arrives
        const queueLengths = [];
        for (let i = 0; i < n; i++) {
            const msg = this.messages[i];
            // Count messages that arrived before this one but haven't started service yet
            let queueLength = 0;
            for (let j = 0; j < i; j++) {
                const prevMsg = this.messages[j];
                if (prevMsg.arrivalTime <= msg.arrivalTime && prevMsg.serviceStart > msg.arrivalTime) {
                    queueLength++;
                }
            }
            queueLengths.push(queueLength);
        }

        const maxQueueLength = Math.max(...queueLengths, 0);
        const avgQueueLength = queueLengths.reduce((sum, q) => sum + q, 0) / n;

        // Throughput in TPS
        const throughput = n / totalSimTime;

        return {
            // Summary statistics
            numMessages: n,
            totalSimTime: totalSimTime,
            throughput: throughput,

            // Waiting time metrics (in seconds)
            avgWaitingTime: avgWaitingTime,
            p50Wq: p50Wq,
            p95Wq: p95Wq,
            p99Wq: p99Wq,

            // System time metrics (in seconds)
            avgSystemTime: avgSystemTime,
            p50Ws: p50Ws,
            p95Ws: p95Ws,
            p99Ws: p99Ws,

            // Service time
            avgServiceTime: avgServiceTime,

            // Queue statistics
            maxQueueLength: maxQueueLength,
            avgQueueLength: avgQueueLength,

            // Server metrics
            utilization: utilization,
            idlePercentage: idlePercentage,
            avgUtilization: avgUtilization,
            avgIdlePercentage: avgIdlePercentage,

            // Server details
            serverServiceTimes: this.serverServiceTimes,
            serverIdleTimes: this.serverIdleTimes,

            // Raw data
            messages: this.messages
        };
    }

    /**
     * Get current simulation state
     * @returns {Object} Current state
     */
    getState() {
        return {
            currentTime: this.currentTime,
            serverFinishTimes: [...this.serverFinishTimes],
            messagesProcessed: this.messages.length
        };
    }
}

// Export for use in browser
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MMSSimulator, SeededRandom, exponential };
}
