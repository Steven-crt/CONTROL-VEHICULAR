// Motor de las alertas de gasto de combustible.
//  - calcularAlertas(): evalúa las condiciones y devuelve las alertas que hoy
//    se cumplen (con detalle, valor y umbral).
//  - registrarAlertaSiRiesgo(vehiculoId): persiste (idempotente por clave
//    mensual) las alertas activas de un vehículo tras un evento que cambia el costo.
const db = require('../db');

const UMBRALES_DEFAULT = {
  bajo_rendimiento: 8,     // km/l por debajo de esto
  sin_carga: 30,           // días sin carga de combustible
  gasto_elevado: 50,       // costo promedio por carga
  gasto_mensual: 1000      // gasto de combustible del mes
};

const CLAVE_A_TIPO = {
  alerta_bajo_rendimiento: 'bajo_rendimiento',
  alerta_sin_carga: 'sin_carga',
  alerta_gasto_elevado: 'gasto_elevado',
  alerta_gasto_mensual: 'gasto_mensual'
};

const MES = () => new Date().toISOString().slice(0, 7);
const INICIO_MES = () => new Date().toISOString().slice(0, 7) + '-01 00:00:00';

async function obtenerUmbrales() {
  const [rows] = await db.query(
    `SELECT clave, valor FROM configuracion
     WHERE clave IN ('alerta_bajo_rendimiento','alerta_sin_carga','alerta_gasto_elevado','alerta_gasto_mensual')`
  );
  const umbrales = { ...UMBRALES_DEFAULT };
  for (const r of rows) {
    const tipo = CLAVE_A_TIPO[r.clave];
    if (!tipo) continue;
    const n = Number(r.valor);
    if (Number.isFinite(n) && n > 0) umbrales[tipo] = n;
  }
  return umbrales;
}

// [ [tipo, sql, params], ... ] — una consulta por condición.
// Cada una agrega a nivel de vehículo para no repetir filas por carga.
function consultas(umbrales) {
  return [
    ['bajo_rendimiento',
      `WITH hist AS (
         SELECT vehiculo_id, galones_surtidos, kilometraje_actual,
           LAG(kilometraje_actual) OVER (PARTITION BY vehiculo_id ORDER BY fecha_solicitud, id) AS km_anterior
         FROM solicitudes_combustible
         WHERE galones_surtidos > 0
       )
       SELECT c.vehiculo_id, v.placa,
         ROUND(AVG(CASE WHEN c.km_anterior IS NOT NULL AND c.kilometraje_actual > c.km_anterior
           THEN (c.kilometraje_actual - c.km_anterior) / c.galones_surtidos END), 2) AS valor
       FROM hist c
       JOIN vehiculos v ON v.id = c.vehiculo_id AND v.activo = 1
       GROUP BY c.vehiculo_id
       HAVING valor IS NOT NULL
       ORDER BY valor ASC
       LIMIT 50`],
    ['sin_carga',
      `SELECT v.id AS vehiculo_id, v.placa,
         DATEDIFF(CURDATE(), MAX(c.fecha_solicitud)) AS valor
       FROM vehiculos v
       LEFT JOIN solicitudes_combustible c ON c.vehiculo_id = v.id
       WHERE v.activo = 1
       GROUP BY v.id
       ORDER BY valor DESC
       LIMIT 50`],
    ['gasto_elevado',
      `SELECT c.vehiculo_id, v.placa, ROUND(AVG(c.costo_total), 2) AS valor
       FROM solicitudes_combustible c
       JOIN vehiculos v ON v.id = c.vehiculo_id AND v.activo = 1
       WHERE c.estado = 'Surtida'
       GROUP BY c.vehiculo_id
       HAVING valor IS NOT NULL
       ORDER BY valor DESC
       LIMIT 50`],
    ['gasto_mensual',
      `SELECT c.vehiculo_id, v.placa, ROUND(SUM(c.costo_total), 2) AS valor
       FROM solicitudes_combustible c
       JOIN vehiculos v ON v.id = c.vehiculo_id AND v.activo = 1
       WHERE c.estado = 'Surtida' AND c.fecha_solicitud >= ?
       GROUP BY c.vehiculo_id
       HAVING valor IS NOT NULL
       ORDER BY valor DESC
       LIMIT 50`]
  ].map(([tipo, sql]) => [tipo, sql, tipo === 'gasto_mensual' ? [INICIO_MES()] : []]);
}

