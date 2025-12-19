/**
 * Lógica Principal de Aplicación para Simulador M/M/S
 * Conecta UI, motor de simulación y capa de animación
 */

class MMSApp {
    constructor() {
        // Elementos DOM
        this.canvas = document.getElementById('simulationCanvas');
        this.controls = {
            numServers: document.getElementById('numServers'),
            burstMin: document.getElementById('burstMin'),
            burstMax: document.getElementById('burstMax'),
            capacityMode: document.getElementById('capacityMode'),
            totalCapacity: document.getElementById('totalCapacity'),
            serviceRatePerServer: document.getElementById('serviceRatePerServer'),
            seed: document.getElementById('seed'),
            startBtn: document.getElementById('startBtn'),
            pauseBtn: document.getElementById('pauseBtn'),
            resetBtn: document.getElementById('resetBtn'),
            exportBtn: document.getElementById('exportBtn')
        };

        // Elementos de visualización de métricas
        this.metricsElements = {
            totalMessages: document.getElementById('totalMessages'),
            simTime: document.getElementById('simTime'),
            throughput: document.getElementById('throughput'),
            currentQueue: document.getElementById('currentQueue'),
            maxQueue: document.getElementById('maxQueue')
        };

        // Contenedor de detalles de servidores
        this.serverDetailsContainer = document.getElementById('serverDetails');

        // Estado
        this.simulator = null;
        this.animation = null;
        this.isRunning = false;
        this.autoStopTimer = null;
        this.AUTO_STOP_DURATION = 5 * 60 * 1000; // 5 minutos en millisegundos
        this.metricsUpdateInterval = null;

        this.setupEventListeners();
        this.updateCapacityInputs();
    }

    setupEventListeners() {
        // Alternar modo de capacidad
        this.controls.capacityMode.addEventListener('change', () => {
            this.updateCapacityInputs();
        });

        // Botones de control
        this.controls.startBtn.addEventListener('click', () => this.start());
        this.controls.pauseBtn.addEventListener('click', () => this.pause());
        this.controls.resetBtn.addEventListener('click', () => this.reset());
        this.controls.exportBtn.addEventListener('click', () => this.exportToCSV());

        // Generador de semilla aleatoria
        document.getElementById('randomSeedBtn').addEventListener('click', () => {
            this.controls.seed.value = Math.floor(Math.random() * 1000000);
        });
    }

    updateCapacityInputs() {
        const mode = this.controls.capacityMode.value;

        if (mode === 'total') {
            this.controls.totalCapacity.disabled = false;
            this.controls.serviceRatePerServer.disabled = true;
            document.getElementById('totalCapacityGroup').style.opacity = '1';
            document.getElementById('serviceRateGroup').style.opacity = '0.5';
        } else {
            this.controls.totalCapacity.disabled = true;
            this.controls.serviceRatePerServer.disabled = false;
            document.getElementById('totalCapacityGroup').style.opacity = '0.5';
            document.getElementById('serviceRateGroup').style.opacity = '1';
        }
    }

    getParameters() {
        const S = parseInt(this.controls.numServers.value);
        const burstMin = parseInt(this.controls.burstMin.value);
        const burstMax = parseInt(this.controls.burstMax.value);
        const seed = parseInt(this.controls.seed.value);

        let mu;
        if (this.controls.capacityMode.value === 'total') {
            const totalCapacity = parseFloat(this.controls.totalCapacity.value);
            mu = totalCapacity / S;
        } else {
            mu = parseFloat(this.controls.serviceRatePerServer.value);
        }

        return { S, burstMin, burstMax, mu, seed, continuous: true };
    }

    validateParameters() {
        const params = this.getParameters();

        if (params.S < 1) {
            alert('El número de servidores debe ser al menos 1');
            return false;
        }

        if (params.burstMin < 1) {
            alert('La ráfaga mínima debe ser al menos 1 mensaje/segundo');
            return false;
        }

        if (params.burstMax < params.burstMin) {
            alert('La ráfaga máxima debe ser mayor o igual que la mínima');
            return false;
        }

        if (params.mu <= 0) {
            alert('La tasa de servicio debe ser positiva');
            return false;
        }

        // Info about capacity vs burst (non-blocking)
        const avgBurst = (params.burstMin + params.burstMax) / 2;
        const totalCapacity = params.S * params.mu;

        if (avgBurst > totalCapacity) {
            console.warn(`⚠️ Ráfaga promedio (${avgBurst.toFixed(1)} msg/s) > capacidad (${totalCapacity.toFixed(1)} msg/s) - La cola crecerá en promedio`);
        }

        return true;
    }

