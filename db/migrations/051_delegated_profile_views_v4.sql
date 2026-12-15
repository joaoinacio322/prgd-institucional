-- Migração 051: Semear perfis adicionais do Stitch (Gestor de Setor e Usuário Padrão)
-- e garantir que nenhum perfil padrão além do Administrador PRGD tenha Monitoramento DOE ativo por padrão.

INSERT INTO access_role_profiles (id, slug, name, scope_label, description, base_role, is_system, permissions)
VALUES
  (
    '51000000-0000-4000-8000-000000000007',
    'gestor-de-setor',
    'Gestor de Setor',
    'Somente setor do usuário',
    'Acessa apenas o próprio setor e eventos públicos ou atribuídos. Sem DOE por padrão.',
    'manager',
    true,
    '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[true,true,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  ),
  (
    '51000000-0000-4000-8000-000000000008',
    'usuario-padrao',
    'Usuário Padrão (Sem LDAP)',
    'Público / Autoatendimento',
    'Participante local sem acesso administrativo e sem autenticação LDAP.',
    'none',
    true,
    '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

-- Nenhum perfil padrão além do Administrador PRGD tem Monitoramento DOE por padrão
UPDATE access_role_profiles
SET permissions = jsonb_set(permissions, '{doe}', '[false,false,false,false]'::jsonb, true),
    updated_at = now()
WHERE is_system = true AND base_role <> 'admin';
