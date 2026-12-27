-- Ejecutar DESPUÉS de crear las 6 cuentas en Authentication > Users:
-- admin1@, admin2@, usuario1@, usuario2@, usuario3@, usuario4@ (todas @asistencia.com)

update public.profiles set rol = 'admin'
where email in ('admin1@asistencia.com', 'admin2@asistencia.com');

update public.profiles set nombre = initcap(split_part(email, '@', 1))
where email like '%@asistencia.com';

insert into public.cursos (nombre, hora_inicio) values
  ('Base de Datos', '08:00'),
  ('Desarrollo Web', '10:00'),
  ('Redes', '14:00');

insert into public.asistencias (user_id, curso_id, fecha, hora, estado)
select p.id, c.id, (now() at time zone 'America/Lima')::date - 1, c.hora_inicio,
       case when p.email like 'usuario3@%' then 'tardanza' else 'presente' end
from public.profiles p
cross join public.cursos c
where p.email like 'usuario%@asistencia.com' and c.nombre = 'Base de Datos';

-- Comprobación: deben salir 2 admin y 4 usuarios
select rol, count(*) from public.profiles group by rol order by rol;
