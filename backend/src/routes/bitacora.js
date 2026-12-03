const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { internalError } = require('../utils/httpErrors');
const { str, num, date, intId, body } = require('../utils/validate');
const { EVENTOS, logEvento } = require('../utils/audit');
const { EVENTOS: RT, emitirCambio } = require('../realtime');

const LIMIT_MAX = 200;
const RE_HORA = /^\d{2}:\d{2}(:\d{2})?$/;

function parseLimit(valor) {
  const n = parseInt(valor, 10);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(n, LIMIT_MAX);
}

function hora(value, { label = 'hora' } = {}) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: `${label} debe ser texto` };
  const v = value.trim();
  if (!RE_HORA.test(v)) return { ok: false, error: `${label} debe tener formato HH:MM` };
  return { ok: true, value: v };
}

const BITACORA_SELECT = `
  SELECT b.id, b.vehiculo_id, v.placa, v.marca, v.modelo,
    b.fecha, b.conductor, b.hora_partida, b.km_salida,
    b.hora_llegada, b.km_llegada, b.destino, b.observacion,
    b.usuario_id, b.created_at, b.updated_at
  FROM bitacora b
  JOIN vehiculos v ON v.id = b.vehiculo_id
`;

async function actualizarKmVehiculo(vehiculo_id, km) {
  if (!km || isNaN(km)) return;
  await db.query(
    'UPDATE vehiculos SET kilometraje_actual = ? WHERE id = ? AND kilometraje_actual < ?',
    [parseFloat(km), vehiculo_id, parseFloat(km)]
  );
}

// GET /api/bitacora/conductores - Nombres para el selector (existentes + usuarios)
router.get('/conductores', auth(), async (req, res) => {
  try {
    // Las columnas pueden tener colaciones distintas (utf8mb4_0900_* vs
    // utf8mb4_general_ci segun la tabla/version) y un UNION entre colaciones
    // distintas falla con "Illegal mix of collations". Se casan a utf8mb4.
    const [rows] = await db.query(`
      SELECT DISTINCT CONVERT(conductor USING utf8mb4) AS conductor FROM bitacora WHERE conductor IS NOT NULL AND conductor <> ''
      UNION
      SELECT DISTINCT CONVERT(conductor USING utf8mb4) FROM solicitudes_combustible WHERE conductor IS NOT NULL AND conductor <> ''
      UNION
      SELECT DISTINCT CONVERT(nombre USING utf8mb4) FROM usuarios WHERE nombre IS NOT NULL AND nombre <> ''
      ORDER BY conductor
    `);
    res.json(rows.map(r => r.conductor));
  } catch (err) {
    internalError(res, err, 'bitacora');
  }
});

// GET /api/bitacora - Listar viajes (admin: todos; empleado: propios)
router.get('/', auth(), async (req, res) => {
  const { vehiculo_id, desde, hasta, conductor } = req.query;
  const limit = parseLimit(req.query.limit);
  try {
    let q = `${BITACORA_SELECT} WHERE 1=1`;
    const params = [];
    const idVehiculo = num(vehiculo_id, { min: 1, max: 2147483647, label: 'vehiculo_id' }).value;
    if (idVehiculo !== null) { q += ' AND b.vehiculo_id = ?'; params.push(idVehiculo); }
    const desdeVal = date(desde, { label: 'desde' }).value;
    if (desdeVal) { q += ' AND b.fecha >= ?'; params.push(desdeVal); }
    const hastaVal = date(hasta, { label: 'hasta' }).value;
    if (hastaVal) { q += ' AND b.fecha <= ?'; params.push(hastaVal); }
    const conductorVal = str(conductor, { max: 100, label: 'conductor' }).value;
    if (conductorVal) { q += ' AND b.conductor = ?'; params.push(conductorVal); }
    if (req.user?.rol !== 'admin') { q += ' AND b.usuario_id = ?'; params.push(req.user.id); }
    q += ' ORDER BY b.fecha DESC, b.id DESC LIMIT ?';
    params.push(limit);

    const [rows] = await db.query(q, params);
    res.json(rows);
  } catch (err) {
    internalError(res, err, 'bitacora');
  }
});

