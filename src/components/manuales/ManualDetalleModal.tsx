import { FileText, Loader2, Download, Paperclip, Pencil, SquarePen, Trash2, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { formatFecha } from '@/lib/format'
import type { Manual } from '@/lib/tipos'
import { urlVideoIncrustado } from '@/lib/video'

/**
 * Ficha del manual. La vista previa (del Google Doc o del archivo adjunto) va en
 * un segundo modal que reemplaza a la ficha mientras está abierto (al cerrarlo
 * se vuelve a la ficha).
 *
 * El overlay de carga tapa el iframe hasta su `onLoad`: sin esto se alcanza a
 * ver el Doc ANTERIOR un instante (el iframe conserva su contenido hasta que
 * el `src` nuevo termina de cargar).
 */
export function ManualDetalleModal({
  manual,
  esAdmin,
  onCerrar,
  onEditarDatos,
  onBorrar,
  onEditarContenido,
}: {
  manual: Manual | null
  esAdmin: boolean
  onCerrar: () => void
  onEditarDatos: () => void
  onBorrar: () => void
  onEditarContenido: () => void
}) {
  const [cargandoDoc, setCargandoDoc] = useState(true)
  const [vista, setVista] = useState<'doc' | 'adjunto' | 'video' | null>(null)

  useEffect(() => {
    setVista(null)
  }, [manual?.id])

  if (!manual) return null

  const urlPreview = manual.docId
    ? `https://docs.google.com/document/d/${encodeURIComponent(manual.docId)}/preview`
    : null
  const urlPdf = manual.docId
    ? `https://docs.google.com/document/d/${encodeURIComponent(manual.docId)}/export?format=pdf`
    : null
  const urlEditar =
    manual.docUrl || (manual.docId ? `https://docs.google.com/document/d/${encodeURIComponent(manual.docId)}/edit` : null)

  const idAdjunto = encodeURIComponent(manual.adjuntoId || '')
  const urlVerAdjunto = manual.adjuntoId ? `https://drive.google.com/file/d/${idAdjunto}/preview` : null
  const urlBajarAdjunto = manual.adjuntoId ? `https://drive.google.com/uc?export=download&id=${idAdjunto}` : null

  const idVideo = encodeURIComponent(manual.videoId || '')
  const urlVerVideo = manual.videoId
    ? `https://drive.google.com/file/d/${idVideo}/preview`
    : urlVideoIncrustado(manual.videoUrl || '')
  const urlBajarVideo = manual.videoId ? `https://drive.google.com/uc?export=download&id=${idVideo}` : null

  function abrirVista(cual: 'doc' | 'adjunto' | 'video') {
    setCargandoDoc(true)
    setVista(cual)
  }

  const urlVista =
    vista === 'doc' ? urlPreview : vista === 'adjunto' ? urlVerAdjunto : vista === 'video' ? urlVerVideo : null

  if (urlVista) {
    return (
      <Modal
        abierto
        titulo={`#${manual.codigo} · ${manual.titulo}`}
        onCerrar={() => setVista(null)}
        ancho="max-w-4xl"
        footer={
          <>
            {vista === 'adjunto' && urlBajarAdjunto && (
              <Button variant="outline" onClick={() => window.open(urlBajarAdjunto, '_blank')}>
                <Download /> Descargar
              </Button>
            )}
            {vista === 'video' && urlBajarVideo && (
              <Button variant="outline" onClick={() => window.open(urlBajarVideo, '_blank')}>
                <Download /> Descargar
              </Button>
            )}
            {vista === 'doc' && esAdmin && urlEditar && (
              <Button
                variant="outline"
                onClick={() => {
                  window.open(urlEditar, '_blank') // abrir primero, dentro del gesto del usuario
                  onEditarContenido()
                }}
              >
                <SquarePen /> Editar contenido
              </Button>
            )}
            <Button onClick={() => setVista(null)}>Cerrar</Button>
          </>
        }
      >
        <div className="relative h-[65vh] overflow-hidden rounded-md border border-border bg-secondary/30">
          {cargandoDoc && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-card">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
          <iframe
            key={`${manual.id}-${vista}`}
            src={urlVista}
            title={vista === 'adjunto' ? manual.adjuntoNombre : manual.titulo}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            className="size-full"
            onLoad={() => setCargandoDoc(false)}
          />
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      abierto={manual !== null}
      titulo={`#${manual.codigo} · ${manual.titulo}`}
      onCerrar={onCerrar}
      ancho="max-w-3xl"
      footer={
        <>
          {esAdmin && (
            <Button variant="outline" onClick={onBorrar}>
              <Trash2 className="text-destructive" /> Borrar
            </Button>
          )}
          {esAdmin && (
            <Button variant="outline" onClick={onEditarDatos}>
              <Pencil /> Editar
            </Button>
          )}
          <Button onClick={onCerrar}>Cerrar</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {manual.area && <Badge tono="primary">{manual.area}</Badge>}
          <span className="text-xs text-muted-foreground">
            Creado {formatFecha(manual.fechaCreacion)}
            {manual.usuarioCreador && ` por ${manual.usuarioCreador.toUpperCase()}`}
          </span>
          {manual.fechaModificacion && (
            <span className="text-xs text-muted-foreground">· Modificado {formatFecha(manual.fechaModificacion)}</span>
          )}
          {manual.usuarioModificacion && (
            <span className="text-xs text-muted-foreground">
              · Edición iniciada por {manual.usuarioModificacion.toUpperCase()}
            </span>
          )}
        </div>

        {manual.descripcion && (
          <p className="whitespace-pre-line text-sm text-muted-foreground">{manual.descripcion}</p>
        )}

        {urlPreview ? (
          <div className="flex justify-end">
            <Button
              variant="outline"
              className="h-12 gap-2 rounded-r-none"
              onClick={() => abrirVista('doc')}
            >
              <FileText className="text-primary" />
              <span>Ver documento</span>
            </Button>
            {urlPdf && (
              <Button
                variant="outline"
                size="icon"
                className="-ml-px h-12 w-12 shrink-0 rounded-l-none"
                title="Descargar PDF"
                aria-label="Descargar PDF"
                onClick={() => window.open(urlPdf, '_blank')}
              >
                <Download />
              </Button>
            )}
          </div>
        ) : null}

        {urlVerVideo && (
          <div className="flex justify-end">
            <Button
              variant="outline"
              className={urlBajarVideo ? 'h-12 gap-2 rounded-r-none' : 'h-12 gap-2'}
              onClick={() => abrirVista('video')}
            >
              <Video className="text-primary" />
              <span>Ver video</span>
            </Button>
            {urlBajarVideo && (
              <Button
                variant="outline"
                size="icon"
                className="-ml-px h-12 w-12 shrink-0 rounded-l-none"
                title="Descargar video"
                aria-label="Descargar video"
                onClick={() => window.open(urlBajarVideo, '_blank')}
              >
                <Download />
              </Button>
            )}
          </div>
        )}

        {manual.adjuntoId && (
          <div className="flex justify-end">
            <Button
              variant="outline"
              className="h-12 min-w-0 gap-2 rounded-r-none"
              title={manual.adjuntoNombre}
              onClick={() => abrirVista('adjunto')}
            >
              <Paperclip className="text-primary" />
              <span className="truncate">{manual.adjuntoNombre || 'Archivo adjunto'}</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="-ml-px h-12 w-12 shrink-0 rounded-l-none"
              title="Descargar archivo adjunto"
              aria-label="Descargar archivo adjunto"
              onClick={() => urlBajarAdjunto && window.open(urlBajarAdjunto, '_blank')}
            >
              <Download />
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
