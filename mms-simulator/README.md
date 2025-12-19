# M/M/S Queue Simulator

Sistema de simulación de colas M/M/S para tráfico de SMS con animación en tiempo real y análisis de métricas de desempeño.

## 🎯 Características

- **Simulación de eventos discretos** mensaje por mensaje
- **Modelo M/M/S completo** con S servidores homogéneos
- **Animación en tiempo real** con factor de escala 12× (5 segundos reales = 1 minuto simulado)
- **Generación aleatoria reproducible** con semillas para resultados determinísticos
- **Métricas completas** de latencia, utilización y cola
- **Interfaz premium** con visualización clara de colas y servidores
- **Documentación integrada** sobre teoría de colas y fórmulas

## 🚀 Inicio Rápido

1. **Abrir el simulador:**
   ```bash
   cd mms-simulator
   open index.html
   ```
   O simplemente hacer doble clic en `index.html`

2. **Configurar parámetros:**
   - Número de servidores (S): 3
   - Tasa de llegada (λ): 2.5 TPS
   - Capacidad total: 9 TPS (μ = 3 TPS por servidor)
   - Mensajes a simular: 500
   - Semilla: 12345

3. **Iniciar simulación:**
   - Click en "▶ Start Simulation"
   - Observar la animación en tiempo real
   - Revisar métricas de desempeño

## 📊 Modelo M/M/S

### Definición

El modelo M/M/S es un sistema de colas con:

- **M (Markoviano):** Llegadas siguen proceso de Poisson con tasa λ
- **M (Markoviano):** Tiempos de servicio exponenciales con tasa μ
- **S:** Número de servidores idénticos en paralelo

### ¿Por qué Distribución Exponencial?

La distribución exponencial tiene la **propiedad sin memoria** (memoryless property):

```
P(T > s + t | T > s) = P(T > t)
```

Esto significa que la probabilidad de que un evento ocurra en el próximo intervalo es independiente del tiempo ya transcurrido. Esta propiedad modela fielmente muchos procesos del mundo real:

- Llegadas de mensajes SMS
- Tiempos de procesamiento de transacciones
- Fallos de componentes electrónicos

### Generación de Números Aleatorios

El simulador usa el **Método de la Transformada Inversa** para generar variables aleatorias exponenciales:

#### Para tiempos entre llegadas:
```
u ~ Uniform(0,1)
Δt = -ln(1 - u) / λ
Tiempo de llegada: A[i] = A[i-1] + Δt[i]
```

#### Para tiempos de servicio:
```
v ~ Uniform(0,1)
ST = -ln(1 - v) / μ
```

**Justificación matemática:**

Si X ~ Exponential(λ), entonces F(x) = 1 - e^(-λx)

Aplicando la transformada inversa: X = F^(-1)(U) = -ln(1-U)/λ

### Lógica de Asignación de Servidores

El simulador replica exactamente la lógica de Excel:

1. Cada servidor j mantiene su tiempo de terminación F[j]
2. Para cada mensaje que llega en el tiempo A[i]:
   - Seleccionar servidor: **j\* = argmin(F[j])**
   - Inicio de servicio: **S[i] = max(A[i], F[j\*])**
   - Tiempo en cola: **Wq[i] = S[i] - A[i]**
   - Tiempo de servicio: **ST[i] ~ Exponential(μ)**
   - Tiempo de terminación: **C[i] = S[i] + ST[i]**
   - Tiempo de ocio: **Idle[i] = max(0, S[i] - F_prev[j\*])**
3. Actualizar estado del servidor: **F[j\*] = C[i]**

**Servidores no seleccionados:** Sus tiempos F[j] permanecen sin cambio (exactamente como en Excel).

## 📈 Métricas del Sistema

### Métricas por Mensaje

Para cada mensaje i, el simulador registra:

- **A[i]:** Tiempo de llegada
- **S[i]:** Inicio de servicio
- **ST[i]:** Tiempo de servicio
- **C[i]:** Tiempo de completación
- **Wq[i]:** Tiempo de espera en cola = S[i] - A[i]
- **Ws[i]:** Tiempo total en sistema = C[i] - A[i]
- **Servidor asignado**
- **Idle[i]:** Tiempo de ocio del servidor

**Identidad fundamental:** Ws[i] = Wq[i] + ST[i]

### Métricas Agregadas

#### Latencias

