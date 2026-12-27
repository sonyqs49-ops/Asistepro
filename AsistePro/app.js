const $ = (s) => document.querySelector(s);

// Si falta algo, se explica en pantalla en lugar de dejarla en blanco
function detener(texto) {
  $('#aviso-texto').textContent = texto;
  throw new Error(texto);
}
if (typeof supabase === 'undefined') detener('No cargó la librería de Supabase. Revisa tu conexión a internet.');
if (typeof SUPABASE_URL === 'undefined' || !SUPABASE_URL.startsWith('https://') || SUPABASE_ANON_KEY.startsWith('PEGA')) {
  detener('Falta configurar config.js: pega la URL del proyecto y la clave pública de Supabase, guarda y recarga.');
}
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
$('#aviso').hidden = true;

let perfil = null;          // datos del usuario conectado
let modoRegistro = false;
let editandoAsis = null;    // id en edición (null = crear)
let editandoCurso = null;

const esAdmin = () => perfil?.rol === 'admin';

function avisar(texto, esError = false) {
  const m = $('#mensaje');
  m.textContent = texto;
  m.className = esError ? 'error' : 'ok';
  m.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => (m.hidden = true), 5000);
}

function traducir(error) {
  if (error.code === '23505') return 'Ese registro ya existe.';
  if (error.code === '23503') return 'No se puede eliminar: el curso tiene asistencias registradas.';
  if (error.code === '42501') return 'No tienes permiso para esta acción.';
  if (error.message === 'Invalid login credentials') return 'Correo o contraseña incorrectos.';
  return error.message;
}

// Ejecuta una operación y muestra el resultado. Si RLS no deja tocar la fila, devuelve 0 filas.
async function guardar(consulta, exito) {
  const { data, error } = await consulta.select();
  if (error) return avisar(traducir(error), true), false;
  if (!data.length) return avisar('No tienes permiso para esta acción.', true), false;
  avisar(exito);
  return true;
}

// Crea elementos con textContent (evita inyección de HTML)
function celda(fila, contenido, clase) {
  const td = document.createElement('td');
  if (clase) td.className = clase;
  td.append(contenido);
  fila.append(td);
  return td;
}
function boton(texto, accion, clase = 'suave') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.className = clase;
  b.onclick = accion;
  return b;
}
function opciones(select, filas) {
  select.replaceChildren(...filas.map((f) => new Option(f.nombre, f.id)));
}
function vacio(tbody, columnas, texto) {
  const tr = document.createElement('tr');
  celda(tr, texto).colSpan = columnas;
  tbody.append(tr);
}

// ---------- Autenticación ----------
$('#btn-modo').onclick = () => {
  modoRegistro = !modoRegistro;
  $('#campo-nombre').hidden = !modoRegistro;
  $('#btn-acceso').textContent = modoRegistro ? 'Crear cuenta' : 'Iniciar sesión';
  $('#btn-modo').textContent = modoRegistro
    ? '¿Ya tienes cuenta? Inicia sesión'
    : '¿No tienes cuenta? Regístrate';
};

$('#form-acceso').onsubmit = async (e) => {
  e.preventDefault();
  const { nombre, email, password } = Object.fromEntries(new FormData(e.target));
  const { data, error } = modoRegistro
    ? await db.auth.signUp({ email, password, options: { data: { nombre } } })
    : await db.auth.signInWithPassword({ email, password });
  if (error) return avisar(traducir(error), true);
  if (!data.session) return avisar('Cuenta creada. Revisa tu correo para confirmarla.');
  e.target.reset();
};

$('#btn-salir').onclick = () => db.auth.signOut();

// Página protegida: sin sesión solo se ve el formulario de acceso
async function mostrar(session) {
  if (!session) {
    perfil = null;
    $('#panel').hidden = true;
    $('#acceso').hidden = false;
    document.querySelectorAll('tbody').forEach((t) => t.replaceChildren());
    return;
  }
  const { data, error } = await db.from('profiles').select('*').eq('id', session.user.id).single();
  if (error) return avisar(traducir(error), true);
  perfil = data;
  document.body.classList.toggle('es-admin', esAdmin());
  $('#quien').textContent = `${perfil.nombre} (${perfil.rol})`;
  $('#acceso').hidden = true;
  $('#panel').hidden = false;
  cancelarAsis();
  cancelarCurso();
  abrirVista(esAdmin() ? 'lista' : 'asistencias');
}

db.auth.onAuthStateChange((evento, session) => {
  if (evento === 'TOKEN_REFRESHED') return;
  if (session && perfil?.id === session.user.id) return;
  setTimeout(() => mostrar(session), 0); // evita bloquear el cliente de Auth
});

