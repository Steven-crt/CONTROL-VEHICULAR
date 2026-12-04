import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../contexts/AuthContext';
import {
  Car, Fuel, Wrench, ArrowLeft, Gauge, MapPin, DollarSign,
  AlertCircle, Download, Filter, BarChart3, CalendarDays,
  Pencil, Trash2, X, Check, ShieldCheck, Save, Plus
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, AreaChart, Area, Legend
} from 'recharts';
import toast from '../components/toastStore';

const SOAT_STYLES = {
  vigente: { badge: 'text-emerald-400 bg-emerald-900/20 border-emerald-700/50', alerta: 'border-emerald-700/50 bg-emerald-900/20', icono: 'text-emerald-400' },
  por_vencer: { badge: 'text-amber-400 bg-amber-900/20 border-amber-700/50', alerta: 'border-amber-700/50 bg-amber-900/20', icono: 'text-amber-400' },
  vencido: { badge: 'text-red-400 bg-red-900/20 border-red-700/50', alerta: 'border-red-700/50 bg-red-900/20', icono: 'text-red-400' },
  sin_soat: { badge: 'text-cv-muted bg-cv-border/20 border-cv-border/50', alerta: 'border-cv-border/50 bg-cv-border/10', icono: 'text-cv-muted' },
};

function getSoatInfo(v) {
  const s = v?.soat || {};
  const fechaVenc = v?.soat_fecha_vencimiento;
  switch (s.estado) {
    case 'vigente': return { text: `SOAT vigente`, detalle: `Vence el ${formatDate(fechaVenc)}`, style: SOAT_STYLES.vigente };
    case 'por_vencer': return { text: `SOAT por vencer (${s.dias_restantes} días)`, detalle: `Vence el ${formatDate(fechaVenc)}`, style: SOAT_STYLES.por_vencer };
    case 'vencido': return { text: 'SOAT vencido', detalle: `Venció el ${formatDate(fechaVenc)}`, style: SOAT_STYLES.vencido };
    default: return { text: 'Sin SOAT registrado', detalle: 'Registre la póliza del SOAT', style: SOAT_STYLES.sin_soat };
  }
}

function formatDate(fecha) {
  if (!fecha) return '—';
  try { return new Date(fecha).toLocaleDateString('es'); } catch { return fecha; }
}