- **Wq promedio:** Tiempo promedio de espera en cola
- **Ws promedio:** Tiempo promedio total en sistema
- **Percentiles (p50, p95, p99):**
  - p50 (mediana): 50% de mensajes con latencia menor
  - p95: 95% de mensajes con latencia menor (tail latency)
  - p99: 99% de mensajes con latencia menor (peor caso)

#### Utilización y Capacidad

- **Utilización por servidor:**
  ```
  Utilization[j] = Σ(Service Times[j]) / Total Simulation Time
  ```

- **Porcentaje de ocio por servidor:**
  ```
  Idle%[j] = Σ(Idle Times[j]) / Total Simulation Time
  ```

**Nota:** Utilization[j] + Idle%[j] ≠ 100% necesariamente, ya que puede haber overlap en el tiempo.

#### Cola

- **Longitud máxima de cola:** Máximo número de mensajes esperando simultáneamente
- **Longitud promedio de cola:** Promedio de mensajes en cola

#### Throughput

```
Throughput = Total Messages / Total Simulation Time (TPS)
```

## ⚙️ Configuración de Parámetros

### Número de Servidores (S)

Número de servidores homogéneos procesando mensajes en paralelo.

**Recomendaciones:**
- S = 1: Sistema M/M/1 (un solo servidor)
- S = 2-5: Sistemas pequeños
- S > 10: Sistemas de alta capacidad

### Tasa de Llegada (λ)

Mensajes por segundo (TPS) que llegan al sistema.

**Ejemplo:** λ = 2.5 significa que llegan 2.5 mensajes/segundo en promedio.

### Capacidad de Servicio

Dos modos de configuración:

#### 1. Capacidad Total del Sistema
```
TPS total = S × μ
μ = TPS total / S
```
**Ejemplo:** Con S=3 y capacidad total 9 TPS → μ = 3 TPS por servidor

#### 2. Tasa de Servicio por Servidor (μ)
```
Capacidad total = S × μ
```
**Ejemplo:** Con S=3 y μ=3 TPS → Capacidad total = 9 TPS

**Importante:** Todos los servidores son idénticos (homogéneos) con la misma tasa μ.

### Carga del Sistema (ρ)

La carga o intensidad de tráfico determina el comportamiento del sistema:

```
ρ = λ / (S × μ)
```

**Regiones de operación:**

| ρ | Comportamiento | Características |
|---|---|---|
| < 0.7 | Baja carga | Wq ≈ 0, baja utilización, respuesta rápida |
| 0.7-0.9 | Carga moderada | Algo de espera, buena utilización |
| 0.9-1.0 | Alta carga | Espera significativa, alta utilización |
| ≥ 1.0 | **Sobrecarga** | ⚠️ Cola crece indefinidamente (inestable) |

**Condición de estabilidad:** λ < S × μ (o equivalentemente, ρ < 1)

### Número de Mensajes

Cantidad de mensajes a simular. 

**Recomendaciones:**
- 100-500: Pruebas rápidas
- 1000-5000: Análisis detallado
- 10000+: Estudios estadísticos rigurosos

### Semilla Aleatoria (Seed)

Valor inicial del generador de números aleatorios.

**Uso:**
- **Misma semilla:** Resultados idénticos (reproducibilidad)
- **Diferentes semillas:** Variabilidad estadística

**Ejemplo de reproducibilidad:**
```javascript
Corrida 1: S=3, λ=2.5, μ=3, mensajes=500, seed=12345
Corrida 2: S=3, λ=2.5, μ=3, mensajes=500, seed=12345
→ Métricas exactamente iguales
```

## 🎬 Animación y Escalado de Tiempo

### Factor de Escala 12×

La animación muestra el tiempo simulado escalado:

```
1 segundo real = 12 segundos simulados
5 segundos reales = 1 minuto simulado
```

**Implementación:**
- **Motor de simulación:** Ejecuta eventos discretos lo más rápido posible (tiempo simulado)
- **Capa de animación:** Renderiza a 60 FPS aplicando factor de escala (tiempo real)
- **Desacoplamiento:** Simulación y animación son independientes

### Visualización

#### Cola
- Mensajes en espera mostrados como círculos
- Contador de mensajes en cola
- Agrupación visual cuando hay > 30 mensajes (para rendimiento)

#### Servidores
- Estado: Idle (verde) o Busy (azul)
- Barra de progreso animada durante servicio
- Utilización acumulada en tiempo real
- Contador de mensajes procesados

#### Reloj de Simulación
- Muestra tiempo simulado en segundos y minutos
- Sincronizado con eventos del motor

### Controles

