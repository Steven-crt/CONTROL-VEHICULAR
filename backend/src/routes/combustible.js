const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { internalError } = require('../utils/httpErrors');
const { str, num, intId, date, body } = require('../utils/validate');
const { EVENTOS, logEvento } = require('../utils/audit');
const { EVENTOS: RT, emitirCambio } = require('../realtime');

const LIMIT_MAX = 200;

function parseLimit(valor) {
  const n = parseInt(valor, 10);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.min(n, LIMIT_MAX);
}

// Cada carga pertenece a un vehículo. El combustible ya no tiene flujo de
// aprobación: se registra directamente como suministrado y es propio del vehículo.
// Campos de la vista: FECHA | CONDUCTOR | # GALONES | MONTO S/. | GRIFO | OBSERVACIÓN
const CARGA_SELECT = `
  SELECT c.id, c.codigo, c.vehiculo_id, v.placa, v.marca, v.modelo,
    c.galones_surtidos AS galones,
    c.costo_total AS monto,
    c.conductor,
    c.grifo,
    c.observaciones,
    c.fecha_solicitud AS fecha_carga,
    c.kilometraje_actual AS km_actual,
    c.tipo_combustible,
    c.estado,
    c.solicitante_id
  FROM solicitudes_combustible c
  JOIN vehiculos v ON v.id = c.vehiculo_id
`;