    start() {
        if (!this.validateParameters()) return;

        if (this.isRunning && this.animation && !this.animation.isPaused) {
            // Ya está corriendo
            return;
        }

        if (this.animation && this.animation.isPaused) {
            // Reanudar
            this.animation.resume();
            this.updateControlButtons(true);
            this.startMetricsUpdate();
            return;
        }

        // Iniciar nueva simulación
        const params = this.getParameters();

        // Deshabilitar inputs de parámetros durante simulación
        this.setParameterInputsEnabled(false);

        // Crear simulador en modo continuo
        this.simulator = new MMSSimulator(params);

        console.log('Iniciando simulación con parámetros:', params);

        // Inicializar animación
        this.animation = new AnimationLayer(this.canvas, params.S, this.simulator);

        // Iniciar animación
        this.animation.start();
        this.isRunning = true;
        this.updateControlButtons(true);

        // Iniciar actualización de métricas
        this.startMetricsUpdate();

        // Configurar auto-detención a 5 minutos
        this.startAutoStopTimer();
    }

    pause() {
        if (this.animation && !this.animation.isPaused) {
            this.animation.pause();
            this.updateControlButtons(false);
            this.stopMetricsUpdate();

            // Pausar el timer de auto-stop
            if (this.autoStopTimer) {
                clearTimeout(this.autoStopTimer);
                this.autoStopTimer = null;
            }
        }
    }

    reset() {
        if (this.animation) {
            this.animation.reset();
        }

        this.isRunning = false;
        this.simulator = null;
        this.animation = null;
        this.clearMetrics();
        this.updateControlButtons(false);
        this.setParameterInputsEnabled(true);
        this.stopMetricsUpdate();

        // Disable export button on reset
        this.controls.exportBtn.disabled = true;

        // Cancelar auto-stop
        if (this.autoStopTimer) {
            clearTimeout(this.autoStopTimer);
            this.autoStopTimer = null;
        }
    }

    startAutoStopTimer() {
        // Limpiar temporizador existente
        if (this.autoStopTimer) {
            clearTimeout(this.autoStopTimer);
        }

        // Configurar auto-detención a 5 minutos
        this.autoStopTimer = setTimeout(() => {
            console.log('Auto-detención: 5 minutos alcanzados');
            this.autoStop();
        }, this.AUTO_STOP_DURATION);
    }

    autoStop() {
        if (!this.isRunning) return;

        // Pausar la simulación
        if (this.animation) {
            this.animation.pause();
        }

        this.isRunning = false;
        this.updateControlButtons(false);
        this.stopMetricsUpdate();

        // Mostrar mensaje al usuario
        alert(
            'La simulación se ha detenido automáticamente después de 5 minutos.\n\n' +
            'Las métricas actuales están congeladas en el panel.\n' +
            'Puede reanudar o reiniciar la simulación.'
        );
    }

    startMetricsUpdate() {
        // Actualizar métricas cada 500ms
        this.metricsUpdateInterval = setInterval(() => {
            this.updateLiveMetrics();
        }, 500);
    }

    stopMetricsUpdate() {
        if (this.metricsUpdateInterval) {
            clearInterval(this.metricsUpdateInterval);
            this.metricsUpdateInterval = null;
        }
    }

    updateLiveMetrics() {
        if (!this.animation || !this.simulator) return;

        const stats = this.animation.getStats();

        // Actualizar métricas en tiempo real
        this.metricsElements.totalMessages.textContent = stats.messagesProcessed;

        const simTimeSec = stats.currentSimTime;
        this.metricsElements.simTime.textContent =
            `${simTimeSec.toFixed(2)}s (${(simTimeSec / 60).toFixed(2)} min)`;

        const throughput = simTimeSec > 0 ? stats.messagesProcessed / simTimeSec : 0;
        this.metricsElements.throughput.textContent = throughput.toFixed(3);

        this.metricsElements.currentQueue.textContent = stats.queueLength;
        this.metricsElements.maxQueue.textContent = stats.maxQueueLength;

        // Actualizar detalles de servidores
        this.updateServerDetails(stats.servers);
    }

