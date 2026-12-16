/**
 * Procedimientos - Backend (Google Apps Script)
 *
 * Gestiona los registros de manuales (en Google Sheets) y crea
 * automáticamente un Google Doc por cada manual dentro de una carpeta
 * de tu Google Drive.
 *
 * Despliegue:
 *   Extensiones > Apps Script > pegar este archivo
 *   > Configuración del proyecto > Propiedades del script > agregar FOLDER_ID
 *     (ver getFolderId_ más abajo)
 *   > Implementar > Aplicación web
 *   > Ejecutar como: Yo | Quién tiene acceso: Cualquier usuario
 *
 * La hoja debe tener dos pestañas:
 *   "Procedimientos": id | codigo | titulo | descripcion | area |
 *                     fechaCreacion | fechaModificacion |
 *                     usuarioCreador | usuarioModificacion | docId | docUrl |
 *                     adjuntoId | adjuntoNombre |
 *                     videoId | videoNombre | videoUrl
 *   "Usuarios":      usuario | password | rol | activo
 */

// ID de la carpeta de Drive donde se crearán los documentos.
// NO se pega acá: se guarda como Script Property (Configuración del proyecto
// > Propiedades del script > agregar "FOLDER_ID"), así sobrevive a que
// vuelvas a pegar este archivo en el futuro. Es la parte final de la URL de
// la carpeta: https://drive.google.com/drive/folders/AQUI_VA_EL_ID
function getFolderId_() {
  return PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
}

var SHEET_MANUALES = 'Procedimientos';
var SHEET_USUARIOS = 'Usuarios';

// Índices de columnas (0-based) de la pestaña Procedimientos.
var COL = {
  id: 0, codigo: 1, titulo: 2, descripcion: 3, area: 4,
  fechaCreacion: 5, fechaModificacion: 6,
  usuarioCreador: 7, usuarioModificacion: 8, docId: 9, docUrl: 10,
  adjuntoId: 11, adjuntoNombre: 12,
  videoId: 13, videoNombre: 14, videoUrl: 15
};

// Tamaño máximo del archivo adjunto (bytes ya decodificados).
var ADJUNTO_MAX_BYTES = 20 * 1024 * 1024;

function doGet() {
  return jsonOut_({ ok: true, service: 'procedimientos' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Solicitud inválida' });
  }

  try {
    switch (body.action) {
      case 'login':         return handleLogin_(body);
      case 'listManuales':  return handleListManuales_(body);
      case 'createManual':  return handleCreateManual_(body);
      case 'updateManual':  return handleUpdateManual_(body);
      case 'marcarEdicion': return handleMarcarEdicion_(body);
      case 'deleteManual':  return handleDeleteManual_(body);
      case 'crearDocumento': return handleCrearDocumento_(body);
      case 'quitarDocumento': return handleQuitarDocumento_(body);
      case 'subirAdjunto':  return handleSubirAdjunto_(body);
      case 'quitarAdjunto': return handleQuitarAdjunto_(body);
      case 'subirVideo':    return handleSubirVideo_(body);
      case 'enlazarVideo':  return handleEnlazarVideo_(body);
      case 'quitarVideo':   return handleQuitarVideo_(body);
      case 'listUsuarios':  return handleListUsuarios_(body);
      case 'createUsuario': return handleCreateUsuario_(body);
      case 'updateUsuario': return handleUpdateUsuario_(body);
      case 'deleteUsuario': return handleDeleteUsuario_(body);
      case 'cambiarMiPassword': return handleCambiarMiPassword_(body);
      default:              return jsonOut_({ ok: false, error: 'Acción desconocida' });
    }
  } catch (err) {
    // "codigo" deja que el frontend distinga una sesión caída de cualquier
    // otro error sin depender del texto del mensaje (ver requireAuth_).
    return jsonOut_({
      ok: false,
      error: err.message || ('Error del servidor: ' + err),
      codigo: err.codigo || ''
    });
  }
}

// ---------- Autenticación ----------

function handleLogin_(body) {
  var user = findUser_(body.usuario, body.password);
  if (!user) return jsonOut_({ ok: false, error: 'Usuario o contraseña incorrectos' });
  return jsonOut_({ ok: true, usuario: user.usuario, rol: user.rol });
}

/**
 * Valida credenciales y devuelve el usuario, o lanza error.
 * El error lleva codigo 'SESION' para que el frontend cierre la sesión en vez
 * de mostrar el error en cada pantalla (pasa si te desactivan, te renombran o
 * te cambian la contraseña mientras estabas dentro).
 */
function requireAuth_(body) {
  var user = findUser_(body.usuario, body.password);
  if (!user) {
    var e = new Error('Sesión no válida. Vuelve a iniciar sesión.');
    e.codigo = 'SESION';
    throw e;
  }
  return user;
}

/** Valida que el usuario sea Admin, o lanza error. */
function requireAdmin_(body) {
  var user = requireAuth_(body);
  if (user.rol !== 'admin') throw new Error('No autorizado: se requiere rol Admin.');
  return user;
}

/**
 * Busca un usuario activo con usuario y contraseña coincidentes.
 * Devuelve { usuario, rol, activo } o null.
 */
function findUser_(usuario, password) {
  var nombre = String(usuario || '').trim();
  var pass = String(password || '');
  if (!nombre || !pass) return null;

  var rows = getSheet_(SHEET_USUARIOS).getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var rowUsuario = String(rows[i][0]).trim();
    var rowPass = String(rows[i][1]);
    // El usuario no distingue mayúsculas/minúsculas; la contraseña sí.
    if (rowUsuario.toUpperCase() === nombre.toUpperCase() && rowPass === pass && esActivo_(rows[i][3])) {
      return {
        usuario: rowUsuario,
        rol: normalizarRol_(rows[i][2]),
        activo: true
      };
    }
  }
  return null;
}

