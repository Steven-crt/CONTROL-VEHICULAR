import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { useRealTime } from '../api/realtime';
import toast from '../components/toastStore';
import {
  AlertTriangle, Gauge, Fuel, DollarSign, Clock, RefreshCw, X, Check, Trash2
} from 'lucide-react';

const TIPO_ICON = {
  bajo_rendimiento: Gauge,
  sin_carga: Clock,
  gasto_elevado: DollarSign,
  gasto_mensual: Fuel
};

const TIPO_COLOR = {
  bajo_rendimiento: 'text-amber-400 bg-amber-900/30',
  sin_carga: 'text-blue-400 bg-blue-900/30',
  gasto_elevado: 'text-red-400 bg-red-900/30',
  gasto_mensual: 'text-red-400 bg-red-900/30'
};

const ESTADO_COLOR = {
  Activa: 'text-amber-400 bg-amber-900/30',
  Resuelta: 'text-emerald-400 bg-emerald-900/30',
  Descartada: 'text-cv-muted bg-cv-border/30'
};

export default function Alertas() {
  const [data, setData] = useState({ alertas: [], total: 0, activas: 0 });
  const [loading, setLoading] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState('');

  const fetchAlertas = useCallback(async () => {
    try {
      const { data: res } = await api.get('/alertas');
      setData(res || { alertas: [], total: 0, activas: 0 });
    } catch {
      toast.error('Error al cargar las alertas');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAlertas(); }, [fetchAlertas]);

  useRealTime('alerta', fetchAlertas);

  const cambiarEstado = async (id, estado) => {
    try {
      await api.put(`/alertas/${id}/estado`, { estado });
      toast.success('Alerta actualizada');
      fetchAlertas();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al actualizar la alerta');
    }
  };

  const eliminar = async (id) => {
    if (!confirm('¿Eliminar esta alerta del historial?')) return;
    try {
      await api.delete(`/alertas/${id}`);
      toast.success('Alerta eliminada');
      fetchAlertas();
    } catch {
      toast.error('Error al eliminar la alerta');
    }
  };

  const visibles = data.alertas.filter(a => !filtroEstado || a.estado === filtroEstado);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-cv-text font-semibold text-lg flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-400" /> Alertas de Gasto de Combustible
        </h2>
        <div className="flex gap-2 items-center flex-wrap">
          <select
            className="select w-auto"
            value={filtroEstado}
            onChange={e => setFiltroEstado(e.target.value)}
          >
            <option value="">Todos los estados</option>
            <option value="Activa">Activas</option>
            <option value="Resuelta">Resueltas</option>
            <option value="Descartada">Descartadas</option>
          </select>
          <button onClick={fetchAlertas} disabled={loading} className="btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <div className="card p-4">
          <p className="text-cv-muted text-xs font-bold uppercase tracking-wider">Total alertas</p>
          <p className="text-cv-text text-2xl font-black mt-1">{data.total}</p>
        </div>
        <div className="card p-4">
          <p className="text-cv-muted text-xs font-bold uppercase tracking-wider">Activas</p>
          <p className="text-amber-400 text-2xl font-black mt-1">{data.activas}</p>
        </div>
        <div className="card p-4">
          <p className="text-cv-muted text-xs font-bold uppercase tracking-wider">Resueltas / descartadas</p>
          <p className="text-cv-muted text-2xl font-black mt-1">{data.total - data.activas}</p>
        </div>
      </div>

      {loading ? (
        <div className="card text-center py-12 text-cv-muted">Cargando alertas...</div>
      ) : visibles.length === 0 ? (
        <div className="card text-center py-12">
          <AlertTriangle className="w-12 h-12 mx-auto text-cv-muted/30 mb-3" />
          <p className="text-cv-muted font-medium">No hay alertas para mostrar</p>
          <p className="text-cv-muted text-sm mt-1">
            Se activan cuando el rendimiento baja, hay sin carga de combustible, o el gasto supera los umbrales configurados.
          </p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-cv-border">
                {['Tipo', 'Vehículo', 'Detalle', 'Valor', 'Estado', 'Fecha', 'Acciones'].map(h => (
                  <th key={h} className="table-header text-left pb-3 px-2">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map(a => {
                const Icon = TIPO_ICON[a.tipo] || AlertTriangle;
                return (
                  <tr key={a.clave} className="hover:bg-cv-border/10 transition-colors align-start">
                    <td className="table-cell px-2">
                      <div className="flex items-center gap-2">
                        <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${TIPO_COLOR[a.tipo] || ''}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="text-sm font-medium capitalize">{a.tipo.replace(/_/g, ' ')}</span>
                      </div>
                    </td>
                    <td className="table-cell px-2 font-medium">
                      {a.placa || `Vehículo ${a.vehiculo_id}`}
                    </td>
                    <td className="table-cell px-2 text-cv-muted text-sm max-w-[300px]">{a.detalle || '—'}</td>
                    <td className="table-cell px-2 text-sm font-mono">
                      {a.valor != null ? a.valor.toFixed(2) : '—'}
                      {a.umbral != null && <span className="text-cv-muted"> / umb. {a.umbral.toFixed(2)}</span>}
                    </td>
                    <td className="table-cell px-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ESTADO_COLOR[a.estado] || ''}`}>
                        {a.estado}
                      </span>
                    </td>
                    <td className="table-cell px-2 text-cv-muted text-sm">
                      {a.creada_en ? new Date(a.creada_en).toLocaleDateString('es-CO') : '—'}
                    </td>
                    <td className="table-cell px-2">
                      <div className="flex items-center gap-1.5">
                        {a.estado === 'Activa' && (
                          <button
                            onClick={() => cambiarEstado(a.id, 'Resuelta')}
                            className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-900/30"
                            title="Resolver"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                        {a.estado !== 'Activa' && (
                          <button
                            onClick={() => cambiarEstado(a.id, 'Activa')}
                            className="p-1.5 rounded-lg text-cv-accent hover:bg-cv-border/30"
                            title="Reactivar"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => eliminar(a.id)}
                          className="p-1.5 rounded-lg text-cv-muted hover:text-red-400 hover:bg-red-900/20"
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-cv-muted text-xs">
        Los umbrales se configuran en Configuración (Alertas de gasto). Las alertas se recalculan al abrir esta vista y al registrar/editar una carga.
      </p>
    </div>
  );
}