function genCodigo(prefix) {
  return prefix + '-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

async function actualizarKmVehiculo(vehiculo_id, km) {
  if (!km || isNaN(km)) return;
  await db.query(
    'UPDATE vehiculos SET kilometraje_actual = ? WHERE id = ? AND kilometraje_actual < ?',
    [parseFloat(km), vehiculo_id, parseFloat(km)]
  );
}

// GET /api/combustible - Listar cargas (admin: todas; empleado: solo las de
// vehículos a su cargo / registradas por él). ?vehiculo_id filtra por vehículo.
router.get('/', auth(), async (req, res) => {
  const { vehiculo_id, desde, hasta } = req.query;
  const limit = parseLimit(req.query.limit);
  try {
    let q = `${CARGA_SELECT} WHERE 1=1`;
    const params = [];
    const idVehiculo = num(vehiculo_id, { min: 1, max: 2147483647, label: 'vehiculo_id' }).value;
    if (idVehiculo !== null) { q += ' AND c.vehiculo_id = ?'; params.push(idVehiculo); }
    if (req.user?.rol !== 'admin') { q += ' AND c.solicitante_id = ?'; params.push(req.user.id); }
    const desdeVal = date(desde, { label: 'desde' }).value;
    if (desdeVal) { q += ' AND c.fecha_solicitud >= ?'; params.push(desdeVal); }
    const hastaVal = date(hasta, { label: 'hasta' }).value;
    if (hastaVal) { q += ' AND c.fecha_solicitud <= ?'; params.push(hastaVal + ' 23:59:59'); }
    q += ' ORDER BY c.fecha_solicitud DESC LIMIT ?';
    params.push(limit);

    const [rows] = await db.query(q, params);
    res.json(rows);
  } catch (err) {
    internalError(res, err, 'combustible');
  }
});

// GET /api/combustible/historial/:vehiculo_id - Historial de combustible de UN vehículo
router.get('/historial/:vehiculo_id', auth(), async (req, res) => {
  const vehiculoId = intId(req.params.vehiculo_id, { label: 'vehiculo_id' }).value;
  const limit = parseLimit(req.query.limit);
  try {
    const [rows] = await db.query(`${CARGA_SELECT} WHERE c.vehiculo_id = ? ORDER BY c.fecha_solicitud DESC LIMIT ?`, [vehiculoId, limit]);

    const galonesTotal = rows.reduce((sum, r) => sum + parseFloat(r.galones || 0), 0);
    const montoTotal = rows.reduce((sum, r) => sum + parseFloat(r.monto || 0), 0);

    res.json({
      historial: rows,
      resumen: {
        total_cargas: rows.length,
        total_galones: parseFloat(galonesTotal.toFixed(2)),
        total_monto: parseFloat(montoTotal.toFixed(2))
      }
    });
  } catch (err) {
    internalError(res, err, 'combustible');
  }
});

// POST /api/combustible - Registrar una carga de combustible de un vehículo.
// Se guarda directamente (sin aprobación): FECHA | CONDUCTOR | # GALONES | MONTO S/. | GRIFO | OBSERVACIÓN
router.post('/', auth(), async (req, res) => {
  const validado = body({
    vehiculo_id: [intId, { label: 'vehiculo_id' }],
    fecha: [date, { label: 'fecha' }],
    galones: [num, { min: 0.01, max: 100000, required: true, label: '# galones' }],
    monto: [num, { min: 0, max: 1000000000, label: 'monto S/.' }],
    conductor: [str, { max: 100, label: 'conductor' }],
    grifo: [str, { max: 100, label: 'grifo' }],
    observaciones: [str, { max: 500, label: 'observaciones' }]
  }, req.body);
  if (!validado.ok) return res.status(400).json({ error: validado.error });
  const {
    vehiculo_id, fecha, galones, monto, conductor, grifo, observaciones
  } = validado.values;

  try {
    const conductorFinal = conductor || req.user?.nombre || null;
    const fechaCarga = fecha || new Date();

    const [result] = await db.query(
      `INSERT INTO solicitudes_combustible
        (codigo, vehiculo_id, solicitante_id, galones_solicitados, galones_surtidos,
         precio_por_galon, costo_total, tipo_combustible, conductor, grifo,
         estado, fecha_solicitud, fecha_atencion, atendido_por_id, observaciones)
       VALUES (?, ?, ?, ?, ?, 0, ?, 'Gasolina', ?, ?, 'Surtida', ?, NOW(), ?, ?)`,
      [
        genCodigo('SC'),
        vehiculo_id,
        req.user?.id || null,
        galones,
        galones,
        monto,
        conductorFinal,
        grifo || '',
        fechaCarga,
        req.user?.id || null,
        observaciones || ''
      ]
    );

    emitirCambio(RT.COMBUSTIBLE, { accion: 'nuevo', id: result.insertId, vehiculo_id });
    res.status(201).json({ id: result.insertId, message: 'Carga de combustible registrada', estado: 'Surtida' });
  } catch (err) {
    internalError(res, err, 'combustible');
  }
});

// PUT /api/combustible/:id - Editar una carga registrada (solo admin)
router.put('/:id', auth(['admin']), async (req, res) => {
  const id = intId(req.params.id, { label: 'id' }).value;
  const raw = req.body || {};

  const v = {};
  const NUM_EDITABLES = {
    galones: { min: 0.01, max: 100000, label: '# galones' },
    monto: { min: 0, max: 1000000000, label: 'monto S/.' }
  };
  for (const [k, opts] of Object.entries(NUM_EDITABLES)) {
    if (raw[k] === undefined || raw[k] === null || raw[k] === '') continue;
    const r = num(raw[k], opts);
    if (!r.ok) return res.status(400).json({ error: r.error });
    v[k] = r.value;
  }
  if (raw.fecha !== undefined) {
    const r = date(raw.fecha, { label: 'fecha' });
    if (!r.ok) return res.status(400).json({ error: r.error });
    v.fecha = r.value;
  }
  for (const k of ['conductor', 'grifo', 'observaciones']) {
    if (raw[k] !== undefined) {
      const r = str(raw[k], { max: k === 'observaciones' ? 500 : 100, label: k });
      if (!r.ok) return res.status(400).json({ error: r.error });
      v[k] = r.value;
    }
  }

  if (Object.keys(v).length === 0)
    return res.status(400).json({ error: 'Debe enviar al menos un campo para editar' });

  try {
    const [rows] = await db.query('SELECT * FROM solicitudes_combustible WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Carga no encontrada' });
    const carga = rows[0];

    const sets = [];
    const params = [];
    for (const [k, val] of Object.entries(v)) {
      if (k === 'galones') { sets.push('galones_surtidos = ?', 'galones_solicitados = ?'); params.push(val, val); }
      else if (k === 'monto') { sets.push('costo_total = ?'); params.push(val); }
      else if (k === 'fecha') { sets.push('fecha_solicitud = ?'); params.push(val); }
      else { sets.push(`${k} = ?`); params.push(val); }
    }

    await db.query(`UPDATE solicitudes_combustible SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);

    logEvento(EVENTOS.ACCION_ADMIN, req, `editó carga combustible id=${id} por usuario id=${req.user.id}`);
    emitirCambio(RT.COMBUSTIBLE, { accion: 'editado', id, vehiculo_id: carga.vehiculo_id });
    res.json({ id, message: 'Carga de combustible actualizada' });
  } catch (err) {
    internalError(res, err, 'combustible');
  }
});

module.exports = router;