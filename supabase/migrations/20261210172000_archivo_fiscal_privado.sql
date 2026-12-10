-- PT-14.3: copia privada de archivos originales del proveedor; no altera el estado fiscal.
-- Solo el servidor (service_role) sube. No existen permisos de escritura de clientes.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('archivo-fiscal','archivo-fiscal',false,8388608,array['application/octet-stream']);
create policy sefting_archivo_fiscal_lectura on storage.objects for select to authenticated
  using (bucket_id='archivo-fiscal' and (select privado.rol_sistema()) in ('admin','caja'));
