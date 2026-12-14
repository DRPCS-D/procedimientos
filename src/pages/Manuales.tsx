import { FileText, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ManualDetalleModal } from '@/components/manuales/ManualDetalleModal'
import { ManualFormModal } from '@/components/manuales/ManualFormModal'
import { Button } from '@/components/ui/button'
import { ErrorBox, Vacio } from '@/components/ui/estado'
import { Input, Select } from '@/components/ui/field'
import { ConfirmModal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import { TableSkeleton } from '@/components/ui/table-skeleton'
import { useAuth } from '@/hooks/useAuth'
import { useAltoRestante } from '@/hooks/useAltoRestante'
import { useManuales } from '@/hooks/useManuales'
import { formatFecha, normalizar, recortar } from '@/lib/format'
import type { Manual } from '@/lib/tipos'

/** Valor del filtro para los manuales que no tienen área. */
const SIN_AREA = '__sin_area__'

export default function Manuales() {
  const { esAdmin } = useAuth()
  const tabla = useAltoRestante<HTMLDivElement>()
  const { data, loading, error, refetch, crear, editar, eliminar, marcarEdicion, subirAdjunto, quitarAdjunto, crearDocumento, quitarDocumento } =
    useManuales()
  const [busqueda, setBusqueda] = useState('')
  const [filtroArea, setFiltroArea] = useState('')

  const [modalDetalle, setModalDetalle] = useState<Manual | null>(null)
  const [modalForm, setModalForm] = useState<'nuevo' | Manual | null>(null)
  const [modalBorrar, setModalBorrar] = useState<Manual | null>(null)
  const [borrando, setBorrando] = useState(false)

  // La ficha abierta se toma de la lista actual, para que refleje cambios (p. ej. un documento recién creado).
  const detalle = modalDetalle ? (data.find((m) => m.id === modalDetalle.id) ?? modalDetalle) : null

  // Una entrada por área aunque esté escrita con distintas mayúsculas o acentos.
  const areas = useMemo(() => {
    const porClave = new Map<string, string>()
    for (const m of data) {
      const nombre = String(m.area ?? '').trim()
      if (nombre && !porClave.has(normalizar(nombre))) porClave.set(normalizar(nombre), nombre)
    }
    return [...porClave.values()].sort((x, y) => x.localeCompare(y, 'es'))
  }, [data])
  const haySinArea = useMemo(() => data.some((m) => !String(m.area ?? '').trim()), [data])

  // Si el área elegida deja de existir (se editó o borró), se vuelve a "Todas".
  const areaActiva =
    (filtroArea === SIN_AREA && haySinArea) || areas.some((a) => normalizar(a) === filtroArea) ? filtroArea : ''

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda)
    return data.filter((m) => {
      const area = String(m.area ?? '').trim()
      if (areaActiva === SIN_AREA ? area !== '' : areaActiva && normalizar(area) !== areaActiva) return false
      return !q || [m.codigo, m.titulo, m.area, m.descripcion].some((v) => normalizar(String(v ?? '')).includes(q))
    })
  }, [data, busqueda, areaActiva])

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Manuales</h1>
          <p className="text-sm text-muted-foreground">Procedimientos de la empresa.</p>
        </div>
        {esAdmin && (
          <Button onClick={() => setModalForm('nuevo')}>
            <Plus /> Nuevo
          </Button>
        )}
      </div>

      {loading ? (
        <div className="mb-4 flex flex-wrap gap-3">
          <Skeleton className="h-9.5 w-full max-w-sm" />
          <Skeleton className="h-9.5 w-full sm:w-56" />
        </div>
      ) : (
        data.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="busqueda"
                aria-label="Buscar"
                className="pl-9"
                placeholder="Buscar por código, título, área…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>
            <div className="w-full sm:w-56">
              <Select
                name="area"
                aria-label="Filtrar por área"
                value={areaActiva}
                onChange={(e) => setFiltroArea(e.target.value)}
              >
                <option value="">Todas las áreas</option>
                {areas.map((a) => (
                  <option key={a} value={normalizar(a)}>
                    {a}
                  </option>
                ))}
                {haySinArea && <option value={SIN_AREA}>Sin área</option>}
              </Select>
            </div>
          </div>
        )
      )}

      {loading ? (
        <TableSkeleton columnas={[10, 35, 20, 15]} />
      ) : error ? (
        <ErrorBox mensaje={error} />
      ) : data.length === 0 ? (
        <Vacio icono={FileText} titulo="Sin manuales todavía" />
      ) : filtrados.length === 0 ? (
        <Vacio icono={FileText} titulo="Sin resultados" descripcion="Probá con otra búsqueda u otra área." />
      ) : (
        <div ref={tabla} className="w-full overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="whitespace-nowrap px-4 py-2.5 font-medium">Código</th>
                <th className="whitespace-nowrap px-4 py-2.5 font-medium">Título</th>
                <th className="whitespace-nowrap px-4 py-2.5 font-medium">Área</th>
                <th className="whitespace-nowrap px-4 py-2.5 font-medium">Fecha</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((m) => (
                <tr
                  key={m.id}
                  onClick={() => setModalDetalle(m)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setModalDetalle(m)
                    }
                  }}
                  className="cursor-pointer border-b border-border last:border-0 hover:bg-accent/40"
                >
                  <td className="tabular whitespace-nowrap px-4 py-2.5 font-medium text-foreground">#{m.codigo}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-foreground" title={m.titulo}>
                    {recortar(m.titulo, 50)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground" title={m.area}>
                    {recortar(m.area, 30) || '—'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                    {formatFecha(m.fechaModificacion || m.fechaCreacion)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ManualDetalleModal
        manual={modalBorrar ? null : detalle}
        esAdmin={esAdmin}
        onCerrar={() => setModalDetalle(null)}
        onEditarDatos={() => {
          setModalForm(detalle)
          setModalDetalle(null)
        }}
        onEditarContenido={() => {
          if (detalle) marcarEdicion(detalle.id)
        }}
        onBorrar={() => setModalBorrar(detalle)}
      />

      <ManualFormModal
        abierto={modalForm !== null}
        manual={modalForm === 'nuevo' ? null : modalForm}
        areas={areas}
        onCerrar={() => setModalForm(null)}
        onGuardado={() => {
          setModalForm(null)
          refetch()
        }}
        crear={crear}
        editar={editar}
        subirAdjunto={subirAdjunto}
        quitarAdjunto={quitarAdjunto}
        crearDocumento={crearDocumento}
        quitarDocumento={quitarDocumento}
      />

      <ConfirmModal
        abierto={modalBorrar !== null}
        titulo="Borrar manual"
        textoConfirmar="Borrar"
        procesando={borrando}
        mensaje={
          <>
            ¿Borrar <strong>{modalBorrar?.titulo}</strong> (#{modalBorrar?.codigo})?
            {modalBorrar?.docId && modalBorrar.adjuntoId
              ? ' El documento de Google Docs y el archivo adjunto se moverán a la papelera de tu Drive.'
              : modalBorrar?.docId
                ? ' El documento de Google Docs se moverá a la papelera de tu Drive.'
                : modalBorrar?.adjuntoId
                  ? ' El archivo adjunto se moverá a la papelera de tu Drive.'
                  : ''}
          </>
        }
        onCancelar={() => setModalBorrar(null)}
        onConfirmar={async () => {
          if (!modalBorrar) return
          setBorrando(true)
          const { error: err } = await eliminar(modalBorrar.id)
          setBorrando(false)
          if (err) toast.error(err)
          else {
            toast.success('Manual borrado.')
            setModalDetalle(null)
            refetch()
          }
          setModalBorrar(null)
        }}
      />
    </div>
  )
}
