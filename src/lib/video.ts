/**
 * Convierte un enlace de YouTube o Google Drive en la dirección que se puede
 * incrustar en un iframe. Devuelve null si el enlace no es de esos servicios.
 */
export function urlVideoIncrustado(enlace: string): string | null {
  let url: URL
  try {
    url = new URL(enlace.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null

  const host = url.hostname.replace(/^(www|m)\./, '')
  const partes = url.pathname.split('/').filter(Boolean)

  if (host === 'youtu.be' || host === 'youtube.com') {
    let id: string | null | undefined
    if (host === 'youtu.be') id = partes[0]
    else if (partes[0] === 'watch') id = url.searchParams.get('v')
    else if (['shorts', 'embed', 'live'].includes(partes[0])) id = partes[1]
    return id && /^[\w-]{6,}$/.test(id) ? `https://www.youtube.com/embed/${id}` : null
  }

  if (host === 'drive.google.com') {
    const id = partes[0] === 'file' && partes[1] === 'd' ? partes[2] : url.searchParams.get('id')
    return id && /^[\w-]{10,}$/.test(id) ? `https://drive.google.com/file/d/${id}/preview` : null
  }

  return null
}