// POST /api/bitacora - Registrar un viaje
router.post('/', auth(), async (req, res) => {
  const validado = body({
    vehiculo_id: [intId, { label: 'vehiculo_id' }],
    fecha: [date, { required: true, label: 'fecha' }],
    conductor: [str, { max: 100, required: true, label: 'conductor' }],
    hora_partida: [hora, { label: 'hora de partida' }],
    km_salida: [num, { min: 0, max: 9999999, label: 'kilometraje de salida' }],
    hora_llegada: [hora, { label: 'hora de llegada' }],
    km_llegada: [num, { min: 0, max: 9999999, label: 'kilometraje de llegada' }],
    destino: [str, { max: 255, label: 'destino' }],
    observacion: [str, { max: 1000, label: 'observación' }]
  }, req.body);
  if (!validado.ok) return res.status(400).json({ error: validado.error });
  const v = validado.values;

  try {
    const [result] = await db.query(
      `INSERT INTO bitacora
        (vehiculo_id, usuario_id, fecha, conductor, hora_partida, km_salida, hora_llegada, km_llegada, destino, observacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        v.vehiculo_id, req.user?.id || null, v.fecha, v.conductor,
        v.hora_partida, v.km_salida, v.hora_llegada, v.km_llegada,
        v.destino, v.observacion
      ]
    );

    await actualizarKmVehiculo(v.vehiculo_id, v.km_llegada);
    emitirCambio(RT.BITACORA, { accion: 'nuevo', id: result.insertId, vehiculo_id: v.vehiculo_id });
    res.status(201).json({ id: result.insertId, message: 'Registro de bitácora creado' });
  } catch (err) {
    internalError(res, err, 'bitacora');
  }
});

// PUT /api/bitacora/:id - Editar un viaje (admin)
router.put('/:id', auth(['admin']), async (req, res) => {
  const id = intId(req.params.id, { label: 'id' }).value;
  const validado = body({
    vehiculo_id: [intId, { label: 'vehiculo_id' }],
    fecha: [date, { label: 'fecha' }],
    conductor: [str, { max: 100, label: 'conductor' }],
    hora_partida: [hora, { label: 'hora de partida' }],
    km_salida: [num, { min: 0, max: 9999999, label: 'kilometraje de salida' }],
    hora_llegada: [hora, { label: 'hora de llegada' }],
    km_llegada: [num, { min: 0, max: 9999999, label: 'kilometraje de llegada' }],
    destino: [str, { max: 255, label: 'destino' }],
    observacion: [str, { max: 1000, label: 'observación' }]
  }, req.body);
  if (!validado.ok) return res.status(400).json({ error: validado.error });
  const v = validado.values;

  const sets = [];
  const params = [];
  for (const [k, val] of Object.entries(v)) {
    if (val === null || val === undefined) continue;
    sets.push(`${k} = ?`);
    params.push(val);
  }
  if (!sets.length) return res.status(400).json({ error: 'Debe enviar al menos un campo para editar' });

  try {
    const [rows] = await db.query('SELECT vehiculo_id FROM bitacora WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Registro no encontrado' });

    await db.query(`UPDATE bitacora SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    await actualizarKmVehiculo(v.vehiculo_id ?? rows[0].vehiculo_id, v.km_llegada);

    logEvento(EVENTOS.ACCION_ADMIN, req, `editó bitácora id=${id}`);
    emitirCambio(RT.BITACORA, { accion: 'editado', id, vehiculo_id: rows[0].vehiculo_id });
    res.json({ id, message: 'Registro de bitácora actualizado' });
  } catch (err) {
    internalError(res, err, 'bitacora');
  }
});

// DELETE /api/bitacora/:id (admin)
router.delete('/:id', auth(['admin']), async (req, res) => {
  const id = intId(req.params.id, { label: 'id' }).value;
  try {
    const [result] = await db.query('DELETE FROM bitacora WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Registro no encontrado' });

    logEvento(EVENTOS.ACCION_ADMIN, req, `eliminó bitácora id=${id}`);
    emitirCambio(RT.BITACORA, { accion: 'eliminado', id });
    res.json({ message: 'Registro de bitácora eliminado' });
  } catch (err) {
    internalError(res, err, 'bitacora');
  }
});

module.exports = router;
