import { FileText, Paperclip, Trash2, Video, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ErrorBox } from '@/components/ui/estado'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import type { DatosManual } from '@/hooks/useManuales'
import { ADJUNTO_MAX_MB, type Manual } from '@/lib/tipos'
import { urlVideoIncrustado } from '@/lib/video'

type Resultado = { error: string | null }

export function ManualFormModal({
  abierto,
  manual,
  areas,
  onCerrar,
  onGuardado,
  crear,
  editar,
  subirAdjunto,
  quitarAdjunto,
  subirVideo,
  enlazarVideo,
  quitarVideo,
  crearDocumento,
  quitarDocumento,
}: {
  abierto: boolean
  /** null = crear, con valor = editar */
  manual: Manual | null
  areas: string[]
  onCerrar: () => void
  onGuardado: () => void
  crear: (datos: DatosManual) => Promise<Resultado & { id?: string }>
  editar: (id: string, datos: DatosManual) => Promise<Resultado>
  subirAdjunto: (id: string, archivo: File) => Promise<Resultado>
  quitarAdjunto: (id: string) => Promise<Resultado>
  subirVideo: (id: string, archivo: File) => Promise<Resultado>
  enlazarVideo: (id: string, url: string) => Promise<Resultado>
  quitarVideo: (id: string) => Promise<Resultado>
  crearDocumento: (id: string) => Promise<Resultado>
  quitarDocumento: (id: string) => Promise<Resultado>
}) {
  const [titulo, setTitulo] = useState('')
  const [area, setArea] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [crearDoc, setCrearDoc] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [quitar, setQuitar] = useState(false)
  const [quitarDoc, setQuitarDoc] = useState(false)
  const [video, setVideo] = useState<File | null>(null)
  const [enlace, setEnlace] = useState('')
  const [quitarVid, setQuitarVid] = useState(false)
  const [claveArchivo, setClaveArchivo] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    setTitulo(manual?.titulo ?? '')
    setArea(manual?.area ?? '')
    setDescripcion(manual?.descripcion ?? '')
    setCrearDoc(false)
    setArchivo(null)
    setQuitar(false)
    setQuitarDoc(false)
    setVideo(null)
    setEnlace('')
    setQuitarVid(false)
    setClaveArchivo((k) => k + 1)
    setError(null)
  }, [abierto, manual])

  function elegirArchivo(f: File | null) {
    if (f && f.size > ADJUNTO_MAX_MB * 1024 * 1024) {
      setError(`El archivo supera el máximo de ${ADJUNTO_MAX_MB} MB.`)
      setArchivo(null)
      setClaveArchivo((k) => k + 1)
      return
    }
    setError(null)
    setArchivo(f)
    if (f) setQuitar(false)
  }

  function elegirVideo(f: File | null) {
    const problema = !f
      ? null
      : !f.type.startsWith('video/')
        ? 'El archivo elegido no es un video.'
        : f.size > ADJUNTO_MAX_MB * 1024 * 1024
          ? `El video supera los ${ADJUNTO_MAX_MB} MB. Súbelo a YouTube o Drive y pega el enlace.`
          : null
    setError(problema)
    if (problema) {
      setVideo(null)
      setClaveArchivo((k) => k + 1)
      return
    }
    setVideo(f)
    if (f) {
      setEnlace('')
      setQuitarVid(false)
    }
  }

  async function onGuardar() {
    const t = titulo.trim()
    if (!t) {
      setError('El título es obligatorio.')
      return
    }
    const url = enlace.trim()
    if (url && !urlVideoIncrustado(url)) {
      setError('El enlace del video debe ser de YouTube o de un archivo de Google Drive.')
      return
    }
    setGuardando(true)
    setError(null)
    const datos: DatosManual = { titulo: t, area: area.trim(), descripcion: descripcion.trim() }

    let id = manual?.id
    if (manual) {
      const r = await editar(manual.id, datos)
      if (r.error) {
        setGuardando(false)
        setError(r.error)
        return
      }
    } else {
      const r = await crear({ ...datos, crearDoc })
      if (r.error || !r.id) {
        setGuardando(false)
        setError(r.error ?? 'No se pudo crear el manual.')
        return
      }
      id = r.id
    }

    // El manual ya está guardado; si falla el adjunto se avisa pero no se pierde lo demás.
    let falloAdjunto: string | null = null
    if (id && archivo) {
      falloAdjunto = (await subirAdjunto(id, archivo)).error
    } else if (id && manual && quitar && manual.adjuntoId) {
      falloAdjunto = (await quitarAdjunto(id)).error
    }
    let falloVideo: string | null = null
    if (id && video) {
      falloVideo = (await subirVideo(id, video)).error
    } else if (id && url) {
      falloVideo = (await enlazarVideo(id, url)).error
    } else if (id && manual && quitarVid) {
      falloVideo = (await quitarVideo(id)).error
    }
    let falloDoc: string | null = null
    if (id && manual && !manual.docId && crearDoc) {
      falloDoc = (await crearDocumento(id)).error
    }
    let falloBorrarDoc: string | null = null
    if (id && manual?.docId && quitarDoc) {
      falloBorrarDoc = (await quitarDocumento(id)).error
    }
    setGuardando(false)

    if (falloBorrarDoc) {
      toast.warning(`Manual guardado, pero no se pudo eliminar el documento: ${falloBorrarDoc}`)
    } else if (falloDoc) {
      toast.warning(`Manual guardado, pero no se pudo crear el documento: ${falloDoc}`)
    } else if (falloAdjunto) {
      toast.warning(`Manual guardado, pero el archivo adjunto falló: ${falloAdjunto}`)
    } else if (falloVideo) {
      toast.warning(`Manual guardado, pero el video falló: ${falloVideo}`)
    } else {
      toast.success(manual ? 'Manual actualizado.' : crearDoc ? 'Manual creado con su documento.' : 'Manual creado.')
    }
    onGuardado()
  }

  const adjuntoActual = manual?.adjuntoId && !quitar ? manual.adjuntoNombre || 'Archivo adjunto' : null

  const videoActual =
    (manual?.videoId || manual?.videoUrl) && !quitarVid ? manual.videoNombre || manual.videoUrl : null

  return (
    <Modal
      abierto={abierto}
      titulo={manual ? 'Editar manual' : 'Nuevo manual'}
      onCerrar={onCerrar}
      footer={
        <>
          <Button variant="outline" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button onClick={onGuardar} disabled={guardando}>
            {guardando
              ? archivo || video
                ? 'Subiendo…'
                : !manual && crearDoc
                  ? 'Creando documento…'
                  : 'Guardando…'
              : manual
                ? 'Guardar'
                : 'Crear'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Título *" hint="Máximo 50 caracteres.">
          <Input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={50} autoFocus />
        </Field>
        <Field label="Área" hint="Máximo 30 caracteres.">
          <Input value={area} onChange={(e) => setArea(e.target.value)} maxLength={30} list="areas-existentes" />
          <datalist id="areas-existentes">
            {areas.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <Field label="Descripción">
          <Textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={3} />
        </Field>

        <Field label="Archivo adjunto" hint={`Opcional. Un archivo, máximo ${ADJUNTO_MAX_MB} MB.`}>
          {archivo || adjuntoActual ? (
            <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <Paperclip className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={archivo?.name ?? adjuntoActual ?? ''}>
                {archivo?.name ?? adjuntoActual}
              </span>
              <button
                type="button"
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                title="Quitar archivo"
                aria-label="Quitar archivo"
                onClick={() => {
                  if (archivo) {
                    setArchivo(null)
                    setClaveArchivo((k) => k + 1)
                  } else setQuitar(true)
                }}
                disabled={guardando}
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <Input
              key={claveArchivo}
              type="file"
              name="adjunto"
              className="h-auto cursor-pointer py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-xs file:font-medium"
              onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)}
              disabled={guardando}
            />
          )}
          {quitar && manual?.adjuntoId && (
            <p className="mt-1 text-xs text-muted-foreground">
              El archivo actual se quitará al guardar.{' '}
              <button type="button" className="underline" onClick={() => setQuitar(false)}>
                Deshacer
              </button>
            </p>
          )}
        </Field>

        <div className="space-y-2">
          {video || videoActual ? (
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Video</p>
              <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <Video className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate" title={video?.name ?? videoActual ?? ''}>
                  {video?.name ?? videoActual}
                </span>
                <button
                  type="button"
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  title="Quitar video"
                  aria-label="Quitar video"
                  onClick={() => {
                    if (video) {
                      setVideo(null)
                      setClaveArchivo((k) => k + 1)
                    } else setQuitarVid(true)
                  }}
                  disabled={guardando}
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
              <Field label="Video" hint={`Opcional. Un video, máximo ${ADJUNTO_MAX_MB} MB.`}>
                <Input
                  key={claveArchivo}
                  type="file"
                  name="video"
                  accept="video/*"
                  className="h-auto cursor-pointer py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-xs file:font-medium"
                  onChange={(e) => elegirVideo(e.target.files?.[0] ?? null)}
                  disabled={guardando}
                />
              </Field>
              <Field hint="Si el video es más grande, pega su enlace.">
                <Input
                  type="url"
                  name="enlaceVideo"
                  aria-label="Enlace del video"
                  placeholder="Enlace de YouTube o Google Drive"
                  value={enlace}
                  onChange={(e) => setEnlace(e.target.value)}
                  disabled={guardando}
                />
              </Field>
            </>
          )}
          {quitarVid && (manual?.videoId || manual?.videoUrl) && (
            <p className="text-xs text-muted-foreground">
              El video actual se quitará al guardar.{' '}
              <button type="button" className="underline" onClick={() => setQuitarVid(false)}>
                Deshacer
              </button>
            </p>
          )}
        </div>

        {manual?.docId && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Documento de Google Docs</p>
            {quitarDoc ? (
              <p className="text-xs text-destructive">
                El documento se eliminará al guardar (irá a la papelera de Drive).{' '}
                <button type="button" className="underline" onClick={() => setQuitarDoc(false)} disabled={guardando}>
                  Deshacer
                </button>
              </p>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <FileText className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">Documento del manual</span>
                <button
                  type="button"
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
                  title="Eliminar documento"
                  aria-label="Eliminar documento"
                  onClick={() => setQuitarDoc(true)}
                  disabled={guardando}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {(!manual || !manual.docId) && (
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
            <input
              type="checkbox"
              name="crearDoc"
              className="mt-0.5 size-4 accent-primary"
              checked={crearDoc}
              onChange={(e) => setCrearDoc(e.target.checked)}
              disabled={guardando}
            />
            <span>
              Crear documento en Google Docs
              <span className="block text-xs text-muted-foreground">
                Si no lo marcas, podrás crearlo después.
              </span>
            </span>
          </label>
        )}

        {error && <ErrorBox mensaje={error} />}
      </div>
    </Modal>
  )
}
