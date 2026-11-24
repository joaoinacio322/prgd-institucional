-- Move only the matching institutional identity of an archived duplicate.
CREATE FUNCTION prgd_move_institutional_login(source_id uuid, target_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE institutional_identity uuid;
BEGIN
  SELECT i.id INTO STRICT institutional_identity
  FROM public.identities i
  JOIN public.access_accounts a ON a.person_id=i.person_id
  JOIN public.password_accounts w ON w.person_id=target_id
  LEFT JOIN public.google_profiles g ON g.identity_id=i.id
  WHERE i.person_id=source_id AND a.consolidated_into=target_id AND a.status='blocked'
    AND i.active AND (i.institutional_email=w.email OR
      (i.issuer='https://accounts.google.com' AND lower(g.verified_email)=w.email));
  UPDATE public.identities SET person_id=target_id WHERE id=institutional_identity;
END
$$;
REVOKE ALL ON FUNCTION prgd_move_institutional_login(uuid,uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT EXECUTE ON FUNCTION prgd_move_institutional_login(uuid,uuid) TO prgd_app;
  END IF;
END $$;
