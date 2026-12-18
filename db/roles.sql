-- Executar como proprietário do banco após as migrações.
-- A criação/ativação do login e sua senha pertencem ao procedimento da ATI.
-- Exemplo inicial: CREATE ROLE prgd_app LOGIN; depois definir senha pelo comando \password no psql.
GRANT USAGE ON SCHEMA public TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON organizations,sectors,people,memberships,participants,events,event_organizations,registrations TO prgd_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON event_drafts TO prgd_app;
GRANT SELECT,INSERT,DELETE ON event_organization_quotas TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON event_sector_reservations TO prgd_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON event_organization_releases TO prgd_app;
GRANT SELECT,INSERT ON event_sectors,event_job_titles TO prgd_app;
GRANT DELETE ON event_organizations,event_sectors,event_job_titles TO prgd_app;
GRANT SELECT,INSERT,DELETE ON event_profiles TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON event_attendance_settings,event_attendance_attempts TO prgd_app;
GRANT SELECT,INSERT ON event_attendances TO prgd_app;
GRANT SELECT,INSERT ON catalog_change_requests TO prgd_app;
GRANT UPDATE(status,reviewed_by,review_reason,reviewed_at) ON catalog_change_requests TO prgd_app;
GRANT SELECT,INSERT ON access_change_requests TO prgd_app;
GRANT UPDATE(status,reviewed_by,review_reason,reviewed_at,applied_data) ON access_change_requests TO prgd_app;
GRANT SELECT,INSERT ON identities TO prgd_app;
GRANT UPDATE(institutional_email, ldap_org_code, ldap_job_title) ON identities TO prgd_app;
GRANT EXECUTE ON FUNCTION prgd_move_password_login(uuid,uuid),prgd_move_institutional_login(uuid,uuid) TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON access_accounts TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON google_profiles TO prgd_app;
GRANT SELECT,INSERT,UPDATE ON professional_profiles,registration_requests TO prgd_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON sessions,login_flows TO prgd_app;
GRANT SELECT,INSERT ON audit_events TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON audit_events FROM prgd_app;
-- Não conceder propriedade do esquema, superusuário, BYPASSRLS ou criação de tabelas ao usuário da aplicação.

-- Alertas DOE recebidos são imutáveis pelo papel normal da aplicação.
GRANT SELECT,INSERT ON doe_occurrences TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON doe_occurrences FROM prgd_app;
GRANT SELECT,INSERT,DELETE ON doe_occurrence_reads TO prgd_app;
REVOKE UPDATE,TRUNCATE ON doe_occurrence_reads FROM prgd_app;
GRANT SELECT,INSERT,UPDATE ON doe_occurrence_reviews TO prgd_app;
REVOKE DELETE,TRUNCATE ON doe_occurrence_reviews FROM prgd_app;
GRANT SELECT,INSERT ON doe_occurrence_decisions TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON doe_occurrence_decisions FROM prgd_app;
GRANT SELECT,INSERT ON doe_monitor_events TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON doe_monitor_events FROM prgd_app;
GRANT SELECT,INSERT,UPDATE ON doe_monitor_runs TO prgd_app;
REVOKE DELETE,TRUNCATE ON doe_monitor_runs FROM prgd_app;

-- Locais são inativados, preservando o cadastro e sua auditoria.
GRANT SELECT,INSERT,UPDATE ON event_venues TO prgd_app;
REVOKE DELETE,TRUNCATE ON event_venues FROM prgd_app;

-- Cadastro explícito de stakeholders e lista institucional de monitoramento.
GRANT SELECT,INSERT,DELETE ON stakeholders TO prgd_app;
GRANT UPDATE(doe_monitored, sector_id, role_level, job_title, phone, email) ON stakeholders TO prgd_app;

GRANT SELECT, INSERT ON password_accounts TO prgd_app;
GRANT UPDATE(email,credential_hash,invitation_expires_at,failed_attempts,locked_until,phone,registration_number,affiliation) ON password_accounts TO prgd_app;

GRANT SELECT,INSERT ON doe_monitor_cases,doe_monitor_case_completions TO prgd_app;

GRANT SELECT,INSERT,UPDATE ON event_showcases TO prgd_app;

GRANT SELECT,INSERT,UPDATE ON event_map_cache TO prgd_app;

GRANT SELECT,INSERT,UPDATE ON event_programs,event_receipt_deliveries TO prgd_app;

GRANT SELECT,INSERT,UPDATE,DELETE ON password_reset_tokens TO prgd_app;

GRANT SELECT,INSERT,UPDATE ON event_credentialing_operators TO prgd_app;
REVOKE DELETE,TRUNCATE ON event_credentialing_operators FROM prgd_app;

GRANT SELECT,INSERT ON event_checkin_events TO prgd_app;
REVOKE UPDATE,DELETE,TRUNCATE ON event_checkin_events FROM prgd_app;

GRANT SELECT,INSERT,UPDATE,DELETE ON access_role_profiles TO prgd_app;

GRANT SELECT,INSERT,UPDATE ON sector_catalog_definitions TO prgd_app;