// ---------- Navegación ----------
function abrirVista(vista) {
  if (vista !== 'cursos' && vista !== 'asistencias' && !esAdmin()) vista = 'asistencias';
  ['lista', 'asistencias', 'cursos', 'usuarios'].forEach((v) => ($(`#vista-${v}`).hidden = v !== vista));
  document.querySelectorAll('nav button').forEach((b) =>
    b.classList.toggle('activo', b.dataset.vista === vista));
  if (vista === 'lista') cargarLista();
  if (vista === 'asistencias') { cancelarAsis(); cargarAsistencias(); }
  if (vista === 'cursos') cargarCursos();
  if (vista === 'usuarios') cargarUsuarios();
}
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => abrirVista(b.dataset.vista)));

// ---------- Pasar lista (solo admin) ----------
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
let pedido = 0; // evita que una carga antigua pise a la más reciente

async function cargarLista() {
  const turno = ++pedido;
  const form = $('#form-lista');
  const tbody = $('#lista-estudiantes');
  tbody.replaceChildren();
  $('#btn-lista').disabled = true;
  if (!form.fecha.value) form.fecha.value = hoy();

  const cursos = await db.from('cursos').select('*').order('nombre');
  if (cursos.error) return avisar(traducir(cursos.error), true);
  const elegido = form.curso_id.value;
  opciones(form.curso_id, cursos.data);
  if (cursos.data.some((c) => String(c.id) === elegido)) form.curso_id.value = elegido;
  if (!cursos.data.length) return vacio(tbody, 3, 'Primero crea un curso.');

  const [alumnos, previas] = await Promise.all([
    db.from('profiles').select('id,nombre').eq('rol', 'usuario').order('nombre'),
    db.from('asistencias').select('*').eq('curso_id', form.curso_id.value).eq('fecha', form.fecha.value),
  ]);
  const error = alumnos.error || previas.error;
  if (error) return avisar(traducir(error), true);
  if (turno !== pedido) return;
  tbody.replaceChildren();
  if (!alumnos.data.length) return vacio(tbody, 3, 'No hay estudiantes registrados.');

  for (const al of alumnos.data) {
    const previa = previas.data.find((p) => p.user_id === al.id);
    const tr = document.createElement('tr');
    tr.dataset.id = al.id;
    celda(tr, al.nombre);
    const grupo = document.createElement('div');
    grupo.className = 'estados';
    for (const estado of ['presente', 'tardanza', 'falta', 'justificado']) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = `estado-${al.id}`;
      radio.value = estado;
      radio.checked = estado === (previa?.estado ?? 'presente');
      label.append(radio, estado);
      grupo.append(label);
    }
    celda(tr, grupo);
    const nota = document.createElement('input');
    nota.maxLength = 200;
    nota.value = previa?.observacion ?? '';
    celda(tr, nota);
    tbody.append(tr);
  }
  $('#btn-lista').disabled = false;
}
$('#form-lista').curso_id.onchange = cargarLista;
$('#form-lista').fecha.onchange = cargarLista;

$('#form-lista').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const filas = [...document.querySelectorAll('#lista-estudiantes tr[data-id]')].map((tr) => ({
    user_id: tr.dataset.id,
    curso_id: form.curso_id.value,
    fecha: form.fecha.value,
    estado: tr.querySelector('input[type=radio]:checked').value,
    observacion: tr.querySelector('input:not([type=radio])').value.trim(),
  }));
  // upsert: crea los registros nuevos y actualiza los que ya existían ese día
  await guardar(db.from('asistencias').upsert(filas, { onConflict: 'user_id,curso_id,fecha' }),
    'Lista guardada.');
};

// ---------- Historial: ver, editar y eliminar ----------
async function cargarAsistencias() {
  const form = $('#form-asistencia');
  const [cursos, usuarios, asistencias] = await Promise.all([
    db.from('cursos').select('*').order('nombre'),
    db.from('profiles').select('id,nombre').order('nombre'),
    db.from('asistencias')
      .select('*, profiles(nombre), cursos(nombre)')   // tablas relacionadas
      .order('fecha', { ascending: false })
      .order('hora', { ascending: false }),
  ]);
  const error = cursos.error || usuarios.error || asistencias.error;
  if (error) return avisar(traducir(error), true);

  if (!editandoAsis) {
    opciones(form.curso_id, cursos.data);
    opciones(form.user_id, usuarios.data);
  }
  const tbody = $('#lista-asistencias');
  tbody.replaceChildren();
  mostrarResumen(asistencias.data);
  if (!asistencias.data.length) vacio(tbody, 7, 'Aún no hay asistencias.');
  for (const a of asistencias.data) {
    const tr = document.createElement('tr');
    celda(tr, a.fecha);
    celda(tr, a.hora.slice(0, 5));
    celda(tr, a.profiles.nombre);
    celda(tr, a.cursos.nombre);
    const chip = document.createElement('span');
    chip.className = `chip ${a.estado}`;
    chip.textContent = a.estado;
    celda(tr, chip);
    celda(tr, a.observacion);
    const puede = esAdmin() || a.estado === 'falta' || a.estado === 'tardanza';
    const acciones = celda(tr, puede ? boton(esAdmin() ? 'Editar' : 'Justificar', () => editarAsis(a)) : '');
    if (esAdmin()) acciones.append(boton('Eliminar', () => borrar('asistencias', a.id, cargarAsistencias), 'peligro'));
    tbody.append(tr);
  }
}

