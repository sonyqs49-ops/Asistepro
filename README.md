# AsistePro: control de asistencia

Aplicación web para registrar y controlar la asistencia por curso.

**Enlace en Netlify:** (pegar aquí)
**Integrantes:** Sonny Quintana Suarez, (integrante 2), (integrante 3)

## Tecnologías
HTML, CSS y JavaScript · Supabase (Auth, PostgreSQL, RLS) · Netlify

## Roles
| Acción | Admin | Usuario |
|---|---|---|
| Ver asistencias | Todas | Solo las suyas |
| Pasar lista (crear) | Sí | No |
| Editar asistencia | Todos los campos | Solo justificar sus faltas o tardanzas |
| Eliminar asistencia | Sí | No |
| Cursos | Crear, ver, editar, eliminar | Solo ver |
| Usuarios | Ver, editar roles | No |

## Base de datos
- `profiles`: id, nombre, email, rol
- `cursos`: id, nombre, hora_inicio
- `asistencias`: id, user_id → profiles, curso_id → cursos, fecha, hora, estado, observacion

RLS está activado en las tres tablas. El código usa solo la clave pública.

## Instalación
1. Crear un proyecto gratuito en [Supabase](https://supabase.com).
2. En **SQL Editor**, ejecutar `supabase/01_esquema.sql`.
3. En **Authentication > Sign In / Providers**, desactivar *Confirm email*.
4. En **Authentication > Users > Add user** (con *Auto Confirm User*), crear `admin1`, `admin2`, `usuario1`, `usuario2`, `usuario3` y `usuario4`, todos `@asistencia.com`, con contraseña.
5. En **SQL Editor**, ejecutar `supabase/02_datos_prueba.sql`. Debe mostrar 2 admin y 4 usuarios.
6. Copiar la URL del proyecto y la clave **publishable/anon** en `config.js`.
7. En [Netlify](https://netlify.com): *Add new project > Import an existing project > GitHub*, elegir este repositorio y publicar (sin comando de build; carpeta `.`).

Las contraseñas de prueba se envían al docente en la entrega y no se guardan en el repositorio.

## Prueba rápida
- Registro, inicio y cierre de sesión.
- Como admin: elegir curso y fecha, pasar lista y guardar.
- Como usuario: ver su resumen y justificar una falta. No ve a los demás.
- Como admin: crear, editar y eliminar cursos y asistencias; cambiar roles.
