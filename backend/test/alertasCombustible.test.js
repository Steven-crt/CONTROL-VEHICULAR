const { test } = require('node:test');
const assert = require('node:assert/strict');

// Evita abrir conexión real a MySQL al cargar el módulo en tests puros.
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test';
process.env.DB_NAME = process.env.DB_NAME || 'test';

const { enRiesgo, detalleDe, UMBRALES_DEFAULT } = require('../src/utils/alertasCombustible');

test('enRiesgo: bajo_rendimiento dispara cuando valor < umbral', () => {
  assert.equal(enRiesgo('bajo_rendimiento', 5, 8), true);
  assert.equal(enRiesgo('bajo_rendimiento', 8, 8), false);
  assert.equal(enRiesgo('bajo_rendimiento', 10, 8), false);
});

test('enRiesgo: tipos de gasto disparan cuando valor > umbral', () => {
  for (const tipo of ['sin_carga', 'gasto_elevado', 'gasto_mensual']) {
    assert.equal(enRiesgo(tipo, 51, 50), true, tipo);
    assert.equal(enRiesgo(tipo, 50, 50), false, tipo);
    assert.equal(enRiesgo(tipo, 49, 50), false, tipo);
  }
});

test('detalleDe: formatea cada tipo con valor y umbral', () => {
  assert.match(detalleDe('bajo_rendimiento', 5.5, 8), /5\.5.*8/);
  assert.match(detalleDe('sin_carga', 45, 30), /45.*30/);
  assert.match(detalleDe('gasto_elevado', 120.5, 50), /120\.50.*50/);
  assert.match(detalleDe('gasto_mensual', 1500.25, 1000), /1500\.25.*1000/);
  assert.equal(detalleDe('desconocido', 1, 2), 'Valor 1 excede umbral 2');
});

test('UMBRALES_DEFAULT: claves esperadas con valores positivos', () => {
  for (const k of ['bajo_rendimiento', 'sin_carga', 'gasto_elevado', 'gasto_mensual']) {
    assert.equal(typeof UMBRALES_DEFAULT[k], 'number', k);
    assert.ok(UMBRALES_DEFAULT[k] > 0, k);
  }
});