// Resumen del estudiante (RLS ya entrega solo sus filas)
function mostrarResumen(filas) {
  const caja = $('#resumen');
  caja.hidden = esAdmin();
  const n = (estado) => filas.filter((f) => f.estado === estado).length;
  const asistidas = n('presente') + n('tardanza');
  const porcentaje = filas.length ? Math.round((asistidas * 100) / filas.length) + '%' : '-';
  caja.textContent = `Presentes: ${n('presente')} · Tardanzas: ${n('tardanza')} · Faltas: ${n('falta')} · Justificadas: ${n('justificado')} · Asistencia: ${porcentaje}`;
}

function editarAsis(a) {
  const form = $('#form-asistencia');
  editandoAsis = a.id;
  for (const campo of ['user_id', 'curso_id', 'fecha', 'estado', 'observacion']) form[campo].value = a[campo];
  form.curso_id.disabled = !esAdmin();
  form.hidden = false;
  form.observacion.focus();
}

function cancelarAsis() {
  const form = $('#form-asistencia');
  editandoAsis = null;
  form.reset();
  form.curso_id.disabled = false;
  form.hidden = true;
}
$('#btn-cancelar-asis').onclick = () => { cancelarAsis(); cargarAsistencias(); };

$('#form-asistencia').onsubmit = async (e) => {
  e.preventDefault();
  if (!editandoAsis) return;
  const form = e.target;
  const fila = { observacion: form.observacion.value.trim() };
  if (esAdmin()) {
    Object.assign(fila, { user_id: form.user_id.value, curso_id: form.curso_id.value,
      estado: form.estado.value, fecha: form.fecha.value });
  }
  const ok = await guardar(db.from('asistencias').update(fila).eq('id', editandoAsis), 'Cambios guardados.');
  if (ok) { cancelarAsis(); cargarAsistencias(); }
};

// ---------- CRUD de cursos ----------
async function cargarCursos() {
  const { data, error } = await db.from('cursos').select('*').order('nombre');
  if (error) return avisar(traducir(error), true);
  const tbody = $('#lista-cursos');
  tbody.replaceChildren();
  if (!data.length) vacio(tbody, 3, 'Aún no hay cursos.');
  for (const c of data) {
    const tr = document.createElement('tr');
    celda(tr, c.nombre);
    celda(tr, c.hora_inicio.slice(0, 5));
    if (esAdmin()) {
      celda(tr, boton('Editar', () => {
        const form = $('#form-curso');
        editandoCurso = c.id;
        form.nombre.value = c.nombre;
        form.hora_inicio.value = c.hora_inicio.slice(0, 5);
        $('#btn-curso').textContent = 'Guardar cambios';
        $('#btn-cancelar-curso').hidden = false;
      })).append(boton('Eliminar', () => borrar('cursos', c.id, cargarCursos), 'peligro'));
    }
    tbody.append(tr);
  }
}

function cancelarCurso() {
  editandoCurso = null;
  $('#form-curso').reset();
  $('#btn-curso').textContent = 'Crear curso';
  $('#btn-cancelar-curso').hidden = true;
}
$('#btn-cancelar-curso').onclick = cancelarCurso;

$('#form-curso').onsubmit = async (e) => {
  e.preventDefault();
  const fila = { nombre: e.target.nombre.value.trim(), hora_inicio: e.target.hora_inicio.value };
  const tabla = db.from('cursos');
  const ok = await guardar(
    editandoCurso ? tabla.update(fila).eq('id', editandoCurso) : tabla.insert(fila),
    'Curso guardado.');
  if (ok) { cancelarCurso(); cargarCursos(); }
};

async function borrar(tabla, id, recargar) {
  if (!confirm('¿Eliminar este registro?')) return;
  if (await guardar(db.from(tabla).delete().eq('id', id), 'Registro eliminado.')) {
    if (tabla === 'cursos') cancelarCurso(); else cancelarAsis();
    recargar();
  }
}

// ---------- Usuarios (solo admin) ----------
async function cargarUsuarios() {
  const { data, error } = await db.from('profiles').select('*').order('nombre');
  if (error) return avisar(traducir(error), true);
  const tbody = $('#lista-usuarios');
  tbody.replaceChildren();
  for (const u of data) {
    const tr = document.createElement('tr');
    celda(tr, u.nombre);
    celda(tr, u.email);
    const select = document.createElement('select');
    select.append(new Option('usuario'), new Option('admin'));
    select.value = u.rol;
    select.disabled = u.id === perfil.id;
    select.onchange = async () => {
      await guardar(db.from('profiles').update({ rol: select.value }).eq('id', u.id), 'Rol actualizado.');
      cargarUsuarios();
    };
    celda(tr, select);
    tbody.append(tr);
  }
}