// ---------- Manuales ----------

function handleListManuales_(body) {
  requireAuth_(body);
  var rows = getSheet_(SHEET_MANUALES).getDataRange().getValues();
  var manuales = [];
  for (var i = 1; i < rows.length; i++) {
    if (!String(rows[i][COL.id]).trim()) continue;
    var m = rowToManual_(rows[i]);
    // La FECHA de "modificado" es la más reciente entre la guardada en la hoja
    // (descripción, adjunto, video) y la modificación real del Google Doc.
    // El "editado por" sale de la ficha: lo guarda quien pulsa "Editar contenido".
    m.fechaModificacion = masReciente_(m.fechaModificacion, fechaModDoc_(m.docId, m.fechaCreacion));
    manuales.push(m);
  }
  // Más recientes primero.
  manuales.sort(function (a, b) {
    return String(b.fechaCreacion).localeCompare(String(a.fechaCreacion));
  });
  return jsonOut_({ ok: true, manuales: manuales });
}

/**
 * Ejecuta `fn` con el lock del script tomado. TODA lectura que decide una
 * escritura (buscar la fila, validar duplicados, contar admins, comprobar el
 * estado) debe hacerse DENTRO de `fn`: si se hace antes, otra petición puede
 * insertar o borrar filas entre la búsqueda y la escritura y el cambio caería
 * en otra fila. `flush()` confirma las escrituras antes de soltar el lock, así
 * la siguiente ejecución que lo tome ya las ve.
 */
function conLock_(fn, esperaMs) {
  var lock = LockService.getScriptLock();
  lock.waitLock(esperaMs || 15000);
  try {
    return fn();
  } finally {
    try { SpreadsheetApp.flush(); } catch (e) {}
    lock.releaseLock();
  }
}

/** Manda un archivo de Drive a la papelera sin fallar si ya no existe. */
function papelera_(id) {
  if (!id) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) {}
}