- **▶ Start:** Inicia nueva simulación o resume pausa
- **⏸ Pause:** Pausa animación (preserva estado)
- **🔄 Reset:** Reinicia simulación y limpia métricas
- **📊 Run Multiple:** Ejecuta múltiples corridas con diferentes semillas

## 📊 Ejecutar Múltiples Corridas

Para análisis estadístico robusto:

1. Click en "📊 Run Multiple"
2. Especificar número de corridas (ej: 10)
3. El simulador ejecutará N corridas con semillas consecutivas
4. Se mostrará resumen con:
   - Media ± desviación estándar
   - Rangos de valores
   - Intervalos de confianza implícitos

**Ejemplo de salida:**
```
Multiple Runs Summary (10 runs)
════════════════════════════════

Parameters:
  Servers (S): 3
  Arrival Rate (λ): 2.5 TPS
  Service Rate (μ): 3 TPS per server
  Total Capacity: 9.00 TPS
  System Load (ρ): 0.833

Metrics (mean ± std):
  Avg Wq: 125.34 ± 15.67 ms
  Avg Ws: 458.91 ± 18.23 ms
  Utilization: 83.15 ± 1.45 %
```

## 🔬 Validación y Verificación

### Verificación de Reproducibilidad

```javascript
// Ejecutar dos veces con misma configuración
Config: S=3, λ=2.5, μ=3, mensajes=500, seed=12345

// Verificar que todas las métricas sean idénticas:
// - Wq promedio
// - Ws promedio
// - Percentiles
// - Utilización por servidor
// - Secuencia de asignación de servidores
```

### Validación de Identidad Ws = Wq + ST

Para cada mensaje i:
```javascript
assert(Math.abs(Ws[i] - (Wq[i] + ST[i])) < 1e-10)
```

### Validación de Distribución Exponencial

Generar 10,000 muestras con λ=1:
```
Media teórica: 1/λ = 1.0
Media empírica: ~1.0 ± 0.01

Varianza teórica: 1/λ² = 1.0
Varianza empírica: ~1.0 ± 0.02
```

### Comparación con Excel

Para validar que la lógica es idéntica al Excel de referencia:

1. Usar mismos parámetros
2. Idealmente, misma secuencia de números aleatorios
3. Comparar mensaje por mensaje:
   - Tiempos de llegada A[i]
   - Servidor asignado
   - Tiempos de inicio S[i]
   - Tiempos de servicio ST[i]
   - Tiempos de terminación C[i]
   - Tiempos de ocio Idle[i]

## 📖 Casos de Uso

### Caso 1: Dimensionamiento de Capacidad

**Objetivo:** ¿Cuántos servidores necesito para λ = 10 TPS con Wq < 100ms?

**Método:**
1. Fijar μ = 3 TPS (capacidad por servidor conocida)
2. Probar S = 4 → Ejecutar simulación → Revisar Wq
3. Si Wq > 100ms, incrementar S
4. Repetir hasta cumplir SLA

### Caso 2: Análisis de Sensibilidad

**Objetivo:** ¿Cómo afecta variación en λ al sistema?

**Método:**
1. Fijar S = 3, μ = 3
2. Variar λ: 5, 6, 7, 8, 8.5, 8.9 TPS
3. Para cada λ, ejecutar 10 corridas
4. Graficar Wq vs λ y Utilización vs λ
5. Identificar punto óptimo costo-desempeño

### Caso 3: Análisis de SLA

**Objetivo:** Garantizar p95(Wq) < 200ms

**Método:**
1. Configurar parámetros según tráfico esperado
2. Ejecutar múltiples corridas (N ≥ 10)
3. Revisar percentil p95 de cada corrida
4. Calcular intervalo de confianza
5. Verificar que límite superior < 200ms

## 🛠️ Estructura del Código

```
mms-simulator/
├── index.html              # Interfaz de usuario
├── styles.css              # Estilos premium
├── simulation-engine.js    # Motor de simulación M/M/S
├── animation-layer.js      # Capa de animación (12× scaling)
├── app.js                  # Lógica de aplicación
└── README.md               # Esta documentación
```

### Arquitectura

```
┌─────────────────┐
│   User Input    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐      ┌──────────────────┐
│  App Controller │◄────►│ Simulation Engine│
└────────┬────────┘      └────────┬─────────┘
         │                        │
         │ (Events)               │ (Events)
         │                        │
         ▼                        ▼
┌─────────────────┐      ┌──────────────────┐
│ Metrics Display │      │ Animation Layer  │
└─────────────────┘      └────────┬─────────┘
                                  │
                                  ▼
                         ┌──────────────────┐
                         │  Canvas Renderer │
                         └──────────────────┘
```

