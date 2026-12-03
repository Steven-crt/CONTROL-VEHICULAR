const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { internalError } = require('../utils/httpErrors');
const { intId, str } = require('../utils/validate');
const { logEvento, EVENTOS } = require('../utils/audit');
const { emitirCambioRol, EVENTOS: RT } = require('../realtime');

const { calcularAlertas, registrarAlertaSiRiesgo } = require('../utils/alertasCombustible');

function detalleDe(a) {
  if (a.detalle) return a.detalle;
  return `Valor ${a.valor} excede umbral ${a.umbral}`;
}

// GET /api/alertas - Alertas activas y su historial (admin)
// Recalcula las condiciones en vivo; la tabla guarda el estado de aprobación.
router.get('/', auth(['admin']), async (req, res) => {
  try {
    const alertas = await calcularAlertas();
    // Persistir las condiciones en riesgo para que tengan id y se puedan
    // resolver/descartar; el estado de aprobación no se sobrescribe.
    await registrarAlertaSiRiesgo(null, alertas);
    const [registrados] = await db.query(
      'SELECT * FROM alertas_combustible ORDER BY creado_en DESC LIMIT 200'
    );

    const porClave = new Map();
    for (const a of registrados) porClave.set(a.clave, a);

    const todas = new Map();
    for (const a of alertas) {
      if (!a.en_riesgo) continue;
      const prev = porClave.get(a.clave);
      todas.set(a.clave, {
        id: prev?.id ?? null,
        clave: a.clave,
        tipo: a.tipo,
        vehiculo_id: a.vehiculo_id,
        placa: a.placa,
        detalle: detalleDe(a),
        valor: a.valor,
        umbral: a.umbral,
        estado: prev?.estado || 'Activa',
        creada_en: prev?.creado_en || new Date().toISOString()
      });
    }
    // Historial: si hoy ya no se cumple la condición se conserva lo que se
    // guardó (estado de aprobación intacto) y el valor/umbral vigentes se
    // refrescan con la medición actual cuando la condición se sigue cumpliendo.
    for (const a of registrados) {
      if (todas.has(a.clave)) continue;
      todas.set(a.clave, {
        id: a.id,
        clave: a.clave,
        tipo: a.tipo,
        vehiculo_id: a.vehiculo_id,
        placa: a.placa,
        detalle: a.detalle,
        valor: a.valor != null ? Number(a.valor) : null,
        umbral: a.umbral != null ? Number(a.umbral) : null,
        estado: a.estado,
        creada_en: a.creado_en
      });
    }

    const enRiesgoHoy = new Set(alertas.filter(a => a.en_riesgo).map(a => a.clave));
    const lista = [...todas.values()]
      .map(a => enRiesgoHoy.has(a.clave) ? { ...a, detalle: detalleDe(a), en_riesgo: true } : a)
      .sort((x, y) =>
        Number(!enRiesgoHoy.has(x.clave)) - Number(!enRiesgoHoy.has(y.clave)) ||
        new Date(y.creada_en) - new Date(x.creada_en)
      );

    res.json({
      alertas: lista,
      total: lista.length,
      activas: lista.filter(a => a.estado === 'Activa').length
    });
  } catch (err) {
    internalError(res, err, 'alertas');
  }
});

// PUT /api/alertas/:id/estado - Resolver, descartar o reactivar una alerta
router.put('/:id/estado', auth(['admin']), async (req, res) => {
  const id = intId(req.params.id, { label: 'id' }).value;
  const nuevo = str(req.body?.estado, { max: 20, required: true, label: 'estado' });
  if (!nuevo.ok) return res.status(400).json({ error: nuevo.error });
  if (!['Activa', 'Resuelta', 'Descartada'].includes(nuevo.value))
    return res.status(400).json({ error: 'Estado inválido. Usa: Activa, Resuelta, Descartada' });

  try {
    const [result] = await db.query(
      'UPDATE alertas_combustible SET estado = ? WHERE id = ?',
      [nuevo.value, id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Alerta no encontrada' });

    logEvento(EVENTOS.ACCION_ADMIN, req, `alerta combustible id=${id} -> ${nuevo.value}`);
    emitirCambioRol(RT.ALERTA, 'admin', { accion: 'estado', id, estado: nuevo.value });
    res.json({ message: `Alerta actualizada a "${nuevo.value}"`, estado: nuevo.value });
  } catch (err) {
    internalError(res, err, 'alertas');
  }
});

// DELETE /api/alertas/:id - Eliminar una alerta registrada
router.delete('/:id', auth(['admin']), async (req, res) => {
  const id = intId(req.params.id, { label: 'id' }).value;
  try {
    const [result] = await db.query('DELETE FROM alertas_combustible WHERE id = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Alerta no encontrada' });
    logEvento(EVENTOS.ACCION_ADMIN, req, `eliminó alerta combustible id=${id}`);
    res.json({ message: 'Alerta eliminada' });
  } catch (err) {
    internalError(res, err, 'alertas');
  }
});

module.exports = router;