function handleCreateManual_(body) {
  var user = requireAdmin_(body);
  var titulo = String(body.titulo || '').trim().slice(0, 50);
  var area = String(body.area || '').trim().slice(0, 30);
  var descripcion = String(body.descripcion || '').trim();
  // Por compatibilidad, si no llega el campo se crea el documento como antes.
  var crearDoc = body.crearDoc !== false;

  if (!titulo) throw new Error('El título es obligatorio.');

  var sheet = getSheet_(SHEET_MANUALES);
  var folder = obtenerCarpeta_();

  // El código se asigna automáticamente. Se calcula y se inserta dentro del
  // lock para que dos creaciones simultáneas no obtengan el mismo número.
  var manual = conLock_(function () {
    var codigo = String(siguienteCodigo_(sheet));

    var docId = '';
    var docUrl = '';
    if (crearDoc) {
      var d = crearDocEnBlanco_(codigo, titulo, folder);
      docId = d.docId;
      docUrl = d.docUrl;
    }

    try {
      var id = Utilities.getUuid();
      var fila = [];
      fila[COL.id] = id;
      fila[COL.codigo] = codigo;
      fila[COL.titulo] = titulo;
      fila[COL.descripcion] = descripcion;
      fila[COL.area] = area;
      fila[COL.fechaCreacion] = new Date().toISOString();
      fila[COL.fechaModificacion] = '';
      fila[COL.usuarioCreador] = user.usuario;
      fila[COL.usuarioModificacion] = '';
      fila[COL.docId] = docId;
      fila[COL.docUrl] = docUrl;
      fila[COL.adjuntoId] = '';
      fila[COL.adjuntoNombre] = '';
      fila[COL.videoId] = '';
      fila[COL.videoNombre] = '';
      fila[COL.videoUrl] = '';
      sheet.appendRow(fila);
      return rowToManual_(filaPorId_(sheet, id).valores);
    } catch (e) {
      // Si la fila no se pudo escribir, el Doc recién creado no debe quedar huérfano en Drive.
      papelera_(docId);
      throw e;
    }
  });

  return jsonOut_({ ok: true, manual: manual });
}

/** Crea un Google Doc en blanco dentro de la carpeta y lo comparte en lectura. */
function crearDocEnBlanco_(codigo, titulo, folder) {
  var doc = DocumentApp.create(codigo + ' - ' + titulo);
  doc.saveAndClose();
  var docId = doc.getId();
  var file = DriveApp.getFileById(docId);
  moverACarpeta_(file, folder);
  compartirLectura_(file);
  return { docId: docId, docUrl: 'https://docs.google.com/document/d/' + docId + '/edit' };
}

/** Crea el Google Doc de un manual que se creó sin documento. */
function handleCrearDocumento_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  var folder = obtenerCarpeta_();

  var manual = conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    if (String(encontrada.valores[COL.docId] || '').trim()) {
      throw new Error('Este manual ya tiene documento.');
    }
    var d = crearDocEnBlanco_(
      String(encontrada.valores[COL.codigo]),
      String(encontrada.valores[COL.titulo]),
      folder
    );
    try {
      sheet.getRange(encontrada.indice, COL.docId + 1, 1, 2).setValues([[d.docId, d.docUrl]]);
    } catch (e) {
      papelera_(d.docId);
      throw e;
    }
    return rowToManual_(filaPorId_(sheet, id).valores);
  });
  return jsonOut_({ ok: true, manual: manual });
}

/** Elimina el Google Doc de un manual (va a la papelera de Drive, recuperable 30 días). */
function handleQuitarDocumento_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    var docId = String(encontrada.valores[COL.docId] || '').trim();
    // La fecha que aportaba el Doc se guarda en la hoja para no perderla al eliminarlo.
    var fechaDoc = fechaModDoc_(docId, normalizarFecha_(encontrada.valores[COL.fechaCreacion]));
    var guardada = normalizarFecha_(encontrada.valores[COL.fechaModificacion]);
    sheet.getRange(encontrada.indice, COL.fechaModificacion + 1).setValue(masReciente_(guardada, fechaDoc));
    // "editado por", docId y docUrl son columnas contiguas: una sola escritura.
    sheet.getRange(encontrada.indice, COL.usuarioModificacion + 1, 1, 3).setValues([['', '', '']]);
    // El archivo se descarta solo cuando la fila ya dejó de apuntar a él.
    papelera_(docId);
  });
  return jsonOut_({ ok: true });
}

/** Sube (o reemplaza) el archivo adjunto de un manual. */
function handleSubirAdjunto_(body) {
  requireAdmin_(body);
  return subirArchivo_(body, function (encontrada, sheet, fileId, nombre) {
    sheet.getRange(encontrada.indice, COL.adjuntoId + 1, 1, 2).setValues([[fileId, nombre]]);
    return String(encontrada.valores[COL.adjuntoId] || '').trim();
  });
}