function enRiesgo(tipo, valor, umbral) {
  return tipo === 'bajo_rendimiento' ? valor < umbral : valor > umbral;
}

function detalleDe(tipo, valor, umbral) {
  switch (tipo) {
    case 'bajo_rendimiento':
      return `Rendimiento ${valor} km/l (umbral ${umbral} km/l)`;
    case 'sin_carga':
      return `Sin carga de combustible hace ${valor} días (umbral ${umbral})`;
    case 'gasto_elevado':
      return `Costo promedio por carga: $${valor.toFixed(2)} (umbral $${umbral})`;
    case 'gasto_mensual':
      return `Gasto de combustible este mes: $${valor.toFixed(2)} (umbral $${umbral})`;
    default:
      return `Valor ${valor} excede umbral ${umbral}`;
  }
}

// Devuelve las alertas que hoy se cumplen, con detalle ya formateado.
async function calcularAlertas() {
  const umbrales = await obtenerUmbrales();
  const resultados = [];
  for (const [tipo, sql, params] of consultas(umbrales)) {
    const [rows] = await db.query(sql, params);
    const umbral = umbrales[tipo];
    for (const r of rows) {
      if (r.valor == null) continue;
      const valor = Number(r.valor);
      if (!enRiesgo(tipo, valor, umbral)) continue;
      resultados.push({
        tipo,
        clave: `${tipo}:${r.vehiculo_id}:${MES()}`,
        vehiculo_id: r.vehiculo_id,
        placa: r.placa,
        valor,
        umbral,
        en_riesgo: true,
        detalle: detalleDe(tipo, valor, umbral)
      });
    }
  }
  return resultados;
}

// Persiste las alertas activas. Idempotente: la clave incluye el mes y se
// actualiza en lugar de duplicar. No cambia el estado de aprobación.
// vehiculoId null/omitido = persistir todos los vehículos; si no, solo ese.
// alertasPrecalculadas evita re-evaluar si el llamador ya tiene el resultado.
async function registrarAlertaSiRiesgo(vehiculoId, alertasPrecalculadas) {
  const todas = alertasPrecalculadas ?? await calcularAlertas();
  const alertas = vehiculoId == null
    ? todas
    : todas.filter(a => Number(a.vehiculo_id) === Number(vehiculoId));

  const [existentes] = vehiculoId == null
    ? await db.query('SELECT id, clave FROM alertas_combustible')
    : await db.query('SELECT id, clave FROM alertas_combustible WHERE vehiculo_id = ?', [vehiculoId]);
  const porClave = new Map(existentes.map(r => [r.clave, r]));

  for (const a of alertas) {
    const prev = porClave.get(a.clave);
    if (prev) {
      await db.query(
        `UPDATE alertas_combustible
         SET tipo = ?, placa = ?, detalle = ?, valor = ?, umbral = ?
         WHERE id = ?`,
        [a.tipo, a.placa, a.detalle, a.valor, a.umbral, prev.id]
      );
    } else {
      await db.query(
        `INSERT INTO alertas_combustible
           (clave, tipo, vehiculo_id, placa, detalle, valor, umbral, estado)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Activa')`,
        [a.clave, a.tipo, a.vehiculo_id, a.placa, a.detalle, a.valor, a.umbral]
      );
    }
  }
}

module.exports = { calcularAlertas, registrarAlertaSiRiesgo, UMBRALES_DEFAULT, enRiesgo, detalleDe };