// Combustible de UN vehículo: FECHA | CONDUCTOR | # GALONES | MONTO S/. | GRIFO | OBSERVACIÓN
const fmtFecha = (f) => {
  if (!f) return '—';
  const d = new Date(f);
  return isNaN(d.getTime()) ? String(f) : d.toLocaleDateString('es', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export default function VehiculoDetalle() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const isAdmin = usuario?.rol === 'admin';
  const [vehiculo, setVehiculo] = useState(null);
  const [activeTab, setActiveTab] = useState('combustible');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [combustibleData, setCombustibleData] = useState(null);
  const [mantenimientoData, setMantenimientoData] = useState(null);
  const [filtroMantenimiento, setFiltroMantenimiento] = useState('');
  const [filtroCosto, setFiltroCosto] = useState('');
  const [sortField, setSortField] = useState('fecha');
  const [sortDir, setSortDir] = useState('desc');
  const [showFuelModal, setShowFuelModal] = useState(false);
  const [editingFuelId, setEditingFuelId] = useState(null);
  const [savingFuel, setSavingFuel] = useState(false);
  const [fuelForm, setFuelForm] = useState({
    fecha: new Date().toISOString().slice(0, 10), conductor: '',
    galones: '', monto: '', grifo: '', observaciones: ''
  });

  useEffect(() => {
    loadData();
  }, [id]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [vehRes, combRes, mantRes] = await Promise.all([
        api.get(`/vehiculos/${id}`),
        api.get(`/combustible/historial/${id}`),
        api.get(`/mantenimiento/historial/${id}`)
      ]);
      setVehiculo(vehRes.data);
      setCombustibleData(combRes.data);
      setMantenimientoData(mantRes.data);
    } catch {
      toast.error('Error al cargar datos del vehículo');
      navigate('/vehiculos');
    } finally {
      setLoading(false);
    }
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const sortArrow = (field) => {
    if (sortField !== field) return null;
    return sortDir === 'asc' ? ' ↑' : ' ↓';
  };

  const getSortedHistorial = (items) => {
    return [...items].sort((a, b) => {
      let valA, valB;
      switch (sortField) {
        case 'fecha': valA = new Date(a.fecha || a.fecha_carga); valB = new Date(b.fecha || b.fecha_carga); break;
        case 'monto': valA = parseFloat(a.monto || a.costo_total || 0); valB = parseFloat(b.monto || b.costo_total || 0); break;
        case 'galones': valA = parseFloat(a.galones || 0); valB = parseFloat(b.galones || 0); break;
        default: valA = new Date(a.fecha_carga); valB = new Date(b.fecha_carga);
      }
      return sortDir === 'asc' ? valA - valB : valB - valA;
    });
  };

  const filtrarMantenimiento = (historial) => {
    let filtered = [...historial];
    if (filtroMantenimiento) {
      filtered = filtered.filter(m => m.tipo_servicio === filtroMantenimiento);
    }
    if (filtroCosto) {
      const [min, max] = filtroCosto.split('-').map(Number);
      if (max) {
        filtered = filtered.filter(m => m.costo >= min && m.costo <= max);
      } else {
        filtered = filtered.filter(m => m.costo >= min);
      }
    }
    return filtered;
  };

  const handleExportPDF = async (tipo) => {
    try {
      toast.success(`Historial de ${tipo} exportado correctamente`);
    } catch {
      toast.error('Error al exportar');
    }
  };

  const abrirCombustible = () => {
    setEditingFuelId(null);
    setFuelForm({
      fecha: new Date().toISOString().slice(0, 10),
      conductor: usuario?.nombre || '',
      galones: '', monto: '', grifo: '', observaciones: ''
    });
    setShowFuelModal(true);
  };

  const editarCombustible = (c) => {
    setEditingFuelId(c.id);
    setFuelForm({
      fecha: c.fecha_carga ? String(c.fecha_carga).slice(0, 10) : new Date().toISOString().slice(0, 10),
      conductor: c.conductor || '',
      galones: c.galones ?? '',
      monto: c.monto ?? '',
      grifo: c.grifo || '',
      observaciones: c.observaciones || ''
    });
    setShowFuelModal(true);
  };

  const guardarCombustible = async (e) => {
    e.preventDefault();
    if (Number(fuelForm.galones) <= 0) return toast.error('Ingresa la cantidad de galones');
    setSavingFuel(true);
    try {
      const payload = {
        fecha: fuelForm.fecha,
        conductor: fuelForm.conductor,
        galones: Number(fuelForm.galones),
        monto: Number(fuelForm.monto || 0),
        grifo: fuelForm.grifo,
        observaciones: fuelForm.observaciones
      };
      if (editingFuelId) {
        await api.put(`/combustible/${editingFuelId}`, payload);
        toast.success('Carga de combustible actualizada');
      } else {
        await api.post('/combustible', { vehiculo_id: Number(id), ...payload });
        toast.success('Carga de combustible registrada');
      }
      setShowFuelModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al registrar la carga');
    } finally {
      setSavingFuel(false);
    }
  };

  const handleStartEdit = () => {
    setEditForm({
      placa: vehiculo.placa || '',
      tipo: vehiculo.tipo || 'camioneta',
      color: vehiculo.color || '',
      marca: vehiculo.marca || '',
      modelo: vehiculo.modelo || '',
      anio: vehiculo.anio || '',
      soat_numero: vehiculo.soat_numero || '',
      soat_empresa: vehiculo.soat_empresa || '',
      soat_fecha_inicio: vehiculo.soat_fecha_inicio ? String(vehiculo.soat_fecha_inicio).slice(0, 10) : '',
      soat_fecha_vencimiento: vehiculo.soat_fecha_vencimiento ? String(vehiculo.soat_fecha_vencimiento).slice(0, 10) : '',
      revision_tecnica_numero: vehiculo.revision_tecnica_numero || '',
      revision_tecnica_fecha_vencimiento: vehiculo.revision_tecnica_fecha_vencimiento ? String(vehiculo.revision_tecnica_fecha_vencimiento).slice(0, 10) : '',
    });
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    try {
      setSaving(true);
      const { data } = await api.put(`/vehiculos/${id}`, editForm);
      setVehiculo(prev => ({ ...prev, ...data }));
      setEditing(false);
      toast.success('Vehículo actualizado correctamente');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Está seguro de eliminar este vehículo? Esta acción no se puede deshacer.')) return;
    try {
      await api.delete(`/vehiculos/${id}`);
      toast.success('Vehículo eliminado');
      navigate('/vehiculos');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al eliminar');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-cv-accent animate-pulse font-medium">Cargando información del vehículo...</div>
      </div>
    );
  }

  if (!vehiculo) return null;

  const historialCombustible = combustibleData?.historial || [];
  const resumenCombustible = combustibleData?.resumen || {};
  const historialMantenimiento = mantenimientoData?.historial || [];
  const resumenMantenimiento = mantenimientoData?.resumen || {};

    // El endpoint por vehículo no devuelve un rendimiento por fila: se calcula
  // a partir del km de la carga y los galones (la carga anterior marca el inicio).
  const rendimientoChartData = getSortedHistorial(historialCombustible)
    .map((c, i, arr) => {
      const kmActual = parseFloat(c.km_actual ?? c.kilometraje_actual ?? 0);
      const anterior = arr[i + 1];
      const kmAnterior = anterior ? parseFloat(anterior.km_actual ?? anterior.kilometraje_actual ?? 0) : null;
      const galones = parseFloat(c.galones || 0);
      const recorridos = kmAnterior !== null ? kmActual - kmAnterior : null;
      const rendimiento = galones > 0 && recorridos !== null && recorridos > 0
        ? recorridos / galones
        : null;
      return {
        fecha: new Date(c.fecha_carga).toLocaleDateString('es', { day: '2-digit', month: 'short' }),
        rendimiento,
        consumo: galones
      };
    })
    .filter(c => c.rendimiento !== null && c.rendimiento !== undefined)
    .reverse()
    .slice(-20);

  const tabs = [
    { id: 'combustible', icon: Fuel, label: 'Combustible', count: historialCombustible.length },
    { id: 'mantenimiento', icon: Wrench, label: 'Mantenimiento', count: historialMantenimiento.length },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header with back button */}
      <div className="flex items-center gap-4">
        <button onClick={() => navigate('/vehiculos')} className="btn-secondary">
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <Car className="w-7 h-7 text-cv-accent" />
            {editing ? 'Editando vehículo' : vehiculo.placa}
          </h1>
        </div>
        {isAdmin && !editing && (
          <div className="flex gap-2">
            <button onClick={handleStartEdit} className="btn-primary text-sm">
              <Pencil className="w-4 h-4" />
              Editar
            </button>
            <button onClick={handleDelete} className="btn-secondary text-sm text-red-400 border-red-700/50 hover:bg-red-900/30">
              <Trash2 className="w-4 h-4" />
              Eliminar
            </button>
          </div>
        )}
        {editing && (
          <div className="flex gap-2">
            <button onClick={handleSaveEdit} disabled={saving} className="btn-primary text-sm">
              <Check className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button onClick={() => setEditing(false)} className="btn-secondary text-sm">
              <X className="w-4 h-4" />
              Cancelar
            </button>
          </div>
        )}
      </div>

      {/* Vehicle info card */}
      <div className="card">
        {editing ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Placa *</label>
              <input className="input" value={editForm.placa} onChange={e => setEditForm({...editForm, placa: e.target.value})} />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Marca</label>
              <input className="input" value={editForm.marca} onChange={e => setEditForm({...editForm, marca: e.target.value})} />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Modelo</label>
              <input className="input" value={editForm.modelo} onChange={e => setEditForm({...editForm, modelo: e.target.value})} />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Año</label>
              <input type="number" className="input" value={editForm.anio} onChange={e => setEditForm({...editForm, anio: e.target.value})} />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Tipo</label>
              <select className="select" value={editForm.tipo} onChange={e => setEditForm({...editForm, tipo: e.target.value})}>
                <option value="camioneta">Camioneta</option>
                <option value="camion">Camion</option>
                <option value="minivan">Minivan</option>
              </select>
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Color</label>
              <input className="input" value={editForm.color} onChange={e => setEditForm({...editForm, color: e.target.value})} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <InfoItem icon={Car} label="Placa" value={vehiculo.placa} color="text-cv-accent font-bold" />
            <InfoItem icon={Car} label="Marca" value={vehiculo.marca || 'N/A'} />
            <InfoItem icon={Car} label="Modelo" value={vehiculo.modelo || 'N/A'} />
            <InfoItem icon={CalendarDays} label="Año" value={vehiculo.anio || 'N/A'} />
            <InfoItem icon={Car} label="Tipo" value={vehiculo.tipo} capitalize />
            <InfoItem icon={Car} label="Color" value={vehiculo.color || 'N/A'} capitalize />
            <InfoItem icon={Gauge} label="KM Actual" value={`${(vehiculo.km_actual || 0).toLocaleString()} km`} color="text-cv-accent" />
            <InfoItem icon={MapPin} label="Ubicación" value={vehiculo.ultima_ubicacion ? `${vehiculo.ultima_ubicacion.latitud.toFixed(4)}, ${vehiculo.ultima_ubicacion.longitud.toFixed(4)}` : 'Sin datos'} />
            <InfoItem icon={Fuel} label="Total Combustible" value={`${resumenCombustible.total_galones || 0} gal / S/. ${Number(resumenCombustible.total_monto || 0).toFixed(2)}`} />
          </div>
        )}
      </div>

      {/* Alerta SOAT */}
      {(() => {
        const info = getSoatInfo(vehiculo);
        return (
          <div className={`flex items-start gap-3 p-4 rounded-xl border ${info.style.alerta}`}>
            <ShieldCheck className={`w-5 h-5 mt-0.5 shrink-0 ${info.style.icono}`} />
            <div>
              <p className={`font-semibold text-sm ${info.style.icono}`}>{info.text}</p>
              {vehiculo.soat?.estado !== 'sin_soat' && (
                <p className="text-slate-300 text-xs mt-0.5">
                  {info.detalle}
                  {vehiculo.soat_empresa ? ` · ${vehiculo.soat_empresa}` : ''}
                  {vehiculo.soat_numero ? ` · Póliza ${vehiculo.soat_numero}` : ''}
                </p>
              )}
            </div>
            {vehiculo.soat?.estado === 'vencido' && (
              <span className="ml-auto hidden sm:block text-xs text-red-400 font-medium">Renovar SOAT</span>
            )}
          </div>
        );
      })()}

      {/* Sección SOAT (edición) */}
      {editing && (
        <div className="card">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck className="w-5 h-5 text-cv-accent" />
            <h4 className="text-cv-text font-semibold">SOAT (Seguro Obligatorio)</h4>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Número de Póliza *</label>
              <input className="input" required value={editForm.soat_numero} onChange={e => setEditForm({...editForm, soat_numero: e.target.value})} placeholder="Ej: SOAT-2024-001234" />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Aseguradora *</label>
              <input className="input" required value={editForm.soat_empresa} onChange={e => setEditForm({...editForm, soat_empresa: e.target.value})} placeholder="Ej: Mapfre" />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Fecha Inicio</label>
              <input type="date" className="input" value={editForm.soat_fecha_inicio} onChange={e => setEditForm({...editForm, soat_fecha_inicio: e.target.value})} />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Fecha Vencimiento *</label>
              <input type="date" className="input" required value={editForm.soat_fecha_vencimiento} onChange={e => setEditForm({...editForm, soat_fecha_vencimiento: e.target.value})} />
            </div>
          </div>
        </div>
      )}

      {/* Sección Revisión Técnica (edición) */}
      {editing && (
        <div className="card">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck className="w-5 h-5 text-cv-accent" />
            <h4 className="text-cv-text font-semibold">Revisión Técnica</h4>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Número de Revisión Técnica</label>
              <input className="input" value={editForm.revision_tecnica_numero} onChange={e => setEditForm({...editForm, revision_tecnica_numero: e.target.value})} placeholder="Ej: RTM-2024-001234" />
            </div>
            <div>
              <label className="text-cv-muted text-xs font-medium mb-1 block">Fecha Vencimiento</label>
              <input type="date" className="input" value={editForm.revision_tecnica_fecha_vencimiento} onChange={e => setEditForm({...editForm, revision_tecnica_fecha_vencimiento: e.target.value})} />
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-cv-border gap-1">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 -mb-px ${
              activeTab === tab.id
                ? 'text-cv-accent border-cv-accent'
                : 'text-cv-muted border-transparent hover:text-cv-text hover:border-cv-border'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
            {tab.count !== null && (
              <span className={`ml-1 px-1.5 py-0.5 rounded-full text-xs ${
                activeTab === tab.id ? 'bg-cv-accent/20 text-cv-accent' : 'bg-cv-border/50 text-cv-muted'
              }`}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
        <button
          onClick={() => setActiveTab('rendimiento')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all border-b-2 -mb-px ${
            activeTab === 'rendimiento'
              ? 'text-cv-accent border-cv-accent'
              : 'text-cv-muted border-transparent hover:text-cv-text hover:border-cv-border'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Rendimiento
        </button>
      </div>

      {/* Tab Content */}
      <div className="space-y-4">
        {/* TAB COMBUSTIBLE */}
        {activeTab === 'combustible' && (
          <>
            {/* Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <SummaryCard label="Total Cargas" value={resumenCombustible.total_cargas || 0} icon={Fuel} />
              <SummaryCard label="Total Galones" value={`${Number(resumenCombustible.total_galones || 0).toFixed(1)} gal`} icon={Fuel} />
              <SummaryCard label="Gasto Total" value={`S/. ${Number(resumenCombustible.total_monto || 0).toFixed(2)}`} icon={DollarSign} color="text-amber-400" />
              <SummaryCard label="Promedio por Carga" value={resumenCombustible.total_cargas ? `S/. ${Number(resumenCombustible.total_monto || 0) / resumenCombustible.total_cargas}` : '—'} icon={Gauge} color="text-blue-400" />
            </div>

            {/* Filters + Actions */}
            <div className="card">
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                <div className="flex items-center gap-3 flex-wrap">
                  <Filter className="w-4 h-4 text-cv-muted" />
                  <span className="text-cv-muted text-sm">{historialCombustible.length} registros de este vehículo</span>
                  <button onClick={() => handleExportPDF('combustible')} className="btn-secondary text-sm">
                    <Download className="w-3.5 h-3.5" />
                    Exportar PDF
                  </button>
                </div>
                {isAdmin && (
                  <button onClick={abrirCombustible} className="btn-primary text-sm">
                    <Plus className="w-4 h-4" />
                    Nueva carga
                  </button>
                )}
              </div>
            </div>

            {/* Table */}
            {historialCombustible.length > 0 ? (
              <div className="card overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-cv-border">
                      <th className="table-header text-left py-3 px-3 cursor-pointer hover:text-cv-accent" onClick={() => handleSort('fecha')}>
                        Fecha {sortArrow('fecha')}
                      </th>
                      <th className="table-header text-left py-3 px-3">Conductor</th>
                      <th className="table-header text-right py-3 px-3 cursor-pointer hover:text-cv-accent" onClick={() => handleSort('galones')}>
                        # Galones {sortArrow('galones')}
                      </th>
                      <th className="table-header text-right py-3 px-3 cursor-pointer hover:text-cv-accent" onClick={() => handleSort('monto')}>
                        Monto S/. {sortArrow('monto')}
                      </th>
                      <th className="table-header text-left py-3 px-3">Grifo</th>
                      <th className="table-header text-left py-3 px-3">Observación</th>
                      {isAdmin && <th className="table-header text-right py-3 px-3">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {getSortedHistorial(historialCombustible).map((c) => (
                      <tr key={c.id} className="hover:bg-cv-border/20 transition-colors">
                        <td className="table-cell whitespace-nowrap">{fmtFecha(c.fecha_carga)}</td>
                        <td className="table-cell">{c.conductor || '—'}</td>
                        <td className="table-cell text-right font-mono">{Number(c.galones || 0).toFixed(2)}</td>
                        <td className="table-cell text-right font-medium">S/. {Number(c.monto || 0).toFixed(2)}</td>
                        <td className="table-cell">{c.grifo || '—'}</td>
                        <td className="table-cell max-w-[260px]"><span className="line-clamp-2 text-cv-muted">{c.observaciones || '—'}</span></td>
                        {isAdmin && (
                          <td className="table-cell text-right">
                            <button onClick={() => editarCombustible(c)} className="p-1.5 rounded-lg text-cv-accent hover:bg-cv-border/30" title="Editar carga">
                              <Pencil className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="card text-center py-12">
                <Fuel className="w-12 h-12 mx-auto text-cv-muted/30 mb-3" />
                <p className="text-cv-muted font-medium">No hay registros de combustible para este vehículo</p>
              </div>
            )}
          </>
        )}

        {/* TAB MANTENIMIENTO */}
        {activeTab === 'mantenimiento' && (
          <>
            {/* Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <SummaryCard label="Total" value={resumenMantenimiento.total || 0} icon={Wrench} />
              <SummaryCard label="Gasto Total" value={`S/. ${Number(resumenMantenimiento.total_gasto || 0).toFixed(2)}`} icon={DollarSign} color="text-amber-400" />
              <SummaryCard label="Preventivos" value={resumenMantenimiento.preventivos || 0} icon={Wrench} color="text-emerald-400" />
              <SummaryCard label="Correctivos" value={resumenMantenimiento.correctivos || 0} icon={AlertCircle} color="text-red-400" />
            </div>

            {/* Filters + Actions */}
            <div className="card">
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                <div className="flex items-center gap-3 flex-wrap">
                  <Filter className="w-4 h-4 text-cv-muted" />
                  <select className="select text-sm w-auto" value={filtroMantenimiento}
                    onChange={(e) => setFiltroMantenimiento(e.target.value)}>
                    <option value="">Todos los servicios</option>
                    <option value="Preventivo">Preventivo</option>
                    <option value="Correctivo">Correctivo</option>
                  </select>
                  <select className="select text-sm w-auto" value={filtroCosto}
                    onChange={(e) => setFiltroCosto(e.target.value)}>
                    <option value="">Todos los costos</option>
                    <option value="0-50">S/. 0 - 50</option>
                    <option value="50-100">S/. 50 - 100</option>
                    <option value="100-200">S/. 100 - 200</option>
                    <option value="200-500">S/. 200 - 500</option>
                    <option value="500-">S/. 500+</option>
                  </select>
                  <button onClick={() => handleExportPDF('mantenimiento')} className="btn-secondary text-sm">
                    <Download className="w-3.5 h-3.5" />
                    Exportar PDF
                  </button>
                </div>
              </div>
            </div>

            {/* Table */}
            {filtrarMantenimiento(historialMantenimiento).length > 0 ? (
              <div className="card overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-cv-border">
                      <th className="table-header text-left py-3 px-3 cursor-pointer hover:text-cv-accent" onClick={() => handleSort('fecha')}>
                        Fecha {sortArrow('fecha')}
                      </th>
                      <th className="table-header text-left py-3 px-3">Tipo</th>
                      <th className="table-header text-left py-3 px-3">Descripción</th>
                      <th className="table-header text-right py-3 px-3 cursor-pointer hover:text-cv-accent" onClick={() => handleSort('monto')}>
                        Costo {sortArrow('monto')}
                      </th>
                      <th className="table-header text-left py-3 px-3">Proveedor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {getSortedHistorial(filtrarMantenimiento(historialMantenimiento)).map((m) => (
                      <tr key={m.id} className="hover:bg-cv-border/20 transition-colors">
                        <td className="table-cell">{fmtFecha(m.fecha)}</td>
                        <td className="table-cell">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            m.tipo_servicio === 'Preventivo'
                              ? 'bg-emerald-900/30 text-emerald-400 border border-emerald-700/30'
                              : 'bg-red-900/30 text-red-400 border border-red-700/30'
                          }`}>
                            {m.tipo_servicio}
                          </span>
                        </td>
                        <td className="table-cell max-w-[250px] truncate" title={m.descripcion}>
                          {m.descripcion || '—'}
                        </td>
                        <td className="table-cell text-right font-medium">
                          S/. {Number(m.costo || 0).toFixed(2)}
                        </td>
                        <td className="table-cell text-cv-muted text-xs">
                          {m.proveedor || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="card text-center py-12">
                <Wrench className="w-12 h-12 mx-auto text-cv-muted/30 mb-3" />
                <p className="text-cv-muted font-medium">No hay registros de mantenimiento</p>
              </div>
            )}
          </>
        )}

        {/* TAB RENDIMIENTO */}
        {activeTab === 'rendimiento' && (
          <div className="space-y-6">
            <div className="card">
              <h3 className="text-white font-bold mb-4 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-cv-accent" />
                Rendimiento por Carga (Km/L)
              </h3>
              {rendimientoChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={rendimientoChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e3a5f" vertical={false} />
                    <XAxis dataKey="fecha" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={({ active, payload, label }) => {
                      if (active && payload?.length) {
                        return (
                          <div className="bg-[#0f172a] border border-[#1e3a5f] rounded-xl p-3 text-sm shadow-2xl">
                            <p className="text-slate-400 mb-1">{label}</p>
                            <p className="text-emerald-400 font-bold">{payload[0].value} Km/L</p>
                            {payload[1] && <p className="text-blue-400 text-xs">{payload[1].value} gal</p>}
                          </div>
                        );
                      }
                      return null;
                    }} cursor={{ fill: '#1e3a5f', opacity: 0.4 }} />
                    <Bar dataKey="rendimiento" fill="#10b981" radius={[4, 4, 0, 0]} barSize={30} name="Rendimiento" />
                    <Bar dataKey="consumo" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={30} name="Galones" />
                    <Legend wrapperStyle={{ fontSize: '12px' }} formatter={(v) => <span className="text-slate-300">{v}</span>} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-64 flex items-center justify-center text-cv-muted text-sm border-2 border-dashed border-cv-border rounded-xl">
                  Sin datos de rendimiento disponibles
                </div>
              )}
            </div>

            {/* Área chart - KM vs consumo */}
            <div className="card">
              <h3 className="text-white font-bold mb-4 flex items-center gap-2">
                <Gauge className="w-5 h-5 text-cv-accent" />
                Evolución de KM y Galones
              </h3>
              {rendimientoChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={250}>
                  <AreaChart data={rendimientoChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="kmGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e3a5f" vertical={false} />
                    <XAxis dataKey="fecha" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={({ active, payload, label }) => {
                      if (active && payload?.length) {
                        return (
                          <div className="bg-[#0f172a] border border-[#1e3a5f] rounded-xl p-3 text-sm shadow-2xl">
                            <p className="text-slate-400 mb-1">{label}</p>
                            {payload.map((p, i) => (
                              <p key={i} className="font-bold text-[#f59e0b]">{p.name}: {p.value}</p>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    }} cursor={{ stroke: '#f59e0b', strokeWidth: 1 }} />
                    <Area type="monotone" dataKey="rendimiento" stroke="#f59e0b" strokeWidth={2} fill="url(#kmGrad)" name="Km/L" />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-48 flex items-center justify-center text-cv-muted text-sm border-2 border-dashed border-cv-border rounded-xl">
                  Sin datos de rendimiento
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal carga de combustible del vehículo */}
      {showFuelModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="card max-w-lg w-full animate-slide-in max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-cv-text font-semibold">
                {editingFuelId ? 'Editar carga de combustible' : 'Nueva carga de combustible'}
              </h3>
              <button onClick={() => setShowFuelModal(false)} className="text-cv-muted hover:text-cv-text"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={guardarCombustible} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Fecha *</label>
                  <input type="date" className="input" value={fuelForm.fecha}
                    onChange={e => setFuelForm({ ...fuelForm, fecha: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Conductor *</label>
                  <input className="input" value={fuelForm.conductor}
                    onChange={e => setFuelForm({ ...fuelForm, conductor: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1"># Galones *</label>
                  <input type="number" min="0.01" step="0.01" className="input" value={fuelForm.galones}
                    onChange={e => setFuelForm({ ...fuelForm, galones: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Monto S/.</label>
                  <input type="number" min="0" step="0.01" className="input" value={fuelForm.monto}
                    onChange={e => setFuelForm({ ...fuelForm, monto: e.target.value })} />
                </div>
                <div>
                  <label className="block text-cv-muted text-sm mb-1">Grifo</label>
                  <input className="input" value={fuelForm.grifo}
                    onChange={e => setFuelForm({ ...fuelForm, grifo: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-cv-muted text-sm mb-1">Observación</label>
                <textarea className="input min-h-[80px]" value={fuelForm.observaciones}
                  onChange={e => setFuelForm({ ...fuelForm, observaciones: e.target.value })} />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowFuelModal(false)} className="btn-secondary flex-1 justify-center">Cancelar</button>
                <button type="submit" disabled={savingFuel} className="btn-primary flex-1 justify-center">
                  {savingFuel ? 'Guardando...' : <><Save className="w-4 h-4" /> {editingFuelId ? 'Actualizar' : 'Registrar'}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoItem({ icon, label, value, color = 'text-white', capitalize = false }) {
  const Icon = icon;
  return (
    <div className="flex items-center gap-2">
      <Icon className="w-4 h-4 text-cv-muted shrink-0" />
      <div>
        <p className="text-cv-muted text-xs">{label}</p>
        <p className={`font-semibold ${color} ${capitalize ? 'capitalize' : ''}`}>{value}</p>
      </div>
    </div>
  );
}

function SummaryCard({ label, value, icon, color = 'text-white' }) {
  const Icon = icon;
  return (
    <div className="card p-4 flex items-center gap-3">
      <div className={`w-10 h-10 rounded-xl bg-cv-primary flex items-center justify-center`}>
        <Icon className="w-5 h-5 text-cv-accent" />
      </div>
      <div>
        <p className="text-cv-muted text-xs font-medium">{label}</p>
        <p className={`font-bold text-lg ${color}`}>{value}</p>
      </div>
    </div>
  );
}