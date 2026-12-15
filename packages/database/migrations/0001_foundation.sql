-- One dedicated database, owned by the migration role.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO bunyan_runtime', current_database());
END $$;

CREATE SCHEMA bunyan;
REVOKE ALL ON SCHEMA bunyan FROM PUBLIC;
GRANT USAGE ON SCHEMA bunyan TO bunyan_runtime;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- No typmod: preserve the supplied precision/scale. Reject non-finite values.
CREATE DOMAIN bunyan.quantity AS NUMERIC
  CHECK (VALUE > '-Infinity'::numeric AND VALUE < 'Infinity'::numeric);
CREATE DOMAIN bunyan.amount AS DECIMAL
  CHECK (VALUE > '-Infinity'::numeric AND VALUE < 'Infinity'::numeric);
CREATE DOMAIN bunyan.currency_code AS text
  CHECK (VALUE COLLATE "C" ~ '^[A-Z]{3}$');
CREATE DOMAIN bunyan.revision AS bigint CHECK (VALUE > 0);

CREATE FUNCTION bunyan.tenant_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$ SELECT nullif(current_setting('bunyan.tenant_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION bunyan.tenant_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bunyan.tenant_id() TO bunyan_runtime;

-- Migration-only helper. Table creation, policies and grants belong in one transaction.
CREATE PROCEDURE bunyan_meta.secure_tenant_table(target_name name)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
BEGIN
  EXECUTE format('ALTER TABLE bunyan.%I ALTER COLUMN tenant_id SET NOT NULL', target_name);
  EXECUTE format('ALTER TABLE bunyan.%I ENABLE ROW LEVEL SECURITY', target_name);
  EXECUTE format('ALTER TABLE bunyan.%I FORCE ROW LEVEL SECURITY', target_name);
  EXECUTE format('CREATE POLICY tenant_scope ON bunyan.%I TO bunyan_runtime
                  USING (tenant_id = bunyan.tenant_id())
                  WITH CHECK (tenant_id = bunyan.tenant_id())', target_name);
END $$;
REVOKE ALL ON PROCEDURE bunyan_meta.secure_tenant_table(name) FROM PUBLIC;
