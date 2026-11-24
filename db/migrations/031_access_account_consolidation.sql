ALTER TABLE access_accounts ADD COLUMN consolidated_into uuid REFERENCES access_accounts(person_id);
ALTER TABLE access_accounts ADD CONSTRAINT access_accounts_consolidation_check CHECK (
  consolidated_into IS NULL OR (consolidated_into<>person_id AND status='blocked')
);

-- Keep direct reassignment of identities unavailable to the runtime role.
CREATE FUNCTION prgd_move_password_login(source_id uuid, target_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE password_identity uuid;
BEGIN
  SELECT w.identity_id INTO STRICT password_identity
  FROM public.password_accounts w
  JOIN public.access_accounts a ON a.person_id=w.person_id
  JOIN public.identities pi ON pi.id=w.identity_id AND pi.person_id=w.person_id
  WHERE w.person_id=source_id AND a.consolidated_into=target_id AND a.status='blocked'
    AND pi.active AND pi.issuer='urn:prgd:password'
    AND EXISTS (
      SELECT 1 FROM public.identities i
      LEFT JOIN public.google_profiles g ON g.identity_id=i.id
      WHERE i.person_id=target_id AND i.active
        AND (i.institutional_email=w.email
          OR (i.issuer='https://accounts.google.com' AND lower(g.verified_email)=w.email))
    );
  UPDATE public.identities SET person_id=target_id WHERE id=password_identity;
  UPDATE public.password_accounts SET person_id=target_id WHERE person_id=source_id;
END
$$;
REVOKE ALL ON FUNCTION prgd_move_password_login(uuid,uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT EXECUTE ON FUNCTION prgd_move_password_login(uuid,uuid) TO prgd_app;
  END IF;
END $$;