/** Sube (o reemplaza) el video de un manual; si había un enlace, lo sustituye. */
function handleSubirVideo_(body) {
  requireAdmin_(body);
  if (String(body.tipo || '').indexOf('video/') !== 0) {
    throw new Error('El archivo no es un video.');
  }
  return subirArchivo_(body, function (encontrada, sheet, fileId, nombre) {
    return escribirVideo_(sheet, encontrada, fileId, nombre, '');
  });
}

/** Guarda como video de un manual un enlace de YouTube o Google Drive. */
function handleEnlazarVideo_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');
  var url = String(body.url || '').trim();
  if (url.length > 500 || !/^https:\/\/((www\.|m\.)?youtube\.com|youtu\.be|drive\.google\.com)\//i.test(url)) {
    throw new Error('El enlace debe ser de YouTube o de Google Drive.');
  }

  var sheet = getSheet_(SHEET_MANUALES);
  conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    // Si antes había un video subido, su archivo va a la papelera.
    var anteriorId = escribirVideo_(sheet, encontrada, '', '', url);
    marcarModificado_(sheet, encontrada);
    papelera_(anteriorId);
  });
  return jsonOut_({ ok: true });
}

/** Quita el video de un manual (si era un archivo subido, va a la papelera de Drive). */
function handleQuitarVideo_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    var anteriorId = escribirVideo_(sheet, encontrada, '', '', '');
    marcarModificado_(sheet, encontrada);
    papelera_(anteriorId);
  });
  return jsonOut_({ ok: true });
}

/** Escribe las tres columnas del video y devuelve el id del archivo que había antes. */
function escribirVideo_(sheet, encontrada, videoId, videoNombre, videoUrl) {
  sheet.getRange(encontrada.indice, COL.videoId + 1, 1, 3).setValues([[videoId, videoNombre, videoUrl]]);
  return String(encontrada.valores[COL.videoId] || '').trim();
}

/**
 * Sube un archivo a la carpeta y lo asocia a un manual.
 * body: { id, nombre, tipo, datos } con `datos` en base64 (sin prefijo data:).
 * `guardar` escribe la fila (dentro del lock) y devuelve el id del archivo anterior.
 */
function subirArchivo_(body, guardar) {
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');
  var nombre = String(body.nombre || '').trim().replace(/[\\\/:*?"<>|]/g, '_').slice(0, 120);
  if (!nombre) throw new Error('Falta el nombre del archivo.');
  if (!body.datos) throw new Error('El archivo está vacío.');

  var bytes = Utilities.base64Decode(String(body.datos));
  if (!bytes.length) throw new Error('El archivo está vacío.');
  if (bytes.length > ADJUNTO_MAX_BYTES) {
    throw new Error('El archivo supera el máximo de ' + (ADJUNTO_MAX_BYTES / 1024 / 1024) + ' MB.');
  }

  var sheet = getSheet_(SHEET_MANUALES);
  var folder = obtenerCarpeta_();

  var manual = conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');

    var blob = Utilities.newBlob(bytes, String(body.tipo || 'application/octet-stream'),
      String(encontrada.valores[COL.codigo]) + ' - ' + nombre);
    var file = folder.createFile(blob);
    var anteriorId;
    try {
      compartirLectura_(file);
      anteriorId = guardar(encontrada, sheet, file.getId(), nombre);
      marcarModificado_(sheet, encontrada);
    } catch (e) {
      papelera_(file.getId()); // no dejar el archivo nuevo huérfano si la fila no se actualizó
      throw e;
    }

    // Solo cuando la fila ya apunta al archivo nuevo se manda el anterior a la papelera.
    papelera_(anteriorId);
    return rowToManual_(filaPorId_(sheet, id).valores);
  }, 30000);
  return jsonOut_({ ok: true, manual: manual });
}

/** Quita el adjunto de un manual (el archivo va a la papelera de Drive). */
function handleQuitarAdjunto_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    var adjuntoId = String(encontrada.valores[COL.adjuntoId] || '').trim();
    sheet.getRange(encontrada.indice, COL.adjuntoId + 1, 1, 2).setValues([['', '']]);
    marcarModificado_(sheet, encontrada);
    papelera_(adjuntoId);
  });
  return jsonOut_({ ok: true });
}

/** Anota en la hoja que el manual se modificó ahora. */
function marcarModificado_(sheet, encontrada) {
  sheet.getRange(encontrada.indice, COL.fechaModificacion + 1).setValue(new Date().toISOString());
}

