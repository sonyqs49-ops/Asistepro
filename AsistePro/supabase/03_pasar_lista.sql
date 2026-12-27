-- Solo si ya ejecutaste la versión anterior de 01_esquema.sql
-- Desde ahora solo el admin (docente) puede crear asistencias
drop policy asis_crear on public.asistencias;
create policy asis_crear on public.asistencias for insert to authenticated
  with check (public.es_admin());
