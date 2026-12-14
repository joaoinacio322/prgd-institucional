CREATE TABLE IF NOT EXISTS access_role_profiles (
  id uuid PRIMARY KEY,
  slug varchar(64) NOT NULL UNIQUE,
  name varchar(120) NOT NULL UNIQUE,
  scope_label varchar(80) NOT NULL,
  description varchar(300) NOT NULL,
  base_role varchar(32) NOT NULL DEFAULT 'none'
    CHECK (base_role IN ('admin','grgd','manager','operator','none')),
  is_system boolean NOT NULL DEFAULT false,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE access_accounts
  ADD COLUMN IF NOT EXISTS custom_profile_id uuid REFERENCES access_role_profiles(id),
  ADD COLUMN IF NOT EXISTS module_overrides jsonb;

INSERT INTO access_role_profiles (id, slug, name, scope_label, description, base_role, is_system, permissions)
VALUES
  (
    '90000000-0000-4000-8000-000000000001',
    'admin',
    'Administrador PRGD',
    'Global (Todos os órgãos)',
    'Governança completa da plataforma, gestão de contas, auditoria e publicações.',
    'admin',
    true,
    '{"eventos":[true,true,true,true],"checkin":[true,true,true,true],"orgaos":[true,true,true,true],"doe":[true,true,true,true],"acessos":[true,true,true,true]}'::jsonb
  ),
  (
    '90000000-0000-4000-8000-000000000002',
    'gestor',
    'Gestor de Eventos',
    'Global (Todos os órgãos)',
    'Criação, publicação e gestão completa de eventos, locais, inscritos e relatórios.',
    'grgd',
    true,
    '{"eventos":[true,true,true,true],"checkin":[true,true,false,true],"orgaos":[true,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  ),
  (
    '90000000-0000-4000-8000-000000000003',
    'pontofocal',
    'Ponto Focal TIC',
    'Somente órgão do usuário',
    'Mantém atualizado o cadastro do órgão, setores, responsáveis e acompanha alertas do DOE.',
    'manager',
    true,
    '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[true,true,false,false],"doe":[true,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  ),
  (
    '90000000-0000-4000-8000-000000000004',
    'credenciamento',
    'Operador de Credenciamento',
    'Global (Todos os órgãos)',
    'Operação do Validador QR Code em desktop ou celular e impressão de etiquetas.',
    'operator',
    true,
    '{"eventos":[true,false,false,false],"checkin":[true,true,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  ),
  (
    '90000000-0000-4000-8000-000000000005',
    'ldap',
    'Acesso Inicial LDAP',
    'Público / Autoatendimento',
    'Acesso inicial após login corporativo para visualizar eventos públicos e confirmar inscrição.',
    'none',
    true,
    '{"eventos":[true,false,false,false],"checkin":[false,false,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  ),
  (
    '90000000-0000-4000-8000-000000000006',
    'padrao',
    'Usuário Padrão',
    'Público / Autoatendimento',
    'Participante comum sem acesso administrativo aos módulos internos.',
    'none',
    true,
    '{"eventos":[false,false,false,false],"checkin":[false,false,false,false],"orgaos":[false,false,false,false],"doe":[false,false,false,false],"acessos":[false,false,false,false]}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON access_role_profiles TO prgd_app;
  END IF;
END $$;
