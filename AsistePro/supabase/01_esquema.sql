-- Control de asistencia: ejecutar completo en Supabase > SQL Editor (una sola vez)

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  email text not null,
  rol text not null default 'usuario' check (rol in ('admin','usuario'))
);

create table public.cursos (
  id bigint generated always as identity primary key,
  nombre text not null unique check (length(trim(nombre)) > 0),
  hora_inicio time not null default '08:00'
);

create table public.asistencias (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  curso_id bigint not null references public.cursos(id) on delete restrict,
  fecha date not null default ((now() at time zone 'America/Lima')::date),
  hora time not null default ((now() at time zone 'America/Lima')::time(0)),
  estado text not null default 'presente'
    check (estado in ('presente','tardanza','falta','justificado')),
  observacion text not null default '' check (length(observacion) <= 200),
  unique (user_id, curso_id, fecha)
);

-- Devuelve true si quien hace la consulta es admin
create function public.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and rol = 'admin');
$$;

-- Cada registro nuevo crea su perfil SIEMPRE como 'usuario'
create function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nombre, email)
  values (new.id,
          coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'), ''),
                   split_part(new.email, '@', 1)),
          new.email);
  return new;
end $$;

create trigger al_registrarse after insert on auth.users
for each row execute function public.crear_perfil();

-- Un usuario no puede elegir fecha, hora ni estado; luego solo edita la observación
create function public.proteger_asistencia() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ahora timestamp := now() at time zone 'America/Lima';
  inicio time;
begin
  if auth.uid() is null or public.es_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    select hora_inicio into inicio from public.cursos where id = new.curso_id;
    new.fecha := ahora::date;
    new.hora := ahora::time(0);
    new.estado := case when ahora > ahora::date + inicio + interval '15 minutes'
                       then 'tardanza' else 'presente' end;
  else
    new.user_id := old.user_id;
    new.curso_id := old.curso_id;
    new.fecha := old.fecha;
    new.hora := old.hora;
    new.estado := old.estado;
  end if;
  return new;
end $$;

create trigger antes_de_guardar_asistencia
before insert or update on public.asistencias
for each row execute function public.proteger_asistencia();

-- Permisos de la API (RLS decide después qué filas)
revoke all on public.profiles, public.cursos, public.asistencias from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (nombre, rol) on public.profiles to authenticated;
grant select, insert, update, delete on public.cursos, public.asistencias to authenticated;

-- Seguridad por filas (RLS) en TODAS las tablas
alter table public.profiles enable row level security;
alter table public.cursos enable row level security;
alter table public.asistencias enable row level security;

create policy perfiles_ver on public.profiles for select to authenticated
  using (id = auth.uid() or public.es_admin());
-- Un admin no puede cambiar su propio rol (así nunca se queda sin admins)
create policy perfiles_editar on public.profiles for update to authenticated
  using (public.es_admin() and id <> auth.uid())
  with check (public.es_admin() and id <> auth.uid());

create policy cursos_ver on public.cursos for select to authenticated using (true);
create policy cursos_crear on public.cursos for insert to authenticated
  with check (public.es_admin());
create policy cursos_editar on public.cursos for update to authenticated
  using (public.es_admin()) with check (public.es_admin());
create policy cursos_borrar on public.cursos for delete to authenticated
  using (public.es_admin());

create policy asis_ver on public.asistencias for select to authenticated
  using (user_id = auth.uid() or public.es_admin());
create policy asis_crear on public.asistencias for insert to authenticated
  with check (public.es_admin());
create policy asis_editar on public.asistencias for update to authenticated
  using (user_id = auth.uid() or public.es_admin())
  with check (user_id = auth.uid() or public.es_admin());
create policy asis_borrar on public.asistencias for delete to authenticated
  using (public.es_admin());
