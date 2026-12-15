-- Apenas reservas LDAP ainda não vinculadas podem receber o UID autenticado.
CREATE FUNCTION prgd_claim_ldap_reservation(login_email text, directory_uid text)
RETURNS TABLE(id uuid, person_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.identities i
  SET subject = directory_uid
  FROM public.people p, public.access_accounts a
  WHERE i.issuer = 'urn:prgd:ldap'
    AND i.institutional_email = login_email
    AND i.subject = 'predelegacao:' || login_email
    AND directory_uid NOT LIKE 'predelegacao:%'
    AND p.id = i.person_id AND a.person_id = p.id
    AND i.active AND p.active AND a.status = 'active'
  RETURNING i.id, i.person_id
$$;
REVOKE ALL ON FUNCTION prgd_claim_ldap_reservation(text,text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prgd_app') THEN
    GRANT EXECUTE ON FUNCTION prgd_claim_ldap_reservation(text,text) TO prgd_app;
  END IF;
END $$;