/** De dos fechas ISO (o ''), devuelve la más reciente. */
function masReciente_(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

/** Devuelve el siguiente código: el mayor número existente + 1 (empieza en 1). */
function siguienteCodigo_(sheet) {
  var rows = sheet.getDataRange().getValues();
  var max = 0;
  for (var i = 1; i < rows.length; i++) {
    var n = parseInt(String(rows[i][COL.codigo]).replace(/[^0-9]/g, ''), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  return max + 1;
}

function handleUpdateManual_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var titulo = String(body.titulo || '').trim().slice(0, 50);
  var area = String(body.area || '').trim().slice(0, 30);
  var descripcion = String(body.descripcion || '').trim();
  if (!titulo) throw new Error('El título es obligatorio.');

  var sheet = getSheet_(SHEET_MANUALES);

  // El código es automático y no se modifica. Solo se actualizan los datos de
  // la ficha. "modificado" solo cambia si cambia la descripción (no por título o
  // área). No se renombra el Doc (renombrarlo alteraría su fecha de modificación).
  var manual = conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    var antes = String(encontrada.valores[COL.descripcion]).replace(/\r\n/g, '\n').trim();
    var cambioDescripcion = antes !== descripcion.replace(/\r\n/g, '\n');
    // título, descripción y área son columnas contiguas: una sola escritura.
    sheet.getRange(encontrada.indice, COL.titulo + 1, 1, 3).setValues([[titulo, descripcion, area]]);
    if (cambioDescripcion) marcarModificado_(sheet, encontrada);
    return rowToManual_(filaPorId_(sheet, id).valores);
  });

  return jsonOut_({ ok: true, manual: manual });
}

/**
 * Registra quién va a editar el contenido (al pulsar "Editar contenido").
 * Solo guarda el "editado por"; la FECHA de modificación se sigue tomando
 * de la última actualización real del Google Doc al listar.
 */
function handleMarcarEdicion_(body) {
  var user = requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    sheet.getRange(encontrada.indice, COL.usuarioModificacion + 1).setValue(user.usuario);
  }, 10000);
  return jsonOut_({ ok: true });
}

function handleDeleteManual_(body) {
  requireAdmin_(body);
  var id = String(body.id || '').trim();
  if (!id) throw new Error('Falta el identificador del manual.');

  var sheet = getSheet_(SHEET_MANUALES);
  var archivos = conLock_(function () {
    var encontrada = filaPorId_(sheet, id);
    if (!encontrada) throw new Error('El manual ya no existe.');
    var ids = {
      docId: String(encontrada.valores[COL.docId] || '').trim(),
      adjuntoId: String(encontrada.valores[COL.adjuntoId] || '').trim(),
      videoId: String(encontrada.valores[COL.videoId] || '').trim()
    };
    sheet.deleteRow(encontrada.indice);
    return ids;
  }, 10000);

  // Los archivos van a la papelera (recuperables 30 días desde Drive), ya fuera del lock.
  papelera_(archivos.adjuntoId);
  papelera_(archivos.videoId);
  papelera_(archivos.docId);

  return jsonOut_({ ok: true });
}

// ---------- Usuarios ----------

function handleListUsuarios_(body) {
  requireAdmin_(body);
  var rows = getSheet_(SHEET_USUARIOS).getDataRange().getValues();
  var usuarios = [];
  for (var i = 1; i < rows.length; i++) {
    var nombre = String(rows[i][0]).trim();
    if (!nombre) continue;
    usuarios.push({
      usuario: nombre,
      rol: normalizarRol_(rows[i][2]),
      activo: esActivo_(rows[i][3])
    });
  }
  return jsonOut_({ ok: true, usuarios: usuarios });
}

function handleCreateUsuario_(body) {
  requireAdmin_(body);
  var nombre = String(body.nuevoUsuario || '').trim().toUpperCase(); // nombres siempre en mayúsculas
  var password = String(body.nuevaPassword || '');
  var rol = normalizarRol_(body.rol);
  var activo = body.activo !== false;

  if (!nombre) throw new Error('El nombre de usuario es obligatorio.');
  if (!password) throw new Error('La contraseña inicial es obligatoria.');

  var sheet = getSheet_(SHEET_USUARIOS);
  conLock_(function () {
    if (usuarioExiste_(sheet, nombre)) throw new Error('Ya existe un usuario con ese nombre.');
    sheet.appendRow([nombre, password, rol, activo]);
  }, 10000);
  return jsonOut_({ ok: true });
}

