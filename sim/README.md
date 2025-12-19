# Simulador Animado de Colas M/M/S (Ráfagas)

Aplicación web en JavaScript que simula un sistema M/M/S con llegadas por ráfagas por segundo simulado y tiempos de servicio exponenciales, con motor de simulación desacoplado de la visualización. Es reproducible mediante semilla configurable.

## Uso
- Abrir `index.html` en un navegador moderno (no requiere servidor).
- Configurar:
  - `Servidores (S)`.
  - Modo de capacidad: `TPS_total` o `μ por servidor` (solo uno activo). Si se define `TPS_total`, entonces `μ = TPS_total / S`.
  - Ráfagas por segundo simulado: uniforme entera `[min, max]`.
  - `Semilla` (misma semilla -> mismo comportamiento).
  - `Velocidad sim.` en segundos simulados por segundo real.
  - `FPS visual máx.` para limitar consumo de eventos por segundo real.
- Controles: `Iniciar`, `Pausar`, `Reiniciar` (misma semilla y parámetros actuales).

## Motor (segundos simulados)
- Llegadas por ráfagas: en cada segundo simulado `t`, se generan `N_t` mensajes con el mismo tiempo de llegada `A_i = t`.
  - Por defecto `N_t ~ UniformeInt[min, max]`.
- Servicio: para cada mensaje `i`, `ST_i = -ln(1-u_i)/μ`, `u_i ~ U(0,1)`.
- Asignación a servidores (homogéneos):
  - Cada servidor `j` mantiene su tiempo de liberación `F_j`.
  - `j* = argmin_j(F_j)`.
  - Inicio de servicio `S_i = max(A_i, F_{j*})`.
  - Cola: `Wq_i = S_i - A_i`.
  - Terminación: `C_i = S_i + ST_i`.
  - Actualización: `F_{j*} = C_i`.
- Métricas por mensaje: `Ws_i = C_i - A_i = Wq_i + ST_i`.
- Ocio/Utilización por servidor `j`:
  - `Idle_i = max(0, S_i - F_{j,prev})`.
  - `U_j = (∑ ST_j)/T_sim`, `Idle%_j = (∑ Idle_j)/T_sim`.
- Estabilidad: capacidad `S·μ`. Aviso si `λ_promedio ≥ S·μ`.

## Visualización (desacoplada)
- El renderer consume eventos del motor con límite de `FPS visual máx.` y presupuesto por frame.
- Ráfagas se agregan visualmente en una barra de cola; inicios/terminaciones de servicio animan un bloque por servidor.
- Duración visual de tareas: `(ST_i / simSpeed)` acotada a `[0.3s, 4s]` para que sea perceptible, sin alterar métricas.

## Archivos
- `index.html`: UI y cableado de módulos.
- `styles.css`: estilos y layouts.
- `sim/engine.js`: motor de simulación (determinista con semilla).
- `sim/renderer.js`: renderer con rate limiting y agregación visual.

## Reproducibilidad
- PRNG `sfc32` con semilla de cadena hash: misma configuración y semilla -> mismo stream de `u_i` y `N_t`.

## Notas
- Todos los cálculos internos están en segundos simulados. La animación corre en tiempo real.
- El sistema no se bloquea en inestabilidad; solo muestra advertencia y la cola crecerá.
