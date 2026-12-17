-- Migração 052: Alinhar perfis de acesso do sistema 100% ao Stitch (sem duplicidade de Usuário Padrão)
-- Deduplica 'usuario-padrao' (051) -> 'padrao' (049) e ajusta nomes, escopos e matriz padrão (DOE desligado para não-admin).

UPDATE access_accounts
SET custom_profile_id = '90000000-0000-4000-8000-000000000006'
WHERE custom_profile_id IN (
  SELECT id FROM access_role_profiles WHERE slug = 'usuario-padrao'
);

DELETE FROM access_role_profiles WHERE slug = 'usuario-padrao';

UPDATE access_role_profiles
SET name = 'Administrador PRGD',
    scope_label = 'Global (Todos os órgãos)',
    description = 'Acesso total a eventos, órgãos, monitoramento DOE, contas e auditoria.',
    permissions = '{"eventos":[true,true,true,true],"checkin":[true,true,true,true],"orgaos":[true,true,true,true],"doe":[true,true,true,true],"acessos":[true,true,true,true]}'::jsonb,
    updated_at = now()
WHERE slug = 'admin';

UPDATE access_role_profiles
SET name = 'Gestor de Eventos',
    scope_label = 'Global (Todos os órgãos)',
    description = 'Criação, publicação e gestão completa de eventos, locais, inscritos e relatórios.',
    permissions = '{"eventos":[true,true,true,true],"checkin":[true,true,false,false],"orgaos":[true,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'gestor';

UPDATE access_role_profiles
SET name = 'Gestor de Órgão (Ponto Focal TIC)',
    scope_label = 'Somente órgão do usuário',
    description = 'Acessa seu órgão, vê setores do órgão, eventos públicos e restritos atribuídos. Sem DOE por padrão.',
    permissions = '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[true,true,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'pontofocal';

UPDATE access_role_profiles
SET name = 'Gestor de Setor',
    scope_label = 'Somente setor do usuário',
    description = 'Acessa apenas o próprio setor e eventos públicos ou atribuídos. Sem DOE por padrão.',
    permissions = '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[true,true,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'gestor-de-setor';

UPDATE access_role_profiles
SET name = 'Operador de Credenciamento',
    scope_label = 'Global (Todos os órgãos)',
    description = 'Acesso exclusivo ao Validador QR Code, check-in e impressão de etiquetas.',
    permissions = '{"eventos":[true,false,false,false],"checkin":[true,true,false,true],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'credenciamento';

UPDATE access_role_profiles
SET name = 'Somente Eventos (Participante)',
    scope_label = 'Público / Autoatendimento',
    description = 'Acesso padrão ao autenticar via LDAP pela 1ª vez: eventos públicos e inscrição.',
    permissions = '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'ldap';

UPDATE access_role_profiles
SET name = 'Usuário Padrão (Sem LDAP)',
    scope_label = 'Público / Autoatendimento',
    description = 'Participante local sem acesso administrativo e sem autenticação LDAP.',
    permissions = '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb,
    updated_at = now()
WHERE slug = 'padrao';