function handleUpdateUsuario_(body) {
  requireAdmin_(body);
  var nombre = String(body.targetUsuario || '').trim();
  if (!nombre) throw new Error('Falta el usuario a editar.');
  var rol = normalizarRol_(body.rol);
  var activo = body.activo !== false;
  var nuevaPassword = String(body.nuevaPassword || '');
  var nuevoNombre = String(body.nuevoUsuario || '').trim().toUpperCase(); // nombres siempre en mayúsculas

  var sheet = getSheet_(SHEET_USUARIOS);
  var seRenombra = !!nuevoNombre && nuevoNombre !== nombre.toUpperCase();

  conLock_(function () {
    var encontrada = usuarioPorNombre_(sheet, nombre);
    if (!encontrada) throw new Error('El usuario ya no existe.');

    // Evita dejar el sistema sin ningún Admin activo.
    var eraAdminActivo = normalizarRol_(encontrada.valores[2]) === 'admin' && esActivo_(encontrada.valores[3]);
    var seguiraSiendoAdminActivo = rol === 'admin' && activo;
    if (eraAdminActivo && !seguiraSiendoAdminActivo && contarAdminsActivos_(sheet) <= 1) {
      throw new Error('No puedes quitar el último Admin activo.');
    }

    // Renombrar es opcional: solo si viene un nombre distinto al actual.
    if (seRenombra && usuarioExiste_(sheet, nuevoNombre)) {
      throw new Error('Ya existe un usuario con ese nombre.');
    }

    // usuario, contraseña, rol y activo son las 4 primeras columnas: una sola escritura.
    sheet.getRange(encontrada.indice, 1, 1, 4).setValues([[
      seRenombra ? nuevoNombre : encontrada.valores[0],
      nuevaPassword ? nuevaPassword : encontrada.valores[1],
      rol,
      activo
    ]]);
  }, 10000);
  return jsonOut_({ ok: true, usuario: seRenombra ? nuevoNombre : nombre.toUpperCase() });
}

function handleDeleteUsuario_(body) {
  var actual = requireAdmin_(body);
  var nombre = String(body.targetUsuario || '').trim();
  if (!nombre) throw new Error('Falta el usuario a borrar.');
  if (nombre === actual.usuario) throw new Error('No puedes borrarte a ti mismo.');

  var sheet = getSheet_(SHEET_USUARIOS);
  conLock_(function () {
    var encontrada = usuarioPorNombre_(sheet, nombre);
    if (!encontrada) throw new Error('El usuario ya no existe.');

    var esAdminActivo = normalizarRol_(encontrada.valores[2]) === 'admin' && esActivo_(encontrada.valores[3]);
    if (esAdminActivo && contarAdminsActivos_(sheet) <= 1) {
      throw new Error('No puedes borrar el último Admin activo.');
    }
    sheet.deleteRow(encontrada.indice);
  }, 10000);
  return jsonOut_({ ok: true });
}

/** Cualquier usuario autenticado cambia su propia contraseña (sin requerir rol Admin). */
function handleCambiarMiPassword_(body) {
  var user = requireAuth_(body);
  var nuevaPassword = String(body.nuevaPassword || '');
  if (!nuevaPassword) throw new Error('La nueva contraseña es obligatoria.');

  var sheet = getSheet_(SHEET_USUARIOS);
  conLock_(function () {
    var encontrada = usuarioPorNombre_(sheet, user.usuario);
    if (!encontrada) throw new Error('El usuario ya no existe.');
    sheet.getRange(encontrada.indice, 2).setValue(nuevaPassword);
  }, 10000);
  return jsonOut_({ ok: true });
}

// ---------- Helpers de Drive ----------

function obtenerCarpeta_() {
  var folderId = getFolderId_();
  if (!folderId) {
    throw new Error('El backend no está configurado: falta la propiedad FOLDER_ID (Configuración del proyecto > Propiedades del script).');
  }
  try {
    return DriveApp.getFolderById(folderId);
  } catch (e) {
    throw new Error('No se pudo abrir la carpeta de Drive (FOLDER_ID). Revisa el ID y los permisos.');
  }
}