### Componentes Principales

#### 1. simulation-engine.js

**Clases:**
- `SeededRandom`: Generador LCG para reproducibilidad
- `MMSSimulator`: Motor de simulación de eventos discretos

**Funciones:**
- `exponential(lambda, u)`: Genera variable exponencial
- `calculatePercentile(array, p)`: Calcula percentiles

**Responsabilidades:**
- Generación de llegadas y servicios
- Asignación de servidores (min F[j])
- Cálculo de métricas por mensaje
- Emisión de eventos
- Cálculo de métricas agregadas

#### 2. animation-layer.js

**Clase:**
- `AnimationLayer`: Renderizador de simulación

**Responsabilidades:**
- Escalado de tiempo 12×
- Procesamiento de eventos
- Renderizado de cola y servidores
- Barras de progreso animadas
- Reloj de simulación

#### 3. app.js

**Clase:**
- `MMSApp`: Controlador de aplicación

**Responsabilidades:**
- Gestión de parámetros
- Validación de entrada
- Orquestación simulación-animación
- Actualización de métricas en UI
- Ejecución de múltiples corridas

## 🎓 Fundamentos Teóricos

### Proceso de Poisson

Las llegadas siguen un proceso de Poisson con tasa λ:

```
P(N(t) = k) = (λt)^k × e^(-λt) / k!
```

**Propiedades:**
- Tiempos entre llegadas ~ Exponential(λ)
- Memoryless: pasado no afecta futuro
- Estacionario: tasa constante en el tiempo

### Distribución Exponencial

Función de densidad:
```
f(x) = λ × e^(-λx),  x ≥ 0
```

**Media:** E[X] = 1/λ

**Varianza:** Var[X] = 1/λ²

**CDF:** F(x) = 1 - e^(-λx)

### Little's Law

Relación fundamental en teoría de colas:

```
L = λ × W
```

Donde:
- L: Número promedio en el sistema
- λ: Tasa de llegada
- W: Tiempo promedio en el sistema

**Aplicación:**
```
L_q = λ × Wq  (mensajes en cola)
L_s = λ × Ws  (mensajes en sistema)
```

### Utilización y Estabilidad

**Utilización por servidor:**
```
ρ_server = λ / (S × μ)
```

**Condición de estabilidad:**
```
λ < S × μ  ⟺  ρ < 1
```

Si ρ ≥ 1, el sistema es inestable:
- Cola crece sin límite
- Tiempos de espera → ∞
- No existe estado estacionario

## 🔍 Debugging y Desarrollo

### Console Output

El simulador imprime información útil en la consola:

```javascript
// Al iniciar
> Running simulation with parameters: {S: 3, lambda: 2.5, mu: 3, ...}

// Al completar
> Simulation completed in 45.23ms
> Results: {avgWaitingTime: 0.125, avgSystemTime: 0.458, ...}

// Al terminar animación
> Animation completed
```

### Acceso al Estado

La instancia de la app está expuesta globalmente:

```javascript
// En la consola del navegador
> window.mmsApp.currentResults
{
  numMessages: 500,
  avgWaitingTime: 0.125,
  utilization: [0.831, 0.829, 0.835],
  messages: [...],
  ...
}

// Exportar datos
> JSON.stringify(mmsApp.currentResults.messages)
```

### Verificación Manual

```javascript
// Verificar identidad Ws = Wq + ST para mensaje 10
const msg = mmsApp.currentResults.messages[9];
console.log({
  Ws: msg.systemTime,
  Wq_plus_ST: msg.waitingTime + msg.serviceTime,
  diff: msg.systemTime - (msg.waitingTime + msg.serviceTime)
});
// diff debe ser ~0 (dentro de error de punto flotante)
```

## 📞 Soporte y Contribuciones

Este simulador fue diseñado para:
- **Usuarios técnicos:** Análisis detallado de sistemas de colas
- **Usuarios comerciales:** Dimensionamiento de capacidad y planificación
- **Estudiantes:** Aprendizaje de teoría de colas y simulación

Para preguntas o mejoras, consultar el código fuente ampliamente comentado.

## 📄 Licencia

Este proyecto es de código abierto y puede ser usado libremente para fines educativos y comerciales.

---

**Desarrollado con ❤️ para análisis de tráfico SMS y sistemas de colas M/M/S**
