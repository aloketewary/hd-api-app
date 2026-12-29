-- Fresh schema, part 4: storage for tenant logos. One public bucket, one folder per tenant id.
-- Depends on 20261227000000_tenants_roles_users.sql.
-- Public, because the login page shows the logo before anyone signs in. Object names are <tenant_id>/<file>,
-- and only people with settings.manage in that tenant can write there. Keep private files (invoices, exports)
-- out of this bucket. The bucket accepts PNG, JPEG and WebP up to 1 MB. SVG is left out because it can carry scripts.

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'No storage schema found, so the tenant-assets bucket was skipped.';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tenant-assets', 'tenant-assets', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists tenant_assets_insert on storage.objects;
  create policy tenant_assets_insert on storage.objects for insert to authenticated
    with check (
      bucket_id = 'tenant-assets'
      and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
      and (select public.has_permission('settings.manage'))
    );

  drop policy if exists tenant_assets_update on storage.objects;
  create policy tenant_assets_update on storage.objects for update to authenticated
    using (
      bucket_id = 'tenant-assets'
      and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
      and (select public.has_permission('settings.manage'))
    )
    with check (
      bucket_id = 'tenant-assets'
      and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
      and (select public.has_permission('settings.manage'))
    );

  drop policy if exists tenant_assets_delete on storage.objects;
  create policy tenant_assets_delete on storage.objects for delete to authenticated
    using (
      bucket_id = 'tenant-assets'
      and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
      and (select public.has_permission('settings.manage'))
    );
end $$;