/** Mueve un archivo a la carpeta destino, quitándolo de cualquier otra. */
function moverACarpeta_(file, folder) {
  folder.addFile(file);
  var padres = file.getParents();
  while (padres.hasNext()) {
    var p = padres.next();
    if (p.getId() !== folder.getId()) p.removeFile(file);
  }
}

/**
 * Devuelve la fecha (ISO) de la última modificación real del Google Doc,
 * o '' si nunca se editó tras crearse (o si no se puede leer).
 * Se compara contra la fecha de creación con un pequeño margen para
 * ignorar la diferencia de milisegundos del propio alta.
 */
function fechaModDoc_(docId, fechaCreacion) {
  if (!docId) return '';
  try {
    var last = DriveApp.getFileById(docId).getLastUpdated();
    if (!last) return '';
    var lastMs = last.getTime();
    var creaMs = fechaCreacion ? new Date(fechaCreacion).getTime() : 0;
    if (creaMs && lastMs <= creaMs + 5000) return ''; // sin cambios tras crearse
    return last.toISOString();
  } catch (e) {
    return '';
  }
}

/** Comparte el archivo como "cualquiera con el enlace puede ver". */
function compartirLectura_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // Algunos dominios de Workspace restringen este tipo de uso compartido.
    // El registro se crea igualmente; ajusta el permiso a mano si hace falta.
  }
}

// ---------- Helpers de hoja ----------

function getSheet_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('No existe la pestaña "' + name + '" en la hoja de cálculo.');
  return sheet;
}

function rowToManual_(row) {
  return {
    id: String(row[COL.id]),
    codigo: row[COL.codigo] === '' ? '' : String(row[COL.codigo]),
    titulo: String(row[COL.titulo]),
    descripcion: String(row[COL.descripcion]),
    area: String(row[COL.area]),
    fechaCreacion: normalizarFecha_(row[COL.fechaCreacion]),
    fechaModificacion: normalizarFecha_(row[COL.fechaModificacion]),
    usuarioCreador: String(row[COL.usuarioCreador]),
    usuarioModificacion: String(row[COL.usuarioModificacion]),
    docId: String(row[COL.docId] || ''),
    docUrl: String(row[COL.docUrl] || ''),
    adjuntoId: String(row[COL.adjuntoId] || ''),
    adjuntoNombre: String(row[COL.adjuntoNombre] || ''),
    videoId: String(row[COL.videoId] || ''),
    videoNombre: String(row[COL.videoNombre] || ''),
    videoUrl: String(row[COL.videoUrl] || '')
  };
}

/** Devuelve { indice (1-based), valores } de la fila con ese id, o null. */
function filaPorId_(sheet, id) {
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][COL.id]).trim() === String(id).trim()) {
      return { indice: i + 1, valores: rows[i] };
    }
  }
  return null;
}

function usuarioPorNombre_(sheet, nombre) {
  var buscado = String(nombre).trim().toUpperCase();
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === buscado) {
      return { indice: i + 1, valores: rows[i] };
    }
  }
  return null;
}

function usuarioExiste_(sheet, nombre) {
  return !!usuarioPorNombre_(sheet, nombre);
}

function contarAdminsActivos_(sheet) {
  var rows = sheet.getDataRange().getValues();
  var total = 0;
  for (var i = 1; i < rows.length; i++) {
    if (normalizarRol_(rows[i][2]) === 'admin' && esActivo_(rows[i][3])) total++;
  }
  return total;
}

function normalizarRol_(valor) {
  return String(valor || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

/** Acepta TRUE, SI, SÍ o X (casilla de verificación) como "activo". */
function esActivo_(valor) {
  if (valor === true) return true;
  if (valor === false) return false;
  var texto = String(valor).trim().toUpperCase().replace('Í', 'I');
  return texto === 'TRUE' || texto === 'SI' || texto === 'X' || texto === '1';
}

/** Normaliza una fecha a texto ISO; Sheets puede convertir la celda a Date. */
function normalizarFecha_(valor) {
  if (valor instanceof Date) return valor.toISOString();
  var str = String(valor || '').trim();
  return str;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
