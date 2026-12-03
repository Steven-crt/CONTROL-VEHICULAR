import { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api/axios';
import { useRealTime } from '../api/realtime';
import toast from '../components/toastStore';
import { ClipboardList, Plus, Pencil, Trash2, Save, X as XIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const hoy = () => new Date().toISOString().slice(0, 10);

const fmtFecha = (f) => {
  if (!f) return '—';
  const d = new Date(f);
  return isNaN(d.getTime()) ? String(f) : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
};

const fmtHora = (h) => (h ? String(h).slice(0, 5) : '—');
const fmtKm = (km) => (km === null || km === undefined || km === '' ? '—' : Number(km).toLocaleString());

const EMPTY_VIAJE = {
  vehiculo_id: '', fecha: hoy(), conductor: '', hora_partida: '',
  km_salida: '', hora_llegada: '', km_llegada: '', destino: '', observacion: ''
};

// Campos de la bitácora: FECHA | CONDUCTOR | HORA PARTIDA | KM SALIDA |
// HORA LLEGADA | KM LLEGADA | DESTINO | OBSERVACIÓN U OCURRENCIA
export default function Bitacora() {
  const { usuario } = useAuth();
  const esAdmin = usuario?.rol === 'admin';

  const [viajes, setViajes] = useState([]);
  const [vehiculos, setVehiculos] = useState([]);
  const [conductores, setConductores] = useState([]);
  const [modal, setModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_VIAJE);

  const fetchViajes = useCallback(async () => {
    try {
      const { data } = await api.get('/bitacora');
      setViajes(data || []);
    } catch {
      toast.error('Error al cargar la bitácora');
    }
  }, []);

  useEffect(() => {
    api.get('/vehiculos').then(r => setVehiculos(r.data || [])).catch(() => {});
    api.get('/bitacora/conductores').then(r => setConductores(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => { fetchViajes(); }, [fetchViajes]);

  const eventos = useMemo(() => ['bitacora'], []);
  useRealTime(eventos, fetchViajes);

  const nuevoViaje = () => {
    setEditId(null);
    setForm({ ...EMPTY_VIAJE, conductor: usuario?.nombre || '' });
    setModal(true);
  };

  const editarViaje = (v) => {
    setEditId(v.id);
    setForm({
      vehiculo_id: String(v.vehiculo_id),
      fecha: v.fecha ? String(v.fecha).slice(0, 10) : hoy(),
      conductor: v.conductor || '',
      hora_partida: v.hora_partida || '',
      km_salida: v.km_salida ?? '',
      hora_llegada: v.hora_llegada || '',
      km_llegada: v.km_llegada ?? '',
      destino: v.destino || '',
      observacion: v.observacion || ''
    });
    setModal(true);
  };

  const guardarViaje = async (e) => {
    e.preventDefault();
    if (!form.vehiculo_id) return toast.error('Selecciona un vehículo');
    if (!form.conductor.trim()) return toast.error('Ingresa el conductor');
    setSaving(true);
    try {
      const payload = {
        ...form,
        vehiculo_id: Number(form.vehiculo_id),
        km_salida: form.km_salida === '' ? null : Number(form.km_salida),
        km_llegada: form.km_llegada === '' ? null : Number(form.km_llegada)
      };
      if (editId) {
        await api.put(`/bitacora/${editId}`, payload);
        toast.success('Registro de bitácora actualizado');
      } else {
        await api.post('/bitacora', payload);
        toast.success('Registro de bitácora guardado');
      }
      setModal(false);
      setForm(EMPTY_VIAJE);
      fetchViajes();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al guardar');
    } finally { setSaving(false); }
  };

  const eliminarViaje = async (id) => {
    if (!confirm('¿Eliminar este registro de bitácora?')) return;
    try {
      await api.delete(`/bitacora/${id}`);
      toast.success('Registro eliminado');
      fetchViajes();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al eliminar');
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-cv-text font-semibold text-lg flex items-center gap-2">
          <ClipboardList className="w-5 h-5 text-cv-accent" /> {esAdmin ? 'Bitácora' : 'Mi Bitácora'}
        </h2>
        <button onClick={nuevoViaje} className="btn-primary"><Plus className="w-4 h-4" /> Nuevo registro</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1100px]">
          <thead>
            <tr className="border-b border-cv-border">
              {['Fecha', 'Conductor', 'Hora partida', 'KM salida', 'Hora llegada', 'KM llegada', 'Destino', 'Observación / ocurrencia', esAdmin ? 'Acciones' : ''].map(h => (
                h ? <th key={h} className="table-header text-left pb-3 px-2 whitespace-nowrap">{h}</th> : null
              ))}
            </tr>
          </thead>
          <tbody>
            {viajes.map(v => (
              <tr key={v.id} className="hover:bg-cv-border/10 transition-colors">
                <td className="table-cell px-2 whitespace-nowrap">{fmtFecha(v.fecha)}</td>
                <td className="table-cell px-2 font-medium">{v.conductor || '—'}</td>
                <td className="table-cell px-2">{fmtHora(v.hora_partida)}</td>
                <td className="table-cell px-2 font-mono">{fmtKm(v.km_salida)}</td>
                <td className="table-cell px-2">{fmtHora(v.hora_llegada)}</td>
                <td className="table-cell px-2 font-mono">{fmtKm(v.km_llegada)}</td>
                <td className="table-cell px-2 max-w-[180px]"><span className="line-clamp-2">{v.destino || '—'}</span></td>
                <td className="table-cell px-2 max-w-[240px]"><span className="line-clamp-2 text-cv-muted">{v.observacion || '—'}</span></td>
                {esAdmin && (
                  <td className="table-cell px-2">
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => editarViaje(v)} className="p-1.5 rounded-lg text-cv-accent hover:bg-cv-border/30" title="Editar">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => eliminarViaje(v.id)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-900/20" title="Eliminar">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!viajes.length && <p className="text-center text-cv-muted py-8">No hay registros de bitácora</p>}
      </div>

      {modal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="card max-w-2xl w-full animate-slide-in max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-cv-text font-semibold">
                {editId ? 'Editar registro de bitácora' : 'Nuevo registro de bitácora'}
              </h3>
              <button onClick={() => setModal(false)} className="text-cv-muted hover:text-cv-text"><XIcon className="w-5 h-5" /></button>
            </div>
            <form onSubmit={guardarViaje} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Vehículo *</label>
                  <select className="select" value={form.vehiculo_id}
                    onChange={e => {
                      const v = vehiculos.find(x => x.id === Number(e.target.value));
                      setForm({ ...form, vehiculo_id: e.target.value, km_salida: v?.km_actual ?? form.km_salida });
                    }} required>
                    <option value="">Selecciona un vehículo</option>
                    {vehiculos.map(v => <option key={v.id} value={v.id}>{v.placa} — {v.marca} {v.modelo}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Fecha *</label>
                  <input type="date" className="input" value={form.fecha}
                    onChange={e => setForm({ ...form, fecha: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Conductor *</label>
                  <input className="input" list="conductores-bt" maxLength={100} value={form.conductor}
                    onChange={e => setForm({ ...form, conductor: e.target.value })} required />
                  <datalist id="conductores-bt">
                    {conductores.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Hora partida</label>
                  <input type="time" className="input" value={form.hora_partida}
                    onChange={e => setForm({ ...form, hora_partida: e.target.value })} />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Kilometraje salida</label>
                  <input type="number" min="0" className="input" value={form.km_salida}
                    onChange={e => setForm({ ...form, km_salida: e.target.value })} />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Hora llegada</label>
                  <input type="time" className="input" value={form.hora_llegada}
                    onChange={e => setForm({ ...form, hora_llegada: e.target.value })} />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Kilometraje llegada</label>
                  <input type="number" min="0" className="input" value={form.km_llegada}
                    onChange={e => setForm({ ...form, km_llegada: e.target.value })} />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Destino</label>
                  <input className="input" maxLength={255} value={form.destino}
                    onChange={e => setForm({ ...form, destino: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-cv-muted text-sm mb-1">Observación u ocurrencia</label>
                <textarea className="input min-h-[80px]" maxLength={1000} value={form.observacion}
                  onChange={e => setForm({ ...form, observacion: e.target.value })} />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setModal(false)} className="btn-secondary flex-1 justify-center">Cancelar</button>
                <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                  {saving ? 'Guardando...' : <><Save className="w-4 h-4" /> Guardar</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}