    updateServerDetails(servers) {
        this.serverDetailsContainer.innerHTML = '';

        servers.forEach((server, i) => {
            const serverDiv = document.createElement('div');
            serverDiv.className = 'server-detail';

            const utilPercent = (server.utilization * 100).toFixed(2);
            const idlePercent = ((1 - server.utilization) * 100).toFixed(2);
            const status = server.busy ? 'Ocupado' : 'Inactivo';
            const statusClass = server.busy ? 'busy' : 'idle';

            serverDiv.innerHTML = `
        <div class="server-detail-header">Servidor ${i + 1}</div>
        <div class="server-detail-row">
          <span>Estado:</span>
          <span class="value ${statusClass}">${status}</span>
        </div>
        <div class="server-detail-row">
          <span>Procesados:</span>
          <span class="value">${server.messagesProcessed}</span>
        </div>
        <div class="server-detail-row">
          <span>Utilización:</span>
          <span class="value">${utilPercent}%</span>
        </div>
        <div class="server-detail-row">
          <span>Inactivo:</span>
          <span class="value">${idlePercent}%</span>
        </div>
      `;

            this.serverDetailsContainer.appendChild(serverDiv);
        });
    }

    updateControlButtons(running) {
        this.controls.startBtn.disabled = running;
        this.controls.pauseBtn.disabled = !running;
        this.controls.resetBtn.disabled = !this.animation;

        // Enable export if simulation has started (even if paused/running)
        this.controls.exportBtn.disabled = !this.simulator || this.simulator.messages.length === 0;
    }

    setParameterInputsEnabled(enabled) {
        this.controls.numServers.disabled = !enabled;
        this.controls.arrivalRate.disabled = !enabled;
        this.controls.capacityMode.disabled = !enabled;
        this.controls.seed.disabled = !enabled;
        this.updateCapacityInputs();
    }

    clearMetrics() {
        Object.values(this.metricsElements).forEach(el => {
            el.textContent = '-';
        });
        this.serverDetailsContainer.innerHTML = '';
    }

    exportToCSV() {
        if (!this.simulator || this.simulator.messages.length === 0) {
            alert("No hay datos para exportar.");
            return;
        }

        const messages = this.simulator.messages;
        const headers = [
            "ID Mensaje",
            "Tiempo Llegada (s)",
            "Inicio Servicio (s)",
            "Tiempo Servicio (s)",
            "Fin Servicio (s)",
            "Tiempo en Cola (s)",
            "Tiempo en Sistema (s)",
            "ID Servidor",
            "Tamaño Ráfaga"
        ];

        let csvContent = "data:text/csv;charset=utf-8," + headers.join(",") + "\n";

        messages.forEach(msg => {
            const row = [
                msg.id,
                msg.arrivalTime.toFixed(4),
                msg.serviceStart.toFixed(4),
                msg.serviceTime.toFixed(4),
                msg.completionTime.toFixed(4),
                msg.waitingTime.toFixed(4),
                msg.systemTime.toFixed(4),
                msg.serverId + 1, // 1-indexed for user friendly output
                msg.burstSize || 1
            ];
            csvContent += row.join(",") + "\n";
        });

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);

        // Filename with timestamp
        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        link.setAttribute("download", `simulacion_mms_${timestamp}.csv`);

        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
}

// Inicializar app cuando DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
    const app = new MMSApp();
    window.mmsApp = app; // Exponer para debugging

    // Mostrar mensaje de bienvenida
    console.log('%c Simulador de Cola M/M/S ', 'background: #0088ff; color: white; font-size: 16px; padding: 5px;');
    console.log('Listo para simular sistemas de colas de tráfico SMS');
    console.log('Auto-detención configurada: 5 minutos');
});
