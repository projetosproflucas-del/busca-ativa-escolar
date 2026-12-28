-- ============================================================
-- Busca Ativa Escolar — banco único (Supabase / Postgres)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em Run.
-- Pode rodar de novo sem apagar dados (usa "if not exists" onde dá).
-- ============================================================

create extension if not exists pgcrypto;

-- ============================================================
-- REPARO URGENTE 27/12/2026 — erro 23514 invited_users_role_check
-- Rodar de novo após erro parcial: PRIMEIRO solta qualquer check
-- de papel antigo (adm/coordenacao/professor), normaliza papéis
-- legados e recria a constraint com TODOS os papéis atuais,
-- ANTES de qualquer insert/update de convite/perfil. Sem apagar
-- nenhuma linha. Idempotente.
-- ============================================================
do $$
declare
  c record;
  t text;
begin
  foreach t in array array['profiles','invited_users'] loop
    if to_regclass('public.' || t) is null then
      continue;  -- banco novo: tabela ainda será criada adiante
    end if;
    -- 1) Solta TODAS as constraints de check sobre a coluna role
    --    (nome pode variar: inline, profiles_role_check, etc.)
    for c in
      select conname
        from pg_constraint
       where conrelid = ('public.' || t)::regclass
         and contype = 'c'
         and pg_get_constraintdef(oid) ilike '%role%'
         and (conname ilike '%role%'
              or pg_get_constraintdef(oid) ilike '%professor%'
              or pg_get_constraintdef(oid) ilike '%secretaria%'
              or pg_get_constraintdef(oid) ilike '%protecao%')
    loop
      execute format('alter table public.%I drop constraint %I', t, c.conname);
    end loop;
    -- 2) Normaliza variantes legadas (acentos/caixa/sinônimos).
    --    Desconhecido/vazio vira 'responsavel' (menor privilégio,
    --    sem acesso de equipe; linha preservada p/ conferência).
    execute format($q$
      update public.%I set role = case
        when lower(btrim(coalesce(role,''))) in
             ('adm','admin','administrador','administradora','super_adm','superadm')
          then 'adm'
        when lower(btrim(coalesce(role,''))) in
             ('coordenacao','coordenação','coordenador','coordenadora','coord')
          then 'coordenacao'
        when lower(btrim(coalesce(role,''))) in
             ('professor','professora','professor(a)','docente','teacher')
          then 'professor'
        when lower(btrim(coalesce(role,''))) in
             ('secretaria','secretário','secretario','secretária','secretaria_escolar')
          then 'secretaria'
        when lower(btrim(coalesce(role,''))) in
             ('protecao','proteção','protecao_social','proteção social',
              'rede_protecao','rede proteção','rede de proteção','conselho',
              'conselho_tutelar','conselho tutelar')
          then 'protecao'
        when lower(btrim(coalesce(role,''))) in
             ('responsavel','responsável','pai','mae','mãe','guardian','familia','família')
          then 'responsavel'
        when lower(btrim(coalesce(role,''))) in
             ('adm','coordenacao','professor','secretaria','protecao','responsavel')
          then lower(btrim(role))
        else 'responsavel'
      end
      where role is null
         or lower(btrim(role)) not in
            ('adm','coordenacao','professor','secretaria','protecao','responsavel')
         or role <> lower(btrim(role))
    $q$, t);
    -- 3) Recria com todos os papéis atuais (NOT VALID + VALIDATE:
    --    não trava se algo escapar; validate confirma no fim).
    execute format(
      'alter table public.%I add constraint %I check (role in '
      || '(''adm'',''coordenacao'',''professor'',''secretaria'',''protecao'',''responsavel'')) not valid',
      t, t || '_role_check');
    execute format('alter table public.%I validate constraint %I',
                   t, t || '_role_check');
  end loop;
end $$;


-- ---------- Tabelas ----------
create table if not exists public.profiles (
  id uuid primary key,               -- id do usuário no Supabase Auth
  email text not null default '',
  name text not null default '',
  role text not null default 'professor' check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel')),
  created_at timestamptz not null default now()
);

create table if not exists public.classes (
  id bigint generated always as identity primary key,
  year int not null,
  name text not null,                -- ex.: 9A
  grade text not null default '',    -- ex.: 9º ano
  shift text not null default '',
  kind text not null default 'regular' check (kind in ('regular','especial')),
  teacher_name text not null default '',
  created_at timestamptz not null default now(),
  unique (year, name)
);

create table if not exists public.teacher_classes (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  primary key (profile_id, class_id)
);

create table if not exists public.students (
  id bigint generated always as identity primary key,
  name text not null,
  enrollment text not null unique,   -- matrícula (login do responsável)
  cpf text not null default '',
  birth_date date,
  guardian_name text not null default '',
  guardian_cpf text not null default '',   -- só dígitos ou formatado; comparamos só dígitos
  guardian_phone text not null default '',
  guardian_email text not null default '',
  address text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Turma especial (eletiva / dia especial): alunos de várias salas
-- misturados, sem sair da turma regular (enrollments não muda).
create table if not exists public.special_class_students (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes(id) on delete cascade,
  student_id bigint not null references public.students(id) on delete cascade,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  unique (class_id, student_id)
);
create index if not exists special_class_students_class_idx
  on public.special_class_students (class_id);
create index if not exists special_class_students_student_idx
  on public.special_class_students (student_id);

-- Matrícula do aluno numa turma/ano (permite virar o ano mantendo o aluno)
create table if not exists public.enrollments (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  year int not null,
  call_number int,
  situation text not null default 'cursando',
  unique (student_id, year)
);

create table if not exists public.attendance (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  date date not null,
  status text not null check (status in ('presente','falta')),
  recorded_by text not null default '',
  updated_at timestamptz not null default now(),
  unique (student_id, class_id, date)
);

create table if not exists public.warnings (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  date date not null default current_date,
  occurrence text not null,
  measure text not null default '',
  severity text not null default 'amarela' check (severity in ('amarela','laranja','vermelha')),
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.notices (
  id bigint generated always as identity primary key,
  title text not null,
  body text not null default '',
  scope text not null default 'todos' check (scope in ('todos','turma','aluno')),
  class_id bigint references public.classes(id) on delete cascade,
  student_id bigint references public.students(id) on delete cascade,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

-- Retorno do responsável: visualização, ciente e justificativa
create table if not exists public.guardian_events (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  guardian_cpf text not null default '',  -- só dígitos
  kind text not null check (kind in ('visualizou','ciente','justificativa')),
  ref_type text not null default '',      -- falta | advertencia | informativo
  ref_id bigint,
  ref_date date,
  reason text not null default '',        -- doente, transporte, chuva...
  message text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.calendar_events (
  id bigint generated always as identity primary key,
  date date not null,
  title text not null,
  type text not null default 'evento',
  subject text not null default '',
  class_id bigint references public.classes(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor text not null default '',
  action text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value text not null default ''
);

-- Conta do responsável (senha própria depois do 1º acesso)
create table if not exists public.guardian_accounts (
  guardian_cpf text primary key,          -- só dígitos
  password_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.guardian_sessions (
  token_hash text primary key,
  guardian_cpf text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Convite por e-mail: ADM/coordenação pré-cadastra; ao criar conta/entrar
-- com aquele e-mail, a pessoa vira o papel + turmas do convite (claim_invite).
create table if not exists public.invited_users (
  id bigint generated always as identity primary key,
  email text not null,                       -- sempre em minúsculas
  name text not null default '',
  role text not null default 'professor' check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel')),
  class_ids bigint[] not null default '{}',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists invited_users_email_key
  on public.invited_users (email);  -- e-mail sempre gravado em minúsculas

-- Observação oral do professor (advertência oral / elogio): cada professor
-- vê só as dele; coordenação e ADM veem todas; include_conselho decide se
-- sai no relatório do Conselho Tutelar.
create table if not exists public.observations (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  teacher_id uuid not null,
  teacher_name text not null default '',
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  include_conselho boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists observations_student_idx on public.observations (student_id, date);
create index if not exists observations_teacher_idx on public.observations (teacher_id);

-- ---------- Funções auxiliares ----------
create or replace function public.digits(t text) returns text
language sql immutable as $$ select regexp_replace(coalesce(t,''), '\D', '', 'g') $$;

-- is_adm() = acesso amplo: ADM ou coordenação (alunos/pais, importar,
-- provas, calendário, conselho, convidar professor).
create or replace function public.is_adm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role in ('adm','coordenacao'))
$$;

-- is_super_adm() = só o ADM de verdade (mudar papéis, convidar coordenação/ADM).
create or replace function public.is_super_adm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'adm')
$$;

create or replace function public.can_access_class(cid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_adm() or exists (
    select 1 from public.teacher_classes
    where profile_id = auth.uid() and class_id = cid)
$$;

-- CPF do responsável a partir do token enviado no cabeçalho x-guardian-token
create or replace function public.current_guardian_cpf() returns text
language plpgsql stable security definer set search_path = public as $$
declare
  tok text;
  cpf text;
begin
  begin
    tok := (current_setting('request.headers', true)::json ->> 'x-guardian-token');
  exception when others then
    tok := null;
  end;
  if tok is null or tok = '' then return null; end if;
  select guardian_cpf into cpf from public.guardian_sessions
   where token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex')
     and expires_at > now();
  return cpf;
end $$;

create or replace function public.guardian_owns_student(sid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_guardian_cpf() is not null and exists (
    select 1 from public.students
    where id = sid
      and public.digits(guardian_cpf) = public.current_guardian_cpf()
      and public.digits(guardian_cpf) <> '')
$$;

-- ---------- Login do responsável (RPC) ----------
-- 1º acesso: matrícula + CPF do responsável conferem com o cadastro,
-- aí ele cria a senha própria. Retorna um token de sessão (30 dias).
create or replace function public.guardian_first_access(
  p_enrollment text, p_cpf text, p_new_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.digits(p_cpf);
  v_student record;
  v_token text;
begin
  if length(coalesce(p_new_password,'')) < 6 then
    return json_build_object('ok', false, 'error', 'A senha precisa ter pelo menos 6 caracteres.');
  end if;
  select * into v_student from public.students
   where enrollment = trim(p_enrollment)
     and public.digits(guardian_cpf) = v_cpf and v_cpf <> '';
  if not found then
    return json_build_object('ok', false, 'error', 'Matrícula ou CPF do responsável não conferem com o cadastro da escola.');
  end if;
  if exists (select 1 from public.guardian_accounts where guardian_cpf = v_cpf) then
    return json_build_object('ok', false, 'error', 'Este responsável já criou senha. Use a matrícula e a senha própria para entrar.');
  end if;
  insert into public.guardian_accounts (guardian_cpf, password_hash)
  values (v_cpf, extensions.crypt(p_new_password, extensions.gen_salt('bf')));
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
  values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '30 days');
  return json_build_object('ok', true, 'token', v_token);
end $$;

create or replace function public.guardian_login(p_enrollment text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text;
  v_acc record;
  v_token text;
begin
  select public.digits(guardian_cpf) into v_cpf from public.students
   where enrollment = trim(p_enrollment);
  if v_cpf is null or v_cpf = '' then
    return json_build_object('ok', false, 'error', 'Matrícula não encontrada. Confira com a escola.');
  end if;
  select * into v_acc from public.guardian_accounts where guardian_cpf = v_cpf;
  if not found then
    return json_build_object('ok', false, 'error', 'Primeiro acesso: use a opção "Primeiro acesso" com matrícula + CPF do responsável para criar sua senha.');
  end if;
  if v_acc.locked_until is not null and v_acc.locked_until > now() then
    return json_build_object('ok', false, 'error', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
  end if;
  if v_acc.password_hash <> extensions.crypt(p_password, v_acc.password_hash) then
    update public.guardian_accounts
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5
                               then now() + interval '15 minutes' else locked_until end
     where guardian_cpf = v_cpf;
    return json_build_object('ok', false, 'error', 'Senha incorreta.');
  end if;
  update public.guardian_accounts set failed_attempts = 0, locked_until = null
   where guardian_cpf = v_cpf;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
  values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '30 days');
  return json_build_object('ok', true, 'token', v_token);
end $$;

-- ADM redefine a senha de um responsável (apaga conta e sessões dele)
create or replace function public.guardian_reset(p_guardian_cpf text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.is_adm() then
    return json_build_object('ok', false, 'error', 'Só o ADM pode redefinir.');
  end if;
  delete from public.guardian_sessions where guardian_cpf = public.digits(p_guardian_cpf);
  delete from public.guardian_accounts where guardian_cpf = public.digits(p_guardian_cpf);
  return json_build_object('ok', true);
end $$;

-- Primeiro ADM: o primeiro usuário da escola que chamar vira ADM.
create or replace function public.claim_first_admin(p_name text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  if exists (select 1 from public.profiles where role = 'adm') then
    return json_build_object('ok', false, 'error', 'Já existe um ADM. Peça para ele liberar seu acesso.');
  end if;
  insert into public.profiles (id, email, name, role)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email',''), coalesce(p_name,''), 'adm')
  on conflict (id) do update set role = 'adm', name = excluded.name;
  return json_build_object('ok', true);
end $$;

-- ---------- Visão segura de alunos (sem CPF/endereço/nascimento/email) ----------
-- Professor e responsável leem daqui; a tabela students é só do ADM.
drop view if exists public.students_safe cascade;
create or replace view public.students_safe as
select s.id, s.name, s.enrollment, s.guardian_name, s.guardian_phone
from public.students s
where public.is_adm()
   or public.guardian_owns_student(s.id)
   or exists (select 1 from public.enrollments e
              where e.student_id = s.id and public.can_access_class(e.class_id))
   or exists (select 1 from public.special_class_students sc
              where sc.student_id = s.id and public.can_access_class(sc.class_id));

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.teacher_classes enable row level security;
alter table public.students enable row level security;
alter table public.enrollments enable row level security;
alter table public.attendance enable row level security;
alter table public.warnings enable row level security;
alter table public.notices enable row level security;
alter table public.guardian_events enable row level security;
alter table public.calendar_events enable row level security;
alter table public.audit_log enable row level security;
alter table public.settings enable row level security;
alter table public.guardian_accounts enable row level security;
alter table public.guardian_sessions enable row level security;
alter table public.invited_users enable row level security;
alter table public.observations enable row level security;
alter table public.special_class_students enable row level security;
-- guardian_accounts/sessions: nenhuma política = ninguém acessa direto,
-- só pelas funções RPC acima (security definer).

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_adm());
-- Mudar papel de alguém: só o ADM. Coordenação lê, mas não altera papéis.
drop policy if exists profiles_adm on public.profiles;
create policy profiles_adm on public.profiles for all to authenticated
  using (public.is_super_adm()) with check (public.is_super_adm());

drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select to anon, authenticated
  using (public.can_access_class(id)
         or exists (select 1 from public.enrollments e
                    where e.class_id = classes.id
                      and public.guardian_owns_student(e.student_id))
         or exists (select 1 from public.special_class_students sc
                    where sc.class_id = classes.id
                      and public.guardian_owns_student(sc.student_id)));
drop policy if exists classes_adm on public.classes;
create policy classes_adm on public.classes for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists tc_read on public.teacher_classes;
create policy tc_read on public.teacher_classes for select to authenticated
  using (profile_id = auth.uid() or public.is_adm());
drop policy if exists tc_adm on public.teacher_classes;
create policy tc_adm on public.teacher_classes for all to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and exists (select 1 from public.profiles p
                                         where p.id = teacher_classes.profile_id
                                           and p.role = 'professor')))
  with check (public.is_super_adm()
         or (public.is_adm() and exists (select 1 from public.profiles p
                                         where p.id = teacher_classes.profile_id
                                           and p.role = 'professor')));

-- Convites: ADM qualquer papel; coordenação só convites de professor.
drop policy if exists invited_read on public.invited_users;
create policy invited_read on public.invited_users for select to authenticated
  using (public.is_super_adm() or (public.is_adm() and role = 'professor'));
drop policy if exists invited_write on public.invited_users;
create policy invited_write on public.invited_users for all to authenticated
  using (public.is_super_adm() or (public.is_adm() and role = 'professor'))
  with check (public.is_super_adm() or (public.is_adm() and role = 'professor'));

-- Observações orais: professor só as dele; coordenação/ADM todas.
drop policy if exists obs_read on public.observations;
create policy obs_read on public.observations for select to authenticated
  using (teacher_id = auth.uid() or public.is_adm());
drop policy if exists obs_insert on public.observations;
create policy obs_insert on public.observations for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists obs_update on public.observations;
create policy obs_update on public.observations for update to authenticated
  using (teacher_id = auth.uid() or public.is_adm())
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists obs_delete on public.observations;
create policy obs_delete on public.observations for delete to authenticated
  using (teacher_id = auth.uid() or public.is_adm());

-- Turma especial: lê quem acessa a turma ou o responsável do aluno;
-- escreve ADM/coordenação ou professor liberado na especial.
drop policy if exists scs_read on public.special_class_students;
create policy scs_read on public.special_class_students
  for select to anon, authenticated
  using (public.can_access_class(class_id)
         or public.guardian_owns_student(student_id));
drop policy if exists scs_write on public.special_class_students;
create policy scs_write on public.special_class_students
  for all to authenticated
  using (public.is_adm() or public.can_access_class(class_id))
  with check (public.is_adm() or public.can_access_class(class_id));

-- students: só ADM (CPF, endereço, nascimento, email do responsável)
drop policy if exists students_adm on public.students;
create policy students_adm on public.students for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists enroll_read on public.enrollments;
create policy enroll_read on public.enrollments for select to anon, authenticated
  using (public.can_access_class(class_id)
         or public.guardian_owns_student(student_id)
         or exists (select 1 from public.special_class_students sc
                    where sc.student_id = enrollments.student_id
                      and public.can_access_class(sc.class_id)));
drop policy if exists enroll_write on public.enrollments;
create policy enroll_write on public.enrollments for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists att_read on public.attendance;
create policy att_read on public.attendance for select to anon, authenticated
  using (public.can_access_class(class_id) or public.guardian_owns_student(student_id));
drop policy if exists att_write on public.attendance;
create policy att_write on public.attendance for all to authenticated
  using (public.can_access_class(class_id)) with check (public.can_access_class(class_id));

drop policy if exists warn_read on public.warnings;
create policy warn_read on public.warnings for select to anon, authenticated
  using (public.can_access_class(class_id) or public.guardian_owns_student(student_id));
drop policy if exists warn_write on public.warnings;
create policy warn_write on public.warnings for all to authenticated
  using (public.can_access_class(class_id)) with check (public.can_access_class(class_id));

drop policy if exists notice_read on public.notices;
create policy notice_read on public.notices for select to anon, authenticated
  using (public.is_adm()
         or (scope = 'turma' and public.can_access_class(class_id))
         or (scope = 'aluno' and (public.guardian_owns_student(student_id)
             or exists (select 1 from public.enrollments e
                        where e.student_id = notices.student_id
                          and public.can_access_class(e.class_id))))
         or (scope = 'todos' and (auth.uid() is not null
             or public.current_guardian_cpf() is not null))
         or (scope = 'turma' and exists (select 1 from public.enrollments e
                        where e.class_id = notices.class_id
                          and public.guardian_owns_student(e.student_id)))
         or (scope = 'turma' and exists (select 1 from public.special_class_students sc
                        where sc.class_id = notices.class_id
                          and public.guardian_owns_student(sc.student_id))));
drop policy if exists notice_write on public.notices;
create policy notice_write on public.notices for all to authenticated
  using (public.is_adm() or (scope = 'turma' and public.can_access_class(class_id)))
  with check (public.is_adm() or (scope = 'turma' and public.can_access_class(class_id)));

drop policy if exists gevent_read on public.guardian_events;
create policy gevent_read on public.guardian_events for select to anon, authenticated
  using (public.is_adm()
         or public.guardian_owns_student(student_id)
         or exists (select 1 from public.enrollments e
                    where e.student_id = guardian_events.student_id
                      and public.can_access_class(e.class_id)));
drop policy if exists gevent_insert_guardian on public.guardian_events;
create policy gevent_insert_guardian on public.guardian_events for insert to anon, authenticated
  with check (public.guardian_owns_student(student_id)
              and public.digits(guardian_cpf) = public.current_guardian_cpf());

drop policy if exists cal_read on public.calendar_events;
create policy cal_read on public.calendar_events for select to anon, authenticated
  using (auth.uid() is not null or public.current_guardian_cpf() is not null);
drop policy if exists cal_write on public.calendar_events;
create policy cal_write on public.calendar_events for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using (public.is_adm());
drop policy if exists audit_insert on public.audit_log;
create policy audit_insert on public.audit_log for insert to authenticated
  with check (true);

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to anon, authenticated
  using (true);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

-- ---------- Permissões ----------
grant usage on schema public to anon, authenticated;
grant select on public.students_safe to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.classes, public.teacher_classes, public.students,
  public.enrollments, public.attendance, public.warnings, public.notices,
  public.guardian_events, public.calendar_events, public.audit_log, public.settings,
  public.invited_users, public.observations, public.special_class_students
  to authenticated;
grant select on public.classes, public.enrollments, public.attendance,
  public.warnings, public.notices, public.guardian_events,
  public.calendar_events, public.settings, public.special_class_students to anon;
grant insert on public.guardian_events to anon;
grant execute on function public.guardian_first_access(text,text,text) to anon, authenticated;
grant execute on function public.guardian_login(text,text) to anon, authenticated;
grant execute on function public.guardian_reset(text) to authenticated;
grant execute on function public.claim_first_admin(text) to authenticated;

insert into public.settings (key, value) values
  ('school_name',''), ('school_phone','')
on conflict (key) do nothing;

-- O CPF do responsável nos eventos é preenchido pelo servidor a partir do token,
-- nunca pelo navegador.
create or replace function public.fill_guardian_cpf() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.guardian_cpf := coalesce(public.current_guardian_cpf(), '');
  return new;
end $$;
drop trigger if exists trg_fill_guardian_cpf on public.guardian_events;
create trigger trg_fill_guardian_cpf before insert on public.guardian_events
  for each row execute function public.fill_guardian_cpf();
drop policy if exists gevent_insert_guardian on public.guardian_events;
create policy gevent_insert_guardian on public.guardian_events for insert to anon, authenticated
  with check (public.guardian_owns_student(student_id));

-- Professor novo se registra como "professor" (sem turmas até o ADM liberar).
create or replace function public.register_profile(p_name text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  insert into public.profiles (id, email, name, role)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email',''), coalesce(p_name,''), 'professor')
  on conflict (id) do update set name = case when excluded.name <> '' then excluded.name else public.profiles.name end;
  return json_build_object('ok', true);
end $$;
grant execute on function public.register_profile(text) to authenticated;
-- Login do responsável: CPF (login) + CPF (senha inicial).
-- Ao entrar a primeira vez, o app pede uma nova senha; depois entra com CPF + senha própria.
-- Cole no SQL Editor do Supabase e clique Correr.
create or replace function public.guardian_login_cpf(p_cpf text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.digits(p_cpf);
  v_acc record;
  v_token text;
begin
  if v_cpf = '' then
    return json_build_object('ok', false, 'error', 'Digite o CPF do responsável.');
  end if;
  if not exists (select 1 from public.students where public.digits(guardian_cpf) = v_cpf) then
    return json_build_object('ok', false, 'error', 'CPF não encontrado no cadastro da escola. Confira o número ou fale com a secretaria.');
  end if;
  select * into v_acc from public.guardian_accounts where guardian_cpf = v_cpf;
  if found then
    if v_acc.locked_until is not null and v_acc.locked_until > now() then
      return json_build_object('ok', false, 'error', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    end if;
    if v_acc.password_hash <> extensions.crypt(p_password, v_acc.password_hash) then
      update public.guardian_accounts
         set failed_attempts = failed_attempts + 1,
             locked_until = case when failed_attempts + 1 >= 5
                                 then now() + interval '15 minutes' else locked_until end
       where guardian_cpf = v_cpf;
      return json_build_object('ok', false, 'error', 'Senha incorreta. Use a senha que você criou.');
    end if;
    update public.guardian_accounts set failed_attempts = 0, locked_until = null
     where guardian_cpf = v_cpf;
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
    values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '365 days');
    return json_build_object('ok', true, 'token', v_token, 'needs_new_password', false);
  end if;
  -- Primeira vez: senha inicial 123456 para todos os pais
  -- (o CPF como senha também é aceito, por compatibilidade).
  if p_password <> '123456' and public.digits(p_password) <> v_cpf then
    return json_build_object('ok', false, 'error', 'Primeiro acesso: login é o seu CPF e a senha inicial é 123456.');
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
  values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '365 days');
  return json_build_object('ok', true, 'token', v_token, 'needs_new_password', true);
end $$;
grant execute on function public.guardian_login_cpf(text,text) to anon, authenticated;

create or replace function public.guardian_set_password(p_new_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.current_guardian_cpf();
begin
  if v_cpf is null then
    return json_build_object('ok', false, 'error', 'Sessão expirada. Entre de novo com CPF + senha inicial 123456.');
  end if;
  if length(coalesce(p_new_password,'')) < 6 then
    return json_build_object('ok', false, 'error', 'A nova senha precisa ter pelo menos 6 caracteres.');
  end if;
  insert into public.guardian_accounts (guardian_cpf, password_hash)
  values (v_cpf, extensions.crypt(p_new_password, extensions.gen_salt('bf')))
  on conflict (guardian_cpf) do update set password_hash = excluded.password_hash,
    failed_attempts = 0, locked_until = null;
  return json_build_object('ok', true);
end $$;
grant execute on function public.guardian_set_password(text) to anon, authenticated;

-- ============================================================
-- Busca Ativa Escolar — Portal dos pais (ADM/coordenação),
-- acessos do responsável (quem entra / quem sai) e anexo de
-- atestado na justificativa.
-- Cole no SQL Editor do Supabase e clique em Correr.
-- Idempotente: pode rodar de novo sem apagar dados.
-- ============================================================

-- ---------- Anexo na justificativa ----------
alter table public.guardian_events
  add column if not exists attachment_path text not null default '';
alter table public.guardian_events
  add column if not exists attachment_name text not null default '';

-- ---------- Registro de acessos do responsável ----------
create table if not exists public.guardian_access_log (
  id bigint generated always as identity primary key,
  guardian_cpf text not null,               -- só dígitos
  event text not null check (event in ('entrou','saiu')),
  created_at timestamptz not null default now()
);
create index if not exists guardian_access_log_cpf_idx
  on public.guardian_access_log (guardian_cpf, created_at desc);
create index if not exists guardian_access_log_created_idx
  on public.guardian_access_log (created_at desc);

alter table public.guardian_access_log enable row level security;
-- Só ADM/coordenação lê. Ninguém insere direto: só pelas RPCs
-- security definer abaixo (login/logout).
drop policy if exists gaccess_read on public.guardian_access_log;
create policy gaccess_read on public.guardian_access_log
  for select to authenticated
  using (public.is_adm());
grant select on public.guardian_access_log to authenticated;

-- CPF do responsável da sessão atual (para montar o caminho do anexo)
create or replace function public.guardian_my_cpf()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  return json_build_object('ok', public.current_guardian_cpf() is not null,
                           'cpf', coalesce(public.current_guardian_cpf(), ''));
end $$;
grant execute on function public.guardian_my_cpf() to anon, authenticated;

-- Sair: registra 'saiu' e apaga a sessão do token atual.
-- (Fechar a aba/app sem clicar em Sair NÃO registra saída.)
create or replace function public.guardian_logout()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.current_guardian_cpf();
  tok text;
begin
  if v_cpf is null then
    return json_build_object('ok', false, 'error', 'Sessão não encontrada.');
  end if;
  insert into public.guardian_access_log (guardian_cpf, event) values (v_cpf, 'saiu');
  begin
    tok := (current_setting('request.headers', true)::json ->> 'x-guardian-token');
  exception when others then
    tok := null;
  end;
  if tok is not null and tok <> '' then
    delete from public.guardian_sessions
     where token_hash = encode(sha256(convert_to(tok,'UTF8')),'hex');
  end if;
  return json_build_object('ok', true);
end $$;
grant execute on function public.guardian_logout() to anon, authenticated;

-- Login CPF + senha inicial 123456 / senha própria, agora registrando 'entrou'.
create or replace function public.guardian_login_cpf(p_cpf text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.digits(p_cpf);
  v_acc record;
  v_token text;
begin
  if v_cpf = '' then
    return json_build_object('ok', false, 'error', 'Digite o CPF do responsável.');
  end if;
  if not exists (select 1 from public.students where public.digits(guardian_cpf) = v_cpf) then
    return json_build_object('ok', false, 'error', 'CPF não encontrado no cadastro da escola. Confira o número ou fale com a secretaria.');
  end if;
  select * into v_acc from public.guardian_accounts where guardian_cpf = v_cpf;
  if found then
    if v_acc.locked_until is not null and v_acc.locked_until > now() then
      return json_build_object('ok', false, 'error', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    end if;
    if v_acc.password_hash <> extensions.crypt(p_password, v_acc.password_hash) then
      update public.guardian_accounts
         set failed_attempts = failed_attempts + 1,
             locked_until = case when failed_attempts + 1 >= 5
                                 then now() + interval '15 minutes' else locked_until end
       where guardian_cpf = v_cpf;
      return json_build_object('ok', false, 'error', 'Senha incorreta. Use a senha que você criou.');
    end if;
    update public.guardian_accounts set failed_attempts = 0, locked_until = null
     where guardian_cpf = v_cpf;
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
    values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '365 days');
    insert into public.guardian_access_log (guardian_cpf, event) values (v_cpf, 'entrou');
    return json_build_object('ok', true, 'token', v_token, 'needs_new_password', false);
  end if;
  -- Primeira vez: senha inicial 123456 para todos os pais
  -- (o CPF como senha também é aceito, por compatibilidade).
  if p_password <> '123456' and public.digits(p_password) <> v_cpf then
    return json_build_object('ok', false, 'error', 'Primeiro acesso: login é o seu CPF e a senha inicial é 123456.');
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guardian_sessions (token_hash, guardian_cpf, expires_at)
  values (encode(sha256(convert_to(v_token,'UTF8')),'hex'), v_cpf, now() + interval '365 days');
  insert into public.guardian_access_log (guardian_cpf, event) values (v_cpf, 'entrou');
  return json_build_object('ok', true, 'token', v_token, 'needs_new_password', true);
end $$;
grant execute on function public.guardian_login_cpf(text,text) to anon, authenticated;

-- ---------- Storage: bucket privado de atestados ----------
-- Caminho do arquivo: <cpf-do-responsável-só-dígitos>/<arquivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('atestados', 'atestados', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'];

-- Responsável (token no cabeçalho x-guardian-token) só envia/lê na pasta
-- do próprio CPF; ADM/coordenação autenticados leem tudo.
drop policy if exists atestados_insert_guardian on storage.objects;
create policy atestados_insert_guardian on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'atestados'
              and (storage.foldername(name))[1] = public.current_guardian_cpf());

drop policy if exists atestados_read on storage.objects;
create policy atestados_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'atestados'
         and (public.is_adm()
              or (storage.foldername(name))[1] = public.current_guardian_cpf()));

drop policy if exists atestados_delete_adm on storage.objects;
create policy atestados_delete_adm on storage.objects
  for delete to authenticated
  using (bucket_id = 'atestados' and public.is_adm());
-- Calendário: quantidade de aulas no dia.
-- Cole no SQL Editor do Supabase e clique Correr.
alter table public.calendar_events add column if not exists lessons integer;

-- ============================================================
-- Busca Ativa Escolar — Turma especial (eletivas / dias especiais)
-- Alunos de várias salas misturados, sem sair da turma regular.
-- Cole no SQL Editor do Supabase e clique em Correr.
-- Idempotente: pode rodar de novo sem apagar dados.
-- ============================================================

-- ---------- Tipo da turma: regular ou especial ----------
alter table public.classes
  add column if not exists kind text not null default 'regular';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'classes_kind_check'
       and conrelid = 'public.classes'::regclass
  ) then
    alter table public.classes
      add constraint classes_kind_check check (kind in ('regular', 'especial'));
  end if;
end $$;

-- ---------- Alunos da turma especial ----------
-- O aluno continua matriculado na turma regular (enrollments não muda);
-- aqui só entra quem participa da eletiva / dia especial.
create table if not exists public.special_class_students (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes(id) on delete cascade,
  student_id bigint not null references public.students(id) on delete cascade,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  unique (class_id, student_id)
);
create index if not exists special_class_students_class_idx
  on public.special_class_students (class_id);
create index if not exists special_class_students_student_idx
  on public.special_class_students (student_id);

-- ---------- Chamada: falta é por aluno + turma + dia ----------
-- Antes era unique (student_id, date): a falta na eletiva apagava a da
-- turma regular no mesmo dia. Agora cada turma tem sua chamada.
do $$
declare
  c record;
begin
  -- Derruba a constraint unique antiga (student_id, date), qualquer que
  -- seja o nome dela.
  for c in
    select conname from pg_constraint
     where conrelid = 'public.attendance'::regclass
       and contype = 'u'
       and pg_get_constraintdef(oid) like '%UNIQUE (student_id, date)%'
  loop
    execute format('alter table public.attendance drop constraint %I', c.conname);
  end loop;

  -- Se a unique antiga tiver sido criada como índice solto, derruba também.
  for c in
    select indexname from pg_indexes
     where schemaname = 'public'
       and tablename = 'attendance'
       and indexdef like 'CREATE UNIQUE INDEX%'
       and indexdef like '%(student_id, date)%'
  loop
    execute format('drop index if exists public.%I', c.indexname);
  end loop;

  -- Cria a nova unique (student_id, class_id, date) se ainda não existir
  -- nem como constraint nem como índice único.
  if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.attendance'::regclass
           and contype = 'u'
           and pg_get_constraintdef(oid) like '%UNIQUE (student_id, class_id, date)%')
     and not exists (
        select 1 from pg_indexes
         where schemaname = 'public'
           and tablename = 'attendance'
           and indexdef like 'CREATE UNIQUE INDEX%'
           and indexdef like '%(student_id, class_id, date)%')
  then
    alter table public.attendance
      add constraint attendance_student_class_date_key
      unique (student_id, class_id, date);
  end if;
end $$;

-- ---------- RLS da turma especial ----------
alter table public.special_class_students enable row level security;

-- Lê: quem acessa a turma especial (ADM/coordenação/professor liberado)
-- ou o responsável do próprio aluno.
drop policy if exists scs_read on public.special_class_students;
create policy scs_read on public.special_class_students
  for select to anon, authenticated
  using (public.can_access_class(class_id)
         or public.guardian_owns_student(student_id));

-- Escreve: ADM/coordenação ou professor liberado naquela turma especial.
drop policy if exists scs_write on public.special_class_students;
create policy scs_write on public.special_class_students
  for all to authenticated
  using (public.is_adm() or public.can_access_class(class_id))
  with check (public.is_adm() or public.can_access_class(class_id));

grant select, insert, update, delete on public.special_class_students to authenticated;
grant select on public.special_class_students to anon;

-- ---------- Ajustes de leitura para a turma especial ----------
-- Professor liberado só na especial precisa enxergar os alunos dela
-- (que são de outras salas) na visão segura, sem CPF/endereço.
drop view if exists public.students_safe cascade;
create or replace view public.students_safe as
select s.id, s.name, s.enrollment, s.guardian_name, s.guardian_phone
from public.students s
where public.is_adm()
   or public.guardian_owns_student(s.id)
   or exists (select 1 from public.enrollments e
              where e.student_id = s.id and public.can_access_class(e.class_id))
   or exists (select 1 from public.special_class_students sc
              where sc.student_id = s.id and public.can_access_class(sc.class_id));

-- Responsável enxerga o nome da turma especial do filho (falta/advertência).
drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select to anon, authenticated
  using (public.can_access_class(id)
         or exists (select 1 from public.enrollments e
                    where e.class_id = classes.id
                      and public.guardian_owns_student(e.student_id))
         or exists (select 1 from public.special_class_students sc
                    where sc.class_id = classes.id
                      and public.guardian_owns_student(sc.student_id)));

-- Professor da especial lê a matrícula de origem dos alunos dela
-- (para mostrar turma de origem e nº de chamada de origem).
drop policy if exists enroll_read on public.enrollments;
create policy enroll_read on public.enrollments for select to anon, authenticated
  using (public.can_access_class(class_id)
         or public.guardian_owns_student(student_id)
         or exists (select 1 from public.special_class_students sc
                    where sc.student_id = enrollments.student_id
                      and public.can_access_class(sc.class_id)));

-- Informativo para a turma especial chega ao responsável do aluno dela.
drop policy if exists notice_read on public.notices;
create policy notice_read on public.notices for select to anon, authenticated
  using (public.is_adm()
         or (scope = 'turma' and public.can_access_class(class_id))
         or (scope = 'aluno' and (public.guardian_owns_student(student_id)
             or exists (select 1 from public.enrollments e
                        where e.student_id = notices.student_id
                          and public.can_access_class(e.class_id))))
         or (scope = 'todos' and (auth.uid() is not null
             or public.current_guardian_cpf() is not null))
         or (scope = 'turma' and exists (select 1 from public.enrollments e
                        where e.class_id = notices.class_id
                          and public.guardian_owns_student(e.student_id)))
         or (scope = 'turma' and exists (select 1 from public.special_class_students sc
                        where sc.class_id = notices.class_id
                          and public.guardian_owns_student(sc.student_id))));
-- Editar/excluir advertência: só ADM/coordenação.
-- Cole no SQL Editor do Supabase e clique Correr.
drop policy if exists warn_write on public.warnings;
drop policy if exists warn_insert on public.warnings;
create policy warn_insert on public.warnings for insert to authenticated
  with check (public.can_access_class(class_id));
drop policy if exists warn_insert on public.warnings;
create policy warn_insert on public.warnings for insert to authenticated
  with check (public.can_access_class(class_id));
drop policy if exists warn_update on public.warnings;
create policy warn_update on public.warnings for update to authenticated
  using (public.is_adm()) with check (public.is_adm());
drop policy if exists warn_delete on public.warnings;
create policy warn_delete on public.warnings for delete to authenticated
  using (public.is_adm());


-- ===== Acompanhamento + alerta pedagógico + eletiva do professor (26/12/2026) =====
-- ============================================================
-- Acompanhamento do aluno + alerta pedagógico + eletiva do professor
-- (26/12/2026) — idempotente: pode rodar de novo sem apagar dados.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- ============================================================

-- Quem criou a turma (professor criando chamada especial/eletiva).
alter table public.classes add column if not exists created_by uuid;

-- ---------- Acompanhamento do aluno (NUNCA vai ao Conselho Tutelar) ----------
create table if not exists public.student_followups (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  teacher_id uuid,
  teacher_name text not null default '',
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  sent_to_coordination boolean not null default false,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists followups_student_idx on public.student_followups (student_id);
create index if not exists followups_teacher_idx on public.student_followups (teacher_id);
alter table public.student_followups enable row level security;

-- Professor vê só os acompanhamentos dele; ADM/coordenação veem todos.
-- Responsável NÃO tem acesso (nenhuma política para anon).
drop policy if exists follow_read on public.student_followups;
create policy follow_read on public.student_followups for select to authenticated
  using (teacher_id = auth.uid() or public.is_adm());
drop policy if exists follow_insert on public.student_followups;
create policy follow_insert on public.student_followups for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists follow_update on public.student_followups;
create policy follow_update on public.student_followups for update to authenticated
  using (teacher_id = auth.uid() or public.is_adm())
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists follow_delete on public.student_followups;
create policy follow_delete on public.student_followups for delete to authenticated
  using (teacher_id = auth.uid() or public.is_adm());

-- ---------- Alerta pedagógico (bilhete da coordenação) ----------
create table if not exists public.pedagogical_alerts (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  teacher_id uuid,
  teacher_name text not null default '',
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  status text not null default 'aberta' check (status in ('aberta','resolvida')),
  resolved_by text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists palerts_student_idx on public.pedagogical_alerts (student_id);
create index if not exists palerts_teacher_idx on public.pedagogical_alerts (teacher_id);
alter table public.pedagogical_alerts enable row level security;

drop policy if exists palert_read on public.pedagogical_alerts;
create policy palert_read on public.pedagogical_alerts for select to authenticated
  using (teacher_id = auth.uid() or public.is_adm());
drop policy if exists palert_insert on public.pedagogical_alerts;
create policy palert_insert on public.pedagogical_alerts for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
-- Resolver: o professor que criou ou a coordenação/ADM.
drop policy if exists palert_update on public.pedagogical_alerts;
create policy palert_update on public.pedagogical_alerts for update to authenticated
  using (teacher_id = auth.uid() or public.is_adm())
  with check ((teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists palert_delete on public.pedagogical_alerts;
create policy palert_delete on public.pedagogical_alerts for delete to authenticated
  using (teacher_id = auth.uid() or public.is_adm());

-- ---------- Professor cria chamada especial / turma de eletiva ----------
-- Só turma especial, e ele fica como criador/responsável dela.
drop policy if exists classes_teacher_special_insert on public.classes;
create policy classes_teacher_special_insert on public.classes
  for insert to authenticated
  with check (kind = 'especial' and created_by = auth.uid()
              and exists (select 1 from public.profiles p where p.id = auth.uid()));
-- O criador enxerga a própria especial mesmo antes de ser liberado nela.
drop policy if exists classes_creator_read on public.classes;
create policy classes_creator_read on public.classes
  for select to authenticated
  using (created_by = auth.uid());
-- Professor se libera na especial que ele mesmo criou.
drop policy if exists tc_self_special on public.teacher_classes;
create policy tc_self_special on public.teacher_classes
  for insert to authenticated
  with check (profile_id = auth.uid()
              and exists (select 1 from public.classes c
                          where c.id = teacher_classes.class_id
                            and c.kind = 'especial'
                            and c.created_by = auth.uid()));
-- (special_class_students já permite escrita de quem acessa a turma:
--  depois de liberado na especial, o professor monta a lista entre os
--  alunos que ele enxerga; ADM/coordenação veem todos.)

grant select, insert, update, delete
  on public.student_followups, public.pedagogical_alerts to authenticated;

notify pgrst, 'reload schema';
-- ============================================================
-- Alerta de faltas (impressão/dias/aulas, padrão 5), aviso legal,
-- períodos matutino/vespertino/noturno e acompanhamento enviado
-- ao portal dos pais (só tópicos, 1/dia/aluno).
-- Cole no SQL Editor do Supabase e clique Correr. Idempotente.
-- ============================================================

-- Acompanhamento -> portal dos pais (só tópicos)
alter table public.student_followups
  add column if not exists sent_to_parent boolean not null default false;
alter table public.student_followups
  add column if not exists sent_parent_at timestamptz;
alter table public.student_followups
  add column if not exists parent_sent_date date;

-- Preenche a data do envio automaticamente (limite 1/dia/aluno)
create or replace function public.followups_parent_date()
returns trigger language plpgsql as $$
begin
  if new.sent_to_parent and new.parent_sent_date is null then
    new.parent_sent_date := current_date;
    new.sent_parent_at := coalesce(new.sent_parent_at, now());
  end if;
  return new;
end $$;
drop trigger if exists followups_parent_date_trg on public.student_followups;
create trigger followups_parent_date_trg
  before insert or update on public.student_followups
  for each row execute function public.followups_parent_date();

-- Limite no banco: no máximo 1 envio ao portal por dia, por aluno
create unique index if not exists followups_parent_one_day
  on public.student_followups (student_id, parent_sent_date)
  where sent_to_parent and parent_sent_date is not null;

-- View do responsável: SÓ tópicos/data/professor (detalhe nunca vaza).
-- Sem security_invoker: filtra pelo CPF do token e pelos filhos dele.
drop view if exists public.followups_parent cascade;
create or replace view public.followups_parent as
select f.id, f.student_id, f.class_id, f.teacher_name, f.date,
       f.topics, f.sent_parent_at, f.created_at
from public.student_followups f
where f.sent_to_parent
  and f.topics <> ''
  and public.guardian_owns_student(f.student_id);
grant select on public.followups_parent to anon, authenticated;

-- Períodos: normaliza turnos antigos
update public.classes set shift = 'Matutino'
 where lower(shift) in ('manhã','manha','matutino');
update public.classes set shift = 'Vespertino'
 where lower(shift) in ('tarde','vespertino');
update public.classes set shift = 'Noturno'
 where lower(shift) in ('noite','noturno');

-- Professor edita nome/período da especial que ele criou
drop policy if exists classes_creator_update on public.classes;
create policy classes_creator_update on public.classes
  for update to authenticated
  using (created_by = auth.uid() and kind = 'especial')
  with check (created_by = auth.uid() and kind = 'especial');

notify pgrst, 'reload schema';
-- ============================================================
-- Portal dos responsáveis: quem adiciona é a COORDENAÇÃO/ADM
-- (professor NÃO envia mais acompanhamento ao portal dos pais;
--  ele registra e envia para a coordenação, que decide).
-- Justificativas por turma são só organização da tela (sem SQL).
-- Cole no SQL Editor do Supabase e clique Correr. Idempotente.
-- ============================================================

alter table public.student_followups
  add column if not exists sent_to_parent boolean not null default false;
alter table public.student_followups
  add column if not exists sent_parent_at timestamptz;
alter table public.student_followups
  add column if not exists parent_sent_date date;

-- Trava no banco: só ADM/coordenação marca/desmarca sent_to_parent.
-- Professor continua registrando acompanhamento e enviando à coordenação.
-- Avisos já no portal NÃO são apagados: a coordenação retira pela tela.
create or replace function public.followups_parent_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.sent_to_parent and not public.is_adm() then
      raise exception 'Só a coordenação/ADM adiciona ao portal dos responsáveis. Envie para a coordenação.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.sent_to_parent is distinct from old.sent_to_parent and not public.is_adm() then
      raise exception 'Só a coordenação/ADM adiciona ou retira do portal dos responsáveis.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists followups_parent_guard_trg on public.student_followups;
create trigger followups_parent_guard_trg
  before insert or update on public.student_followups
  for each row execute function public.followups_parent_guard();

-- Data automática + limite 1/dia/aluno (mantidos)
create or replace function public.followups_parent_date()
returns trigger language plpgsql as $$
begin
  if new.sent_to_parent and new.parent_sent_date is null then
    new.parent_sent_date := current_date;
    new.sent_parent_at := coalesce(new.sent_parent_at, now());
  end if;
  return new;
end $$;
drop trigger if exists followups_parent_date_trg on public.student_followups;
create trigger followups_parent_date_trg
  before insert or update on public.student_followups
  for each row execute function public.followups_parent_date();
create unique index if not exists followups_parent_one_day
  on public.student_followups (student_id, parent_sent_date)
  where sent_to_parent and parent_sent_date is not null;

-- View do responsável: SÓ tópicos (detalhe nunca vaza)
drop view if exists public.followups_parent cascade;
create or replace view public.followups_parent as
select f.id, f.student_id, f.class_id, f.teacher_name, f.date,
       f.topics, f.sent_parent_at, f.created_at
from public.student_followups f
where f.sent_to_parent
  and f.topics <> ''
  and public.guardian_owns_student(f.student_id);
grant select on public.followups_parent to anon, authenticated;

notify pgrst, 'reload schema';
-- Professor NÃO envia ao Conselho Tutelar (pedido de Lil, 26/12/2026).
-- Só ADM/coordenação (is_adm) decide incluir/retirar observação oral
-- do relatório do Conselho. Acompanhamentos nunca entram no Conselho.
create or replace function public.observations_conselho_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.include_conselho and not public.is_adm() then
      raise exception 'Só a coordenação/ADM inclui observação no relatório do Conselho Tutelar.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.include_conselho is distinct from old.include_conselho and not public.is_adm() then
      raise exception 'Só a coordenação/ADM inclui ou retira observação do Conselho Tutelar.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists observations_conselho_guard_trg on public.observations;
create trigger observations_conselho_guard_trg
  before insert or update on public.observations
  for each row execute function public.observations_conselho_guard();

notify pgrst, 'reload schema';
-- ============================================================
-- Busca Ativa Escolar — Unidades + senha padrão 123456
-- Pedidos de Lil (26/12/2026): convidado entra com e-mail +
-- senha padrão 123456 no 1º acesso e troca depois; ADM tem
-- várias unidades e troca de unidade; redefinir senha pelo
-- cadastro de usuário (coordenação/ADM).
-- Cole no SQL Editor do Supabase e clique Correr.
-- Idempotente: pode rodar de novo sem apagar dados.
-- ============================================================

-- ---------- Unidades ----------
create table if not exists public.units (
  id bigint generated always as identity primary key,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists units_name_key on public.units (lower(name));

alter table public.classes       add column if not exists unit_id bigint references public.units(id) on delete set null;
alter table public.profiles      add column if not exists unit_id bigint references public.units(id) on delete set null;
alter table public.invited_users add column if not exists unit_id bigint references public.units(id) on delete set null;

-- ---------- Senha padrão / troca obrigatória ----------
-- must_change_password: entrou com 123456 (ou ADM redefiniu) e o app
-- pede para criar senha própria. NENHUMA senha fica gravada aqui.
alter table public.profiles      add column if not exists must_change_password boolean not null default false;
alter table public.profiles      add column if not exists password_reset_requested_at timestamptz;
alter table public.invited_users add column if not exists must_change_password boolean not null default true;

-- Unidade padrão + backfill do que já existe
insert into public.units (name)
select 'Unidade principal'
where not exists (select 1 from public.units);
update public.classes       set unit_id = (select min(id) from public.units) where unit_id is null;
update public.profiles      set unit_id = (select min(id) from public.units) where unit_id is null;
update public.invited_users set unit_id = (select min(id) from public.units) where unit_id is null;

-- RLS das unidades: escola logada lê; só o ADM cria/edita/exclui.
alter table public.units enable row level security;
drop policy if exists units_read on public.units;
create policy units_read on public.units for select to authenticated using (true);
drop policy if exists units_adm on public.units;
create policy units_adm on public.units for all to authenticated
  using (public.is_super_adm()) with check (public.is_super_adm());
grant select, insert, update, delete on public.units to authenticated;

-- Coordenação também pode marcar redefinição de senha de professor
-- (só a flag; a senha em si é do Supabase Auth). Política restrita:
-- coordenação atualiza perfis de professor; papel continua só com ADM
-- porque o app não oferece e a trigger abaixo barra troca de papel.
drop policy if exists profiles_coord_reset on public.profiles;
create policy profiles_coord_reset on public.profiles for update to authenticated
  using (public.is_adm() and role = 'professor')
  with check (public.is_adm() and role = 'professor');

create or replace function public.profiles_role_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Exceções legítimas: resgate de convite (claim_invite) e 1º ADM.
  if new.role is distinct from old.role
     and not public.is_super_adm()
     and not exists (select 1 from public.invited_users i
                      where lower(i.email) = lower(new.email) and i.role = new.role)
     and exists (select 1 from public.profiles where role = 'adm') then
    raise exception 'Só o ADM muda o papel de um usuário.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_guard_trg on public.profiles;
create trigger profiles_role_guard_trg
  before update on public.profiles
  for each row execute function public.profiles_role_guard();

-- ---------- Resgatar convite (com unidade + troca de senha) ----------
create or replace function public.claim_invite()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_invite record;
  v_current_role text;
begin
  if auth.uid() is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = auth.uid();
  if v_current_role = 'adm' and v_invite.role <> 'adm' then
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, unit_id, must_change_password)
  values (auth.uid(), v_email, coalesce(v_invite.name, ''), v_invite.role,
          v_invite.unit_id, coalesce(v_invite.must_change_password, true))
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name else public.profiles.name end,
        role = excluded.role,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password;
  insert into public.teacher_classes (profile_id, class_id)
  select auth.uid(), c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
grant execute on function public.claim_invite() to authenticated;

-- O próprio usuário limpa a flag depois de trocar a senha no app
-- (a trigger acima barra troca de papel por conta própria).
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

notify pgrst, 'reload schema';

-- ===== Rede de Proteção + Atestados + acessos (26/12/2026) =====
-- ============================================================
-- Busca Ativa Escolar — Rede de Proteção + Atestados + acessos
-- Pedidos de Lil (26/12/2026): portal Rede de Proteção com
-- encaminhamentos ao Conselho Tutelar por turma e retornos,
-- aba Atestados, acessos e novo
-- responsável no portal dos pais.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
-- NENHUMA senha é gravada aqui: escola entra com e-mail +
-- 123456 no 1º acesso (ou "Esqueci minha senha"); pai entra
-- com CPF + 123456 no 1º acesso e cria a senha própria.
-- ============================================================

-- ---------- Rede de Proteção: encaminhamentos ----------
create table if not exists public.protection_referrals (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  year int,
  report_text text not null default '',
  status text not null default 'enviado'
    check (status in ('enviado','recebido','em_acompanhamento','visita','resolvido','arquivado')),
  period_from date,
  period_to date,
  absences_count int,
  justified_count int,
  unjustified_count int,
  warnings_count int,
  created_by uuid,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists protection_referrals_student_idx
  on public.protection_referrals (student_id, created_at desc);
create index if not exists protection_referrals_class_idx
  on public.protection_referrals (class_id, status);

-- ---------- Rede de Proteção: comunicação / retornos ----------
create table if not exists public.protection_updates (
  id bigint generated always as identity primary key,
  referral_id bigint not null references public.protection_referrals(id) on delete cascade,
  kind text not null default 'mensagem'
    check (kind in ('status','mensagem','retorno')),
  status text not null default 'enviado'
    check (status in ('enviado','recebido','em_acompanhamento','visita','resolvido','arquivado')),
  message text not null default '',
  author_id uuid,
  author_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists protection_updates_referral_idx
  on public.protection_updates (referral_id, created_at);

-- RLS: Rede de Proteção é SÓ coordenação e ADM (is_adm).
-- Professor e responsável não leem nem escrevem.
alter table public.protection_referrals enable row level security;
alter table public.protection_updates enable row level security;
drop policy if exists protection_referrals_adm on public.protection_referrals;
create policy protection_referrals_adm on public.protection_referrals
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
drop policy if exists protection_updates_adm on public.protection_updates;
create policy protection_updates_adm on public.protection_updates
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
grant select, insert, update, delete
  on public.protection_referrals, public.protection_updates to authenticated;

-- Tempo real (Supabase Realtime), se a publicação existir.
-- O app também atualiza a tela a cada 30s, então funciona sem isto.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'protection_referrals') then
      alter publication supabase_realtime add table public.protection_referrals;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'protection_updates') then
      alter publication supabase_realtime add table public.protection_updates;
    end if;
  end if;
exception when others then
  null; -- sem realtime, o app usa atualização periódica
end $$;

-- ---------- Atestados: conferência do original ----------
alter table public.guardian_events
  add column if not exists atestado_status text not null default '';
alter table public.guardian_events
  add column if not exists atestado_reviewed_by text not null default '';
alter table public.guardian_events
  add column if not exists atestado_reviewed_at timestamptz;
-- Só coordenação/ADM marca atestado como conferido.
drop policy if exists gevent_update_adm on public.guardian_events;
create policy gevent_update_adm on public.guardian_events
  for update to authenticated
  using (public.is_adm()) with check (public.is_adm());
grant update on public.guardian_events to authenticated;

-- ---------- Acessos da escola (convite + promoção) ----------
-- Garante a coluna de troca de senha mesmo se esta migração
-- rodar antes da de unidades/senha.
alter table public.invited_users
  add column if not exists must_change_password boolean not null default true;

-- Usuários iniciais: crie os convites pela interface do app
-- (ADM/coordenação) com os e-mails reais da sua escola.
-- Nenhum e-mail, CPF ou dado pessoal é distribuído neste repositório.

notify pgrst, 'reload schema';

-- ===== Anotações de Lil (27/12/2026) =====
-- ============================================================
-- Busca Ativa Escolar — anotações de Lil (27/12/2026)
-- Professores (nome/disciplina), acompanhamento pedagógico
-- da coordenação/ADM e recados exclusivos para professores
-- com registro de visto.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
-- NENHUMA senha/CPF novo é gravado aqui.
-- ============================================================

-- ---------- Professores: nome + disciplina ----------
alter table public.profiles
  add column if not exists subject text not null default '';
alter table public.invited_users
  add column if not exists subject text not null default '';

-- Coordenação edita cadastro de professor (nome, disciplina,
-- unidade, troca de senha). Papel continua só com o ADM
-- (trigger profiles_role_guard já barra troca de papel).
drop policy if exists profiles_coord_teacher_update on public.profiles;
create policy profiles_coord_teacher_update on public.profiles
  for update to authenticated
  using (public.is_adm() and role = 'professor')
  with check (public.is_adm() and role = 'professor');
grant select, update on public.profiles to authenticated;

-- Resgate de convite levando nome + disciplina + unidade.
create or replace function public.claim_invite()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_invite record;
  v_current_role text;
begin
  if auth.uid() is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = auth.uid();
  if v_current_role = 'adm' and v_invite.role <> 'adm' then
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, subject, unit_id, must_change_password)
  values (auth.uid(), v_email, coalesce(v_invite.name, ''), v_invite.role,
          coalesce(v_invite.subject, ''), v_invite.unit_id,
          coalesce(v_invite.must_change_password, true))
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name else public.profiles.name end,
        role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password;
  insert into public.teacher_classes (profile_id, class_id)
  select auth.uid(), c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
grant execute on function public.claim_invite() to authenticated;

-- ---------- Acompanhamento pedagógico (coordenação/ADM) ----------
-- Registro por professor, com tópicos de orientação e textos
-- por seção (sections jsonb). Professor NÃO vê: é gestão.
create table if not exists public.pedagogical_followups (
  id bigint generated always as identity primary key,
  teacher_id uuid references public.profiles(id) on delete set null,
  teacher_name text not null default '',
  date date not null default current_date,
  topics text not null default '',
  sections jsonb not null default '{}'::jsonb,
  detail text not null default '',
  author_id uuid,
  author_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pedagogical_followups_teacher_idx
  on public.pedagogical_followups (teacher_id, date desc);
alter table public.pedagogical_followups enable row level security;
drop policy if exists pedagogical_followups_adm on public.pedagogical_followups;
create policy pedagogical_followups_adm on public.pedagogical_followups
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
grant select, insert, update, delete
  on public.pedagogical_followups to authenticated;

-- ---------- Recados exclusivos para professores ----------
-- audience 'todos' = todos os professores; 'professor' = só um.
create table if not exists public.teacher_notices (
  id bigint generated always as identity primary key,
  title text not null default '',
  body text not null default '',
  audience text not null default 'todos'
    check (audience in ('todos','professor')),
  teacher_id uuid references public.profiles(id) on delete cascade,
  author_id uuid,
  author_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists teacher_notices_teacher_idx
  on public.teacher_notices (teacher_id, created_at desc);
alter table public.teacher_notices enable row level security;
drop policy if exists teacher_notices_read on public.teacher_notices;
create policy teacher_notices_read on public.teacher_notices
  for select to authenticated
  using (public.is_adm()
         or (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'professor')
             and (audience = 'todos' or teacher_id = auth.uid())));
drop policy if exists teacher_notices_write on public.teacher_notices;
create policy teacher_notices_write on public.teacher_notices
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
grant select, insert, update, delete
  on public.teacher_notices to authenticated;

-- Visto do professor (ao abrir a aba Recados / entrar).
create table if not exists public.teacher_notice_reads (
  id bigint generated always as identity primary key,
  notice_id bigint not null references public.teacher_notices(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  unique (notice_id, profile_id)
);
create index if not exists teacher_notice_reads_notice_idx
  on public.teacher_notice_reads (notice_id);
alter table public.teacher_notice_reads enable row level security;
drop policy if exists teacher_notice_reads_read on public.teacher_notice_reads;
create policy teacher_notice_reads_read on public.teacher_notice_reads
  for select to authenticated
  using (public.is_adm() or profile_id = auth.uid());
drop policy if exists teacher_notice_reads_insert on public.teacher_notice_reads;
create policy teacher_notice_reads_insert on public.teacher_notice_reads
  for insert to authenticated
  with check (profile_id = auth.uid()
              and exists (select 1 from public.teacher_notices n
                           where n.id = notice_id
                             and (n.audience = 'todos'
                                  or n.teacher_id = auth.uid())));
drop policy if exists teacher_notice_reads_update on public.teacher_notice_reads;
create policy teacher_notice_reads_update on public.teacher_notice_reads
  for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
drop policy if exists teacher_notice_reads_delete on public.teacher_notice_reads;
create policy teacher_notice_reads_delete on public.teacher_notice_reads
  for delete to authenticated
  using (public.is_adm());
grant select, insert, update, delete
  on public.teacher_notice_reads to authenticated;

notify pgrst, 'reload schema';
-- ============================================================
-- Busca Ativa Escolar — Justificativa COLETIVA dos faltosos do dia
-- Coordenação/ADM justifica todos os faltosos do dia de uma vez
-- (falta de transporte, eventualidade, clima/estrada, evento...).
-- Idempotente: pode rodar mais de uma vez no SQL Editor → Correr.
-- ============================================================

create table if not exists public.collective_justifications (
  id bigint generated always as identity primary key,
  date date not null,
  reason text not null default '',
  message text not null default '',
  scope text not null default '',        -- descrição do filtro (turmas/período/unidade)
  students_count int not null default 0, -- quantos alunos foram justificados
  skipped_count int not null default 0,  -- já tinham justificativa (pulados)
  created_by uuid references public.profiles(id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  undone_by_name text not null default '',
  undone_at timestamptz
);
create index if not exists collective_just_date_idx
  on public.collective_justifications (date desc, created_at desc);
alter table public.collective_justifications enable row level security;
-- Só coordenação/ADM (is_adm) cria, vê e desfaz. Professor não.
drop policy if exists collective_just_read on public.collective_justifications;
create policy collective_just_read on public.collective_justifications
  for select to authenticated using (public.is_adm());
drop policy if exists collective_just_insert on public.collective_justifications;
create policy collective_just_insert on public.collective_justifications
  for insert to authenticated with check (public.is_adm());
drop policy if exists collective_just_update on public.collective_justifications;
create policy collective_just_update on public.collective_justifications
  for update to authenticated
  using (public.is_adm()) with check (public.is_adm());
drop policy if exists collective_just_delete on public.collective_justifications;
create policy collective_just_delete on public.collective_justifications
  for delete to authenticated using (public.is_adm());
grant select, insert, update, delete
  on public.collective_justifications to authenticated;

-- A justificativa coletiva entra como um guardian_event por aluno
-- (kind='justificativa'), marcada como da escola: assim ela conta no
-- alerta/Conselho/boletim e aparece no portal dos pais, sem apagar
-- nem sobrescrever a justificativa individual do responsável.
alter table public.guardian_events
  add column if not exists source text not null default 'responsavel';
alter table public.guardian_events
  add column if not exists collective_id bigint
    references public.collective_justifications(id) on delete set null;
alter table public.guardian_events
  add column if not exists created_by_name text not null default '';
create index if not exists guardian_events_collective_idx
  on public.guardian_events (collective_id);
update public.guardian_events set source = 'escola'
  where collective_id is not null and source <> 'escola';

-- Coordenação/ADM insere a justificativa da escola; e só ela apaga
-- (desfazer) eventos coletivos — justificativa do pai nunca é apagada aqui.
drop policy if exists gevent_insert_escola on public.guardian_events;
create policy gevent_insert_escola on public.guardian_events
  for insert to authenticated
  with check (public.is_adm() and kind = 'justificativa'
              and source = 'escola' and collective_id is not null);
drop policy if exists gevent_delete_collective on public.guardian_events;
create policy gevent_delete_collective on public.guardian_events
  for delete to authenticated
  using (public.is_adm() and collective_id is not null);
grant insert, delete on public.guardian_events to authenticated;

-- Trava: ninguém além de coordenação/ADM grava justificativa "da escola"
-- (nem professor logado, nem responsável pelo portal).
create or replace function public.guard_collective_justification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'escola' and not public.is_adm() then
    raise exception 'Só a coordenação/ADM pode registrar justificativa coletiva da escola.';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_collective_just on public.guardian_events;
create trigger trg_guard_collective_just before insert on public.guardian_events
  for each row execute function public.guard_collective_justification();

notify pgrst, 'reload schema';
-- ============================================================
-- Busca Ativa Escolar — 27/12/2026 (pacote b)
-- 1) Responsável só ADICIONA contato (não edita/exclui nada).
-- 2) Acompanhamento pedagógico sobe ao professor como
--    ADVERTÊNCIA (só tópicos) com CIENTE automático ao entrar.
-- 3) Sinalização azul/verde/amarela nos acompanhamentos.
-- Idempotente: pode rodar de novo. SQL Editor → Correr/Run.
-- ============================================================

-- ---------- 1) Contatos adicionais do aluno ----------
create table if not exists public.student_contacts (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  name text not null default '',
  phone text not null default '',
  relationship text not null default '',   -- parentesco: mãe, pai, avó, tio...
  source text not null default 'escola' check (source in ('escola','responsavel')),
  added_by_guardian_cpf text not null default '',  -- só dígitos, preenchido pelo servidor
  added_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_contacts_student_idx
  on public.student_contacts (student_id, created_at);
-- Mesmo telefone não entra duas vezes para o mesmo aluno.
create unique index if not exists student_contacts_phone_key
  on public.student_contacts (student_id, public.digits(phone))
  where public.digits(phone) <> '';
alter table public.student_contacts enable row level security;

-- Escola: coordenação/ADM edita tudo; professor só lê contato de
-- aluno de turma liberada para ele. Responsável NÃO acessa a
-- tabela direto (sem política para anon): só pela view/RPC abaixo.
drop policy if exists student_contacts_adm on public.student_contacts;
create policy student_contacts_adm on public.student_contacts
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
drop policy if exists student_contacts_teacher_read on public.student_contacts;
create policy student_contacts_teacher_read on public.student_contacts
  for select to authenticated
  using (exists (select 1 from public.enrollments e
                  where e.student_id = student_contacts.student_id
                    and public.can_access_class(e.class_id))
         or exists (select 1 from public.special_class_students sc
                     where sc.student_id = student_contacts.student_id
                       and public.can_access_class(sc.class_id)));
grant select, insert, update, delete on public.student_contacts to authenticated;
revoke all on public.student_contacts from anon;

-- Responsável não edita nem exclui cadastro/contato nenhum:
-- students continua só da coordenação/ADM (students_adm) e anon
-- não tem escrita nela.
revoke insert, update, delete on public.students from anon;

-- Leitura do responsável: só contatos dos próprios filhos.
drop view if exists public.student_contacts_guardian cascade;
create or replace view public.student_contacts_guardian as
select c.id, c.student_id, c.name, c.phone, c.relationship,
       c.source, c.created_at
from public.student_contacts c
where public.guardian_owns_student(c.student_id);
grant select on public.student_contacts_guardian to anon, authenticated;

-- Adicionar contato: ÚNICA escrita do responsável aqui. Valida a
-- sessão (x-guardian-token) e que o aluno é filho dele. Não existe
-- RPC de editar/excluir para o responsável.
create or replace function public.guardian_add_contact(
  p_student_id bigint, p_name text, p_phone text, p_relationship text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_cpf text := public.current_guardian_cpf();
  v_id bigint;
begin
  if v_cpf is null or v_cpf = '' then
    return json_build_object('ok', false,
      'error', 'Sessão do responsável não identificada. Saia e entre de novo.');
  end if;
  if not public.guardian_owns_student(p_student_id) then
    return json_build_object('ok', false,
      'error', 'Este aluno não está vinculado ao seu CPF.');
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then
    return json_build_object('ok', false, 'error', 'Informe o nome do contato.');
  end if;
  if length(public.digits(p_phone)) < 8 then
    return json_build_object('ok', false, 'error', 'Informe um telefone válido com DDD.');
  end if;
  insert into public.student_contacts
    (student_id, name, phone, relationship, source, added_by_guardian_cpf)
  values (p_student_id, trim(p_name), trim(p_phone),
          trim(coalesce(p_relationship, '')), 'responsavel', v_cpf)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return json_build_object('ok', false,
      'error', 'Este telefone já está cadastrado para este aluno.');
  end if;
  return json_build_object('ok', true, 'id', v_id);
end $$;
grant execute on function public.guardian_add_contact(bigint, text, text, text)
  to anon, authenticated;

-- ---------- 2) Advertência ao professor + ciente automático ----------
alter table public.pedagogical_followups
  add column if not exists sent_to_teacher boolean not null default false;
alter table public.pedagogical_followups
  add column if not exists sent_teacher_at timestamptz;
alter table public.pedagogical_followups
  add column if not exists teacher_ack_at timestamptz;
-- sinalização (detalhe/legenda na seção 3); coluna criada já aqui
-- porque a view do professor abaixo a utiliza.
alter table public.student_followups
  add column if not exists signal text not null default 'azul';
alter table public.pedagogical_followups
  add column if not exists signal text not null default 'azul';

-- O professor lê SÓ o aviso formal dele: tópicos, data, quem enviou
-- e a sinalização. As seções internas (reflexão, acordos, detalhe)
-- da coordenação NÃO aparecem aqui.
drop view if exists public.pedagogical_teacher_notices cascade;
create or replace view public.pedagogical_teacher_notices as
select f.id, f.teacher_id, f.date, f.topics, f.signal,
       f.author_name, f.sent_teacher_at, f.teacher_ack_at, f.created_at
from public.pedagogical_followups f
where f.sent_to_teacher
  and (public.is_adm() or f.teacher_id = auth.uid());
grant select on public.pedagogical_teacher_notices to authenticated;
revoke all on public.pedagogical_teacher_notices from anon;

-- Ciente automático: chamado quando o professor entra no app.
-- Registra data/hora em todos os avisos dele ainda sem ciência.
create or replace function public.teacher_ack_pedagogical()
returns json language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  update public.pedagogical_followups
     set teacher_ack_at = now()
   where teacher_id = auth.uid()
     and sent_to_teacher
     and teacher_ack_at is null;
  get diagnostics v_count = row_count;
  return json_build_object('ok', true, 'acknowledged', v_count);
end $$;
grant execute on function public.teacher_ack_pedagogical() to authenticated;

-- ---------- 3) Sinalização azul / verde / amarela ----------
-- Legenda: verde = positivo/boa evolução; azul = atenção,
-- acompanhar de perto; amarela = alerta, precisa de ação.
alter table public.student_followups
  add column if not exists signal text not null default 'azul';
alter table public.pedagogical_followups
  add column if not exists signal text not null default 'azul';
update public.student_followups set signal = 'azul'
 where signal is null or signal not in ('azul','verde','amarela');
update public.pedagogical_followups set signal = 'azul'
 where signal is null or signal not in ('azul','verde','amarela');
do $$ begin
  alter table public.student_followups
    add constraint student_followups_signal_check
    check (signal in ('azul','verde','amarela'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedagogical_followups
    add constraint pedagogical_followups_signal_check
    check (signal in ('azul','verde','amarela'));
exception when duplicate_object then null; end $$;
create index if not exists followups_signal_idx
  on public.student_followups (signal, date desc);

notify pgrst, 'reload schema';

-- ===== Proteção Social + busca ativa (27/12/2026) =====
-- ============================================================
-- Busca Ativa Escolar — Portal da Proteção Social + busca ativa
-- Pedidos de Lil (WhatsApp, 27/12/2026):
--  1) Papel próprio 'protecao' (Conselho Tutelar / rede externa),
--     convite por e-mail + 123456 definido por coordenação/ADM,
--     vendo SOMENTE os casos encaminhados à Rede de Proteção.
--  2) Relatório do Conselho enviado aparece nesse portal, com
--     comunicação escola <-> rede nos encaminhamentos.
--  3) Alerta: encaminhado ao Conselho PRESENTE hoje.
--  4) Acompanhamento de busca ativa (conversa sobre faltas e
--     orientação sobre reprovação/frequência de 75%).
--  5) Retorno do aluno sobre a infrequência (tópicos) com
--     observação escrita SÓ da coordenação/ADM; compartilhar
--     com o Conselho é decisão do coordenador, por registro,
--     padrão NÃO compartilhar.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
-- NENHUMA senha é gravada aqui (1º acesso: e-mail + 123456).
-- ============================================================

-- ---------- Papel 'protecao' nos cadastros ----------
-- Troca as constraints de papel (nomes podem variar) incluindo
-- 'protecao' sem mexer nos papéis que já existem.
do $$
declare c record;
begin
  for c in
    select conname, conrelid::regclass as tbl
      from pg_constraint
     where conrelid in ('public.profiles'::regclass,
                        'public.invited_users'::regclass)
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%role%'
       and pg_get_constraintdef(oid) ilike '%professor%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel'));
alter table public.invited_users
  add constraint invited_users_role_check
  check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel'));

-- ---------- Quem é quem ----------
create or replace function public.is_protecao() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'protecao')
$$;
-- Equipe da escola (sem a rede externa e sem responsável).
create or replace function public.is_school_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','coordenacao','professor'))
$$;
grant execute on function public.is_protecao() to authenticated;
grant execute on function public.is_school_staff() to authenticated;

-- can_access_class passa a exigir papel de professor para as
-- turmas liberadas: se alguém virar 'protecao', turmas antigas
-- em teacher_classes NÃO dão acesso à escola inteira.
create or replace function public.can_access_class(cid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_adm() or exists (
    select 1 from public.teacher_classes tc
    join public.profiles p on p.id = tc.profile_id
    where tc.profile_id = auth.uid() and tc.class_id = cid
      and p.role = 'professor')
$$;

-- Convite: coordenação/ADM convida professor E proteção social;
-- só o ADM convida coordenação/ADM.
drop policy if exists invited_read on public.invited_users;
create policy invited_read on public.invited_users for select to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao')));
drop policy if exists invited_write on public.invited_users;
create policy invited_write on public.invited_users for all to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao')))
  with check (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao')));

-- ---------- Fechar portas largas para o papel externo ----------
-- Informativos "para todos" e calendário: equipe da escola ou
-- responsável logado — proteção social NÃO lê a escola inteira.
drop policy if exists notice_read on public.notices;
create policy notice_read on public.notices for select to anon, authenticated
  using (public.is_adm()
         or (scope = 'turma' and public.can_access_class(class_id))
         or (scope = 'aluno' and (public.guardian_owns_student(student_id)
             or exists (select 1 from public.enrollments e
                        where e.student_id = notices.student_id
                          and public.can_access_class(e.class_id))))
         or (scope = 'todos' and (public.is_school_staff()
             or public.current_guardian_cpf() is not null))
         or (scope = 'turma' and exists (select 1 from public.enrollments e
                        where e.class_id = notices.class_id
                          and public.guardian_owns_student(e.student_id)))
         or (scope = 'turma' and exists (select 1 from public.special_class_students sc
                        where sc.class_id = notices.class_id
                          and public.guardian_owns_student(sc.student_id))));
drop policy if exists cal_read on public.calendar_events;
create policy cal_read on public.calendar_events for select to anon, authenticated
  using (public.is_school_staff()
         or public.current_guardian_cpf() is not null);
-- Unidades e auditoria: só equipe da escola.
drop policy if exists units_read on public.units;
create policy units_read on public.units for select to authenticated
  using (public.is_school_staff());
drop policy if exists audit_insert on public.audit_log;
create policy audit_insert on public.audit_log for insert to authenticated
  with check (public.is_school_staff());
-- Criar turma especial é da equipe, não da rede externa.
drop policy if exists classes_teacher_special_insert on public.classes;
create policy classes_teacher_special_insert on public.classes
  for insert to authenticated
  with check (kind = 'especial' and created_by = auth.uid()
              and public.is_school_staff());
-- Observação/acompanhamento/alerta: autor precisa ser da equipe
-- (proteção social não registra como se fosse professor).
drop policy if exists obs_insert on public.observations;
create policy obs_insert on public.observations for insert to authenticated
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists follow_insert on public.student_followups;
create policy follow_insert on public.student_followups for insert to authenticated
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists palert_insert on public.pedagogical_alerts;
create policy palert_insert on public.pedagogical_alerts for insert to authenticated
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
-- Visto em recado de professor: só professor.
drop policy if exists teacher_notice_reads_insert on public.teacher_notice_reads;
create policy teacher_notice_reads_insert on public.teacher_notice_reads
  for insert to authenticated
  with check (profile_id = auth.uid()
              and exists (select 1 from public.profiles p
                           where p.id = auth.uid() and p.role = 'professor')
              and exists (select 1 from public.teacher_notices n
                           where n.id = notice_id
                             and (n.audience = 'todos'
                                  or n.teacher_id = auth.uid())));

-- Ninguém muda o próprio papel/e-mail/unidade por conta própria
-- (resgate de convite continua valendo: claim_invite é security
-- definer e o convite casa com o novo papel).
create or replace function public.profiles_self_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() = old.id
     and not public.is_super_adm()
     and (new.role is distinct from old.role
          or new.email is distinct from old.email
          or new.unit_id is distinct from old.unit_id)
     and not exists (select 1 from public.invited_users i
                      where lower(i.email) = lower(new.email)
                        and i.role = new.role) then
    raise exception 'Papel, e-mail e unidade só mudam pela coordenação/ADM.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_self_guard_trg on public.profiles;
create trigger profiles_self_guard_trg
  before update on public.profiles
  for each row execute function public.profiles_self_guard();

-- ---------- Rede de Proteção: acesso da rede externa ----------
-- Encaminhamentos: coordenação/ADM tudo (protection_referrals_adm);
-- proteção social LÊ os casos encaminhados e só muda o STATUS
-- (trava por trigger abaixo). Não cria nem apaga encaminhamento:
-- quem envia é a escola (Conselho Tutelar > enviar).
drop policy if exists protection_referrals_protecao_read
  on public.protection_referrals;
create policy protection_referrals_protecao_read
  on public.protection_referrals for select to authenticated
  using (public.is_protecao());
drop policy if exists protection_referrals_protecao_update
  on public.protection_referrals;
create policy protection_referrals_protecao_update
  on public.protection_referrals for update to authenticated
  using (public.is_protecao()) with check (public.is_protecao());

create or replace function public.protection_referrals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_protecao() and not public.is_adm() then
    if new.student_id is distinct from old.student_id
       or new.class_id is distinct from old.class_id
       or new.year is distinct from old.year
       or new.report_text is distinct from old.report_text
       or new.period_from is distinct from old.period_from
       or new.period_to is distinct from old.period_to
       or new.absences_count is distinct from old.absences_count
       or new.justified_count is distinct from old.justified_count
       or new.unjustified_count is distinct from old.unjustified_count
       or new.warnings_count is distinct from old.warnings_count
       or new.created_by is distinct from old.created_by
       or new.created_by_name is distinct from old.created_by_name
       or new.created_at is distinct from old.created_at then
      raise exception 'A Proteção Social só atualiza o status do encaminhamento.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists protection_referrals_guard_trg
  on public.protection_referrals;
create trigger protection_referrals_guard_trg
  before update on public.protection_referrals
  for each row execute function public.protection_referrals_guard();

-- Comunicação: rede lê a conversa dos casos e RESPONDE como ela
-- mesma (author_id = auth.uid()); não edita nem apaga mensagens.
drop policy if exists protection_updates_protecao_read
  on public.protection_updates;
create policy protection_updates_protecao_read
  on public.protection_updates for select to authenticated
  using (public.is_protecao());
drop policy if exists protection_updates_protecao_insert
  on public.protection_updates;
create policy protection_updates_protecao_insert
  on public.protection_updates for insert to authenticated
  with check (public.is_protecao() and author_id = auth.uid());

-- Nome/turma SÓ dos alunos encaminhados (para agrupar por turma
-- no portal da rede sem abrir a escola inteira).
drop view if exists public.protection_case_students cascade;
create or replace view public.protection_case_students as
select distinct s.id as student_id, s.name as student_name,
       s.enrollment, c.id as class_id, c.name as class_name,
       c.grade, c.shift, c.year
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
where public.is_adm() or public.is_protecao();
grant select on public.protection_case_students to authenticated;
revoke all on public.protection_case_students from anon;

-- ALERTA da rede: encaminhado ao Conselho PRESENTE hoje
-- (chamada de hoje, horário de São Paulo).
drop view if exists public.protection_present_today cascade;
create or replace view public.protection_present_today as
select distinct r.id as referral_id, r.student_id,
       s.name as student_name, r.class_id,
       c.name as class_name, a.date as present_date,
       r.status as referral_status
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
join public.attendance a
  on a.student_id = r.student_id
 and a.status = 'presente'
 and a.date = (now() at time zone 'America/Sao_Paulo')::date
where (public.is_adm() or public.is_protecao())
  and r.status not in ('resolvido','arquivado');
grant select on public.protection_present_today to authenticated;
revoke all on public.protection_present_today from anon;

-- ---------- Busca ativa: conversa + retorno do aluno ----------
-- kind 'conversa' = falei com o aluno sobre as faltas e orientei
--   sobre reprovação/frequência de 75% (tópicos clicáveis).
-- kind 'retorno'  = retorno do aluno sobre a infrequência
--   (tópicos) + observação escrita SÓ da coordenação/ADM.
-- share_with_protection: decisão do coordenador, por registro,
-- padrão false. Professor registra e manda à coordenação.
create table if not exists public.active_search_records (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  kind text not null check (kind in ('conversa','retorno')),
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  author_id uuid,
  author_name text not null default '',
  sent_to_coordination boolean not null default false,
  sent_at timestamptz,
  share_with_protection boolean not null default false,
  shared_by_name text not null default '',
  shared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists active_search_student_idx
  on public.active_search_records (student_id, date desc);
create index if not exists active_search_author_idx
  on public.active_search_records (author_id, date desc);
alter table public.active_search_records enable row level security;

-- Tabela completa (com observação): SÓ coordenação/ADM lê.
-- Professor e proteção social leem pelas views abaixo;
-- responsável não tem acesso nenhum.
drop policy if exists active_search_adm on public.active_search_records;
create policy active_search_adm on public.active_search_records
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
-- Professor registra o dele, em turma liberada, SEM compartilhar
-- com o Conselho (quem decide é o coordenador).
drop policy if exists active_search_teacher_insert
  on public.active_search_records;
create policy active_search_teacher_insert
  on public.active_search_records for insert to authenticated
  with check (public.is_school_staff()
              and author_id = auth.uid()
              and share_with_protection = false
              and (class_id is null or public.can_access_class(class_id)));
grant select, insert, update, delete
  on public.active_search_records to authenticated;
revoke all on public.active_search_records from anon;

-- Trava: compartilhar com o Conselho só a coordenação/ADM liga
-- ou desliga (nem o autor professor, nem a rede).
create or replace function public.active_search_share_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.share_with_protection and not public.is_adm() then
      raise exception 'Só a coordenação/ADM decide compartilhar com o Conselho Tutelar.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.share_with_protection is distinct from old.share_with_protection
       and not public.is_adm() then
      raise exception 'Só a coordenação/ADM decide compartilhar com o Conselho Tutelar.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists active_search_share_guard_trg
  on public.active_search_records;
create trigger active_search_share_guard_trg
  before insert or update on public.active_search_records
  for each row execute function public.active_search_share_guard();

-- Professor vê SÓ os registros dele e NUNCA a observação do
-- retorno (detail sai vazio em kind='retorno'; na conversa, o
-- detalhe é o registro da conversa dele mesmo).
drop view if exists public.active_search_teacher cascade;
create or replace view public.active_search_teacher as
select r.id, r.student_id, r.class_id, r.kind, r.date, r.topics,
       case when r.kind = 'retorno' then '' else r.detail end as detail,
       r.author_id, r.author_name, r.sent_to_coordination,
       r.sent_at, r.created_at
from public.active_search_records r
where r.author_id = auth.uid()
  and exists (select 1 from public.profiles p
               where p.id = auth.uid() and p.role = 'professor');
grant select on public.active_search_teacher to authenticated;
revoke all on public.active_search_teacher from anon;

-- Proteção social vê SÓ tópicos de alunos ENCAMINHADOS à rede;
-- a observação escrita só aparece se o coordenador ligou o
-- toggle daquele registro (share_with_protection).
drop view if exists public.active_search_protection cascade;
create or replace view public.active_search_protection as
select r.id, r.student_id, r.class_id, r.kind, r.date, r.topics,
       case when r.share_with_protection then r.detail else '' end as detail,
       r.share_with_protection, r.author_name, r.created_at
from public.active_search_records r
where (public.is_adm() or public.is_protecao())
  and exists (select 1 from public.protection_referrals pr
               where pr.student_id = r.student_id);
grant select on public.active_search_protection to authenticated;
revoke all on public.active_search_protection from anon;

-- Professor envia à coordenação um registro dele já salvo
-- (ele não tem update na tabela, para não ver a observação).
create or replace function public.active_search_send_coordination(p_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  update public.active_search_records
     set sent_to_coordination = true, sent_at = now(), updated_at = now()
   where id = p_id and author_id = auth.uid()
     and exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'professor');
  get diagnostics v_count = row_count;
  return json_build_object('ok', v_count > 0);
end $$;
grant execute on function public.active_search_send_coordination(bigint)
  to authenticated;

-- Tempo real dos encaminhamentos, se a publicação existir
-- (o app também atualiza a tela a cada 30s).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime'
                     and schemaname = 'public'
                     and tablename = 'active_search_records') then
      alter publication supabase_realtime
        add table public.active_search_records;
    end if;
  end if;
exception when others then
  null;
end $$;

notify pgrst, 'reload schema';

-- ---------- Reforço: convertido p/ 'protecao' não relê o passado ----------
-- Quem já foi professor e vira Proteção Social não continua lendo
-- observações/acompanhamentos/alertas antigos dele, nem ajustes.
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to anon, authenticated
  using (public.is_school_staff() or public.is_protecao()
         or public.current_guardian_cpf() is not null);
drop policy if exists obs_read on public.observations;
create policy obs_read on public.observations for select to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm());
drop policy if exists follow_read on public.student_followups;
create policy follow_read on public.student_followups for select to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm());
drop policy if exists palert_read on public.pedagogical_alerts;
create policy palert_read on public.pedagogical_alerts for select to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm());
drop policy if exists tc_read on public.teacher_classes;
create policy tc_read on public.teacher_classes for select to authenticated
  using ((profile_id = auth.uid() and public.is_school_staff())
         or public.is_adm());
drop view if exists public.pedagogical_teacher_notices cascade;
create or replace view public.pedagogical_teacher_notices as
select f.id, f.teacher_id, f.date, f.topics, f.signal,
       f.author_name, f.sent_teacher_at, f.teacher_ack_at, f.created_at
from public.pedagogical_followups f
where f.sent_to_teacher
  and (public.is_adm()
       or (f.teacher_id = auth.uid()
           and exists (select 1 from public.profiles p
                        where p.id = auth.uid() and p.role = 'professor')));
grant select on public.pedagogical_teacher_notices to authenticated;
revoke all on public.pedagogical_teacher_notices from anon;

notify pgrst, 'reload schema';
-- ============================================================
-- Acompanhamento do professor + atualização simultânea (realtime)
-- 27/12/2026 — idempotente: pode rodar de novo sem apagar dados.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- ============================================================

-- 1) Acompanhamento: garante todas as colunas que o app usa.
create table if not exists public.student_followups (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  teacher_id uuid,
  teacher_name text not null default '',
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  sent_to_coordination boolean not null default false,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.student_followups
  add column if not exists sent_at timestamptz;
alter table public.student_followups
  add column if not exists sent_to_parent boolean not null default false;
alter table public.student_followups
  add column if not exists sent_parent_at timestamptz;
alter table public.student_followups
  add column if not exists parent_sent_date date;
alter table public.student_followups
  add column if not exists signal text not null default 'azul';
update public.student_followups set signal = 'azul'
 where signal is null or signal not in ('azul','verde','amarela');
do $$ begin
  alter table public.student_followups
    add constraint student_followups_signal_check
    check (signal in ('azul','verde','amarela'));
exception when duplicate_object then null; end $$;
create index if not exists followups_student_idx
  on public.student_followups (student_id);
create index if not exists followups_teacher_idx
  on public.student_followups (teacher_id);
alter table public.student_followups enable row level security;
grant select, insert, update, delete
  on public.student_followups to authenticated;

-- Professor registra para aluno de turma liberada para ele (regular
-- ou especial), mesmo se a tela mandar outra turma/none: o que vale
-- é o vínculo do aluno. Coordenação/ADM registra para qualquer aluno.
-- Responsável continua sem acesso; professor só vê os dele.
drop policy if exists follow_read on public.student_followups;
create policy follow_read on public.student_followups for select to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm());
drop policy if exists follow_insert on public.student_followups;
create policy follow_insert on public.student_followups for insert to authenticated
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and (public.is_adm()
                   or (class_id is not null and public.can_access_class(class_id))
                   or exists (select 1 from public.enrollments e
                               where e.student_id = student_followups.student_id
                                 and public.can_access_class(e.class_id))
                   or exists (select 1 from public.special_class_students sc
                               where sc.student_id = student_followups.student_id
                                 and public.can_access_class(sc.class_id))));
drop policy if exists follow_update on public.student_followups;
create policy follow_update on public.student_followups for update to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm())
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm()));
drop policy if exists follow_delete on public.student_followups;
create policy follow_delete on public.student_followups for delete to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff())
         or public.is_adm());

-- Trava mantida: só coordenação/ADM adiciona/retira do portal dos pais.
create or replace function public.followups_parent_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.sent_to_parent and not public.is_adm() then
      raise exception 'Só a coordenação/ADM adiciona ao portal dos responsáveis. Envie para a coordenação.';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.sent_to_parent is distinct from old.sent_to_parent and not public.is_adm() then
      raise exception 'Só a coordenação/ADM adiciona ou retira do portal dos responsáveis.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists followups_parent_guard_trg on public.student_followups;
create trigger followups_parent_guard_trg
  before insert or update on public.student_followups
  for each row execute function public.followups_parent_guard();
create or replace function public.followups_parent_date()
returns trigger language plpgsql as $$
begin
  if new.sent_to_parent and new.parent_sent_date is null then
    new.parent_sent_date := current_date;
    new.sent_parent_at := coalesce(new.sent_parent_at, now());
  end if;
  return new;
end $$;
drop trigger if exists followups_parent_date_trg on public.student_followups;
create trigger followups_parent_date_trg
  before insert or update on public.student_followups
  for each row execute function public.followups_parent_date();
create unique index if not exists followups_parent_one_day
  on public.student_followups (student_id, parent_sent_date)
  where sent_to_parent and parent_sent_date is not null;

-- 2) Realtime: tabelas principais entram na publicação do Supabase.
-- O app escuta por websocket (RLS continua valendo por usuário) e
-- também atualiza sozinho a cada 12 segundos como reserva.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'student_followups','pedagogical_alerts','attendance','warnings',
      'observations','guardian_events','notices','calendar_events','classes',
      'enrollments','special_class_students','protection_referrals',
      'protection_updates','pedagogical_followups','teacher_notices',
      'teacher_notice_reads','active_search_records','profiles',
      'teacher_classes','units','settings','student_contacts',
      'collective_justifications']
    loop
      if exists (select 1 from information_schema.tables
                  where table_schema = 'public' and table_name = t)
         and not exists (select 1 from pg_publication_tables
                          where pubname = 'supabase_realtime'
                            and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
      if exists (select 1 from information_schema.tables
                  where table_schema = 'public' and table_name = t) then
        execute format('alter table public.%I replica identity full', t);
      end if;
    end loop;
  end if;
exception when others then
  null; -- sem realtime no projeto: o app usa a atualização de 12s
end $$;

notify pgrst, 'reload schema';
-- ============================================================
-- Recados para a turma (professor -> coordenação aprova ->
-- portal dos pais/estudantes daquela turma)
-- Cole no SQL Editor do Supabase e clique Correr. Idempotente.
-- ============================================================

create table if not exists public.class_notices (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes(id) on delete cascade,
  teacher_id uuid references public.profiles(id) on delete set null,
  teacher_name text not null default '',
  teacher_subject text not null default '',
  topics text not null default '',
  body text not null default '',
  status text not null default 'pendente'
    check (status in ('pendente','aprovado','rejeitado')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_by_name text not null default '',
  reviewed_at timestamptz,
  rejection_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.class_notices add column if not exists teacher_subject text not null default '';
alter table public.class_notices add column if not exists reviewed_by_name text not null default '';
alter table public.class_notices add column if not exists rejection_reason text not null default '';
alter table public.class_notices add column if not exists updated_at timestamptz not null default now();
create index if not exists class_notices_class_idx
  on public.class_notices (class_id, status, created_at desc);
create index if not exists class_notices_teacher_idx
  on public.class_notices (teacher_id, created_at desc);
create index if not exists class_notices_status_idx
  on public.class_notices (status, created_at desc);

alter table public.class_notices enable row level security;
grant select, insert, update, delete on public.class_notices to authenticated;

-- Professor lê os dele; coordenação/ADM lê todos. Responsável NÃO lê
-- a tabela (só a view class_notices_parent, aprovados dos filhos).
drop policy if exists class_notices_read on public.class_notices;
create policy class_notices_read on public.class_notices
  for select to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff()) or public.is_adm());

-- Professor cria só para turma liberada para ele e em nome dele;
-- coordenação/ADM pode criar para qualquer turma.
drop policy if exists class_notices_insert on public.class_notices;
create policy class_notices_insert on public.class_notices
  for insert to authenticated
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and public.can_access_class(class_id));

-- Professor edita o dele (a trava abaixo limita a pendente/sem aprovar);
-- coordenação/ADM edita/aprova/rejeita qualquer um.
drop policy if exists class_notices_update on public.class_notices;
create policy class_notices_update on public.class_notices
  for update to authenticated
  using ((teacher_id = auth.uid() and public.is_school_staff()) or public.is_adm())
  with check (public.is_school_staff()
              and (teacher_id = auth.uid() or public.is_adm())
              and public.can_access_class(class_id));

drop policy if exists class_notices_delete on public.class_notices;
create policy class_notices_delete on public.class_notices
  for delete to authenticated
  using ((teacher_id = auth.uid() and status = 'pendente' and public.is_school_staff())
         or public.is_adm());

-- Trava do fluxo: professor nunca aprova/rejeita nem publica direto;
-- só coordenação/ADM muda status/revisão. Professor só edita tópicos/
-- texto do próprio recado enquanto pendente.
create or replace function public.class_notices_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if public.is_adm() then
    if tg_op = 'UPDATE' and new.status is distinct from old.status
       and new.status in ('aprovado','rejeitado') then
      new.reviewed_by := coalesce(new.reviewed_by, auth.uid());
      new.reviewed_at := coalesce(new.reviewed_at, now());
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.teacher_id is distinct from auth.uid() then
      raise exception 'O recado precisa ser enviado em seu nome.';
    end if;
    new.status := 'pendente';
    new.reviewed_by := null;
    new.reviewed_by_name := '';
    new.reviewed_at := null;
    new.rejection_reason := '';
    return new;
  end if;
  -- UPDATE do professor
  if old.teacher_id is distinct from auth.uid() then
    raise exception 'Você só edita os seus recados.';
  end if;
  if old.status <> 'pendente' then
    raise exception 'Este recado já foi analisado pela coordenação e não pode mais ser editado.';
  end if;
  if new.status is distinct from old.status
     or new.class_id is distinct from old.class_id
     or new.teacher_id is distinct from old.teacher_id
     or new.reviewed_by is distinct from old.reviewed_by
     or new.reviewed_at is distinct from old.reviewed_at
     or new.rejection_reason is distinct from old.rejection_reason then
    raise exception 'Só a coordenação/ADM aprova ou rejeita recado para a turma.';
  end if;
  return new;
end $$;
drop trigger if exists class_notices_guard_trg on public.class_notices;
create trigger class_notices_guard_trg
  before insert or update on public.class_notices
  for each row execute function public.class_notices_guard();

-- View do responsável: SÓ aprovados, das turmas dos filhos dele
-- (matrícula regular ou turma especial). Pendente/rejeitado nunca vaza.
drop view if exists public.class_notices_parent cascade;
create or replace view public.class_notices_parent as
select n.id, e.student_id, n.class_id, n.teacher_name, n.teacher_subject,
       n.topics, n.body, n.reviewed_at, n.created_at
from public.class_notices n
join public.enrollments e on e.class_id = n.class_id
where n.status = 'aprovado'
  and public.guardian_owns_student(e.student_id)
union
select n.id, sc.student_id, n.class_id, n.teacher_name, n.teacher_subject,
       n.topics, n.body, n.reviewed_at, n.created_at
from public.class_notices n
join public.special_class_students sc on sc.class_id = n.class_id
where n.status = 'aprovado'
  and public.guardian_owns_student(sc.student_id);
grant select on public.class_notices_parent to anon, authenticated;

-- Realtime (se a publicação existir): aprovação aparece sem recarregar.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime'
                        and schemaname = 'public' and tablename = 'class_notices') then
    alter publication supabase_realtime add table public.class_notices;
  end if;
  alter table public.class_notices replica identity full;
exception when others then
  null; -- sem realtime: o app atualiza sozinho a cada 12s
end $$;

notify pgrst, 'reload schema';
-- ============================================================
-- Permanência Ativa / Busca Ativa Escolar
-- Fotos em anexo no relatório do Conselho Tutelar
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
--
-- Cria:
--   * bucket PRIVADO 'conselho-fotos' (só imagens, até 5 MB)
--   * tabela public.referral_attachments (metadados das fotos)
-- Acesso:
--   * coordenação/ADM (is_adm): anexa, vê e exclui
--   * Proteção Social (is_protecao): SÓ LÊ fotos de casos
--     encaminhados (existe linha em referral_attachments
--     ligada a um protection_referrals)
--   * professor e responsável: nenhum acesso
-- ============================================================

-- ---------- Quem é quem (garante as funções) ----------
create or replace function public.is_adm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','coordenacao'))
$$;
create or replace function public.is_protecao() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'protecao')
$$;
grant execute on function public.is_adm() to authenticated;
grant execute on function public.is_protecao() to authenticated;

-- ---------- Tabela de anexos do encaminhamento ----------
create table if not exists public.referral_attachments (
  id bigint generated always as identity primary key,
  referral_id bigint not null
    references public.protection_referrals(id) on delete cascade,
  student_id bigint references public.students(id) on delete set null,
  storage_path text not null unique,
  file_name text not null default '',
  mime_type text not null default 'image/jpeg',
  size_bytes bigint,
  uploaded_by uuid,
  uploaded_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists referral_attachments_referral_idx
  on public.referral_attachments (referral_id, created_at);
create index if not exists referral_attachments_student_idx
  on public.referral_attachments (student_id, created_at desc);

alter table public.referral_attachments enable row level security;

-- Coordenação/ADM: tudo (anexar, ver, excluir).
drop policy if exists referral_attachments_adm on public.referral_attachments;
create policy referral_attachments_adm
  on public.referral_attachments for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

-- Proteção Social: só lê anexos de casos encaminhados
-- (a linha só existe se o caso foi enviado à rede).
drop policy if exists referral_attachments_protecao_read
  on public.referral_attachments;
create policy referral_attachments_protecao_read
  on public.referral_attachments for select to authenticated
  using (public.is_protecao()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id));

grant select, insert, update, delete
  on public.referral_attachments to authenticated;
revoke all on public.referral_attachments from anon;

-- ---------- Bucket privado das fotos ----------
-- Caminho do arquivo: <referral_id>/<arquivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('conselho-fotos', 'conselho-fotos', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types =
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'];

-- Coordenação/ADM envia foto (upload).
drop policy if exists conselho_fotos_insert_adm on storage.objects;
create policy conselho_fotos_insert_adm on storage.objects
  for insert to authenticated
  with check (bucket_id = 'conselho-fotos' and public.is_adm());

-- Leitura (inclui gerar URL assinada): coordenação/ADM sempre;
-- Proteção Social só se a foto estiver registrada num caso
-- encaminhado (referral_attachments.storage_path = name).
drop policy if exists conselho_fotos_read on storage.objects;
create policy conselho_fotos_read on storage.objects
  for select to authenticated
  using (bucket_id = 'conselho-fotos'
         and (public.is_adm()
              or (public.is_protecao()
                  and exists (select 1
                              from public.referral_attachments a
                              join public.protection_referrals r
                                on r.id = a.referral_id
                              where a.storage_path = name))));

-- Só coordenação/ADM exclui foto do bucket.
drop policy if exists conselho_fotos_delete_adm on storage.objects;
create policy conselho_fotos_delete_adm on storage.objects
  for delete to authenticated
  using (bucket_id = 'conselho-fotos' and public.is_adm());

-- Realtime (se a publicação existir): foto nova aparece sem recarregar.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime'
                        and schemaname = 'public'
                        and tablename = 'referral_attachments') then
    alter publication supabase_realtime add table public.referral_attachments;
  end if;
exception when others then
  null; -- sem realtime: o app atualiza sozinho
end $$;

notify pgrst, 'reload schema';
-- ============================================================
-- Permanência Ativa / Busca Ativa Escolar — SECRETARIA +
-- editar/excluir relatório do Conselho com auditoria
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
-- NENHUMA senha é gravada aqui (1º acesso: e-mail + 123456).
--
-- SECRETARIA (convite por coordenação/ADM, e-mail + 123456):
--   PODE: incluir/tirar alunos (matrícula, importar, editar
--   cadastro e contatos, transferir/remover da turma), ler
--   turmas/chamada/advertências, justificativas e atestados
--   (conferir original), gerar relatório do Conselho, enviar
--   à Rede de Proteção, anexar fotos, ver/registrar retornos
--   e EDITAR relatório já enviado (com auditoria).
--   NÃO PODE: excluir relatório do Conselho (só coordenação/
--   ADM), aprovar recado, decidir portal dos pais/Conselho
--   (include_conselho/sent_to_parent), ver acompanhamento
--   pedagógico interno, observações orais de professores nem
--   busca ativa restrita, convidar/mudar papéis.
-- EDITAR/EXCLUIR relatório enviado: exclusão é LÓGICA
--   (deleted_at): some da Rede e do portal da Proteção
--   Social, coordenação/ADM vê o histórico e pode restaurar.
--   Toda edição/exclusão/restauração/status grava em
--   protection_referral_audit (quem, quando, o que mudou,
--   texto anterior) por trigger — mesmo fora do app.
-- ============================================================

-- ---------- Papel 'secretaria' nos cadastros ----------
do $$
declare c record;
begin
  for c in
    select conname, conrelid::regclass as tbl
      from pg_constraint
     where conrelid in ('public.profiles'::regclass,
                        'public.invited_users'::regclass)
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%role%'
       and pg_get_constraintdef(oid) ilike '%professor%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel'));
alter table public.invited_users
  add constraint invited_users_role_check
  check (role in ('adm','coordenacao','professor','secretaria','protecao','responsavel'));

-- ---------- Quem é quem ----------
create or replace function public.is_adm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role in ('adm','coordenacao'))
$$;
create or replace function public.is_secretaria() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'secretaria')
$$;
-- Cadastro/gestão documental: coordenação, ADM ou secretaria.
create or replace function public.is_coord_adm_secretaria() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','coordenacao','secretaria'))
$$;
create or replace function public.is_school_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','coordenacao','professor','secretaria'))
$$;
grant execute on function public.is_adm() to authenticated;
grant execute on function public.is_secretaria() to authenticated;
grant execute on function public.is_coord_adm_secretaria() to authenticated;
grant execute on function public.is_school_staff() to authenticated;

-- Convite: coordenação/ADM convida professor, Proteção Social
-- e SECRETARIA; só o ADM convida coordenação/ADM.
drop policy if exists invited_read on public.invited_users;
create policy invited_read on public.invited_users for select to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao','secretaria')));
drop policy if exists invited_write on public.invited_users;
create policy invited_write on public.invited_users for all to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao','secretaria')))
  with check (public.is_super_adm()
         or (public.is_adm() and role in ('professor','protecao','secretaria')));

-- ---------- Secretaria: cadastro de alunos/turmas ----------
-- Políticas ADICIONAIS (RLS soma com OR): não abrem nada para
-- professor/responsável/proteção além do que já tinham.
drop policy if exists classes_secretaria_read on public.classes;
create policy classes_secretaria_read on public.classes
  for select to authenticated using (public.is_secretaria());
drop policy if exists students_secretaria on public.students;
create policy students_secretaria on public.students
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
drop policy if exists enroll_secretaria on public.enrollments;
create policy enroll_secretaria on public.enrollments
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
drop policy if exists scs_secretaria on public.special_class_students;
create policy scs_secretaria on public.special_class_students
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
-- Chamada: secretaria lê e corrige (justificativa/documento).
drop policy if exists att_secretaria on public.attendance;
create policy att_secretaria on public.attendance
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
-- Advertências: só leitura (quem registra/edita é professor/
-- coordenação).
drop policy if exists warn_secretaria_read on public.warnings;
create policy warn_secretaria_read on public.warnings
  for select to authenticated using (public.is_secretaria());
-- Justificativas/atestados do portal: ler e conferir original.
drop policy if exists gevent_secretaria_read on public.guardian_events;
create policy gevent_secretaria_read on public.guardian_events
  for select to authenticated using (public.is_secretaria());
drop policy if exists gevent_secretaria_update on public.guardian_events;
create policy gevent_secretaria_update on public.guardian_events
  for update to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
-- Contatos adicionais: editar contatos é função da secretaria.
drop policy if exists student_contacts_secretaria on public.student_contacts;
create policy student_contacts_secretaria on public.student_contacts
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());
-- Acessos dos pais e justificativa coletiva (documental).
drop policy if exists gaccess_secretaria_read on public.guardian_access_log;
create policy gaccess_secretaria_read on public.guardian_access_log
  for select to authenticated using (public.is_secretaria());
drop policy if exists collective_just_secretaria on public.collective_justifications;
create policy collective_just_secretaria on public.collective_justifications
  for all to authenticated
  using (public.is_secretaria()) with check (public.is_secretaria());

-- Secretaria NÃO registra observação/acompanhamento/alerta
-- pedagógico como se fosse professor (is_school_staff agora
-- inclui secretaria; aqui exigimos professor ou coordenação).
drop policy if exists obs_insert on public.observations;
create policy obs_insert on public.observations for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and not public.is_secretaria()
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists follow_insert on public.student_followups;
create policy follow_insert on public.student_followups for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and not public.is_secretaria()
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists palert_insert on public.pedagogical_alerts;
create policy palert_insert on public.pedagogical_alerts for insert to authenticated
  with check ((teacher_id = auth.uid() or public.is_adm())
              and not public.is_secretaria()
              and (class_id is null or public.can_access_class(class_id)));

-- ---------- Relatório enviado: editar/excluir + auditoria ----------
alter table public.protection_referrals
  add column if not exists deleted_at timestamptz;
alter table public.protection_referrals
  add column if not exists deleted_by_name text not null default '';
alter table public.protection_referrals
  add column if not exists edited_at timestamptz;
alter table public.protection_referrals
  add column if not exists edited_by_name text not null default '';

create table if not exists public.protection_referral_audit (
  id bigint generated always as identity primary key,
  referral_id bigint not null
    references public.protection_referrals(id) on delete cascade,
  action text not null, -- editou | excluiu | restaurou | status | criou
  actor_id uuid,
  actor_name text not null default '',
  details text not null default '',
  previous_report_text text,
  created_at timestamptz not null default now()
);
create index if not exists protection_referral_audit_ref_idx
  on public.protection_referral_audit (referral_id, created_at desc);
alter table public.protection_referral_audit enable row level security;
-- Histórico: SÓ coordenação/ADM lê. Ninguém escreve direto:
-- quem grava é o trigger (security definer).
drop policy if exists protection_audit_read on public.protection_referral_audit;
create policy protection_audit_read on public.protection_referral_audit
  for select to authenticated using (public.is_adm());
grant select on public.protection_referral_audit to authenticated;
revoke all on public.protection_referral_audit from anon;

create or replace function public.protection_referral_audit_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor text;
  v_action text;
  v_details text := '';
begin
  select coalesce(nullif(name,''), email, 'escola') into v_actor
    from public.profiles where id = auth.uid();
  v_actor := coalesce(v_actor, 'sistema');
  if tg_op = 'INSERT' then
    insert into public.protection_referral_audit
      (referral_id, action, actor_id, actor_name, details)
    values (new.id, 'criou', auth.uid(), v_actor,
            'Relatório enviado à Rede de Proteção.');
    return new;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    v_action := 'excluiu';
    v_details := 'Relatório excluído (lógico): saiu da Rede e do portal da Proteção Social.';
  elsif old.deleted_at is not null and new.deleted_at is null then
    v_action := 'restaurou';
    v_details := 'Relatório restaurado para a Rede de Proteção.';
  elsif new.report_text is distinct from old.report_text
     or new.period_from is distinct from old.period_from
     or new.period_to is distinct from old.period_to
     or new.absences_count is distinct from old.absences_count
     or new.justified_count is distinct from old.justified_count
     or new.unjustified_count is distinct from old.unjustified_count
     or new.warnings_count is distinct from old.warnings_count then
    v_action := 'editou';
    v_details := 'Editou o relatório já enviado'
      || case when new.report_text is distinct from old.report_text
              then ' (texto alterado; anterior guardado nesta auditoria)' else '' end
      || case when new.period_from is distinct from old.period_from
                or new.period_to is distinct from old.period_to
              then ' (período ' || coalesce(old.period_from::text,'—') || ' a '
                   || coalesce(old.period_to::text,'—') || ' → '
                   || coalesce(new.period_from::text,'—') || ' a '
                   || coalesce(new.period_to::text,'—') || ')' else '' end || '.';
  elsif new.status is distinct from old.status then
    v_action := 'status';
    v_details := 'Status: ' || old.status || ' → ' || new.status || '.';
  else
    return new; -- nada relevante mudou
  end if;
  insert into public.protection_referral_audit
    (referral_id, action, actor_id, actor_name, details, previous_report_text)
  values (new.id, v_action, auth.uid(), v_actor, v_details,
          case when v_action in ('editou','excluiu') then old.report_text end);
  return new;
end $$;
drop trigger if exists protection_referral_audit_ins on public.protection_referrals;
create trigger protection_referral_audit_ins
  after insert on public.protection_referrals
  for each row execute function public.protection_referral_audit_trg();
drop trigger if exists protection_referral_audit_upd on public.protection_referrals;
create trigger protection_referral_audit_upd
  after update on public.protection_referrals
  for each row execute function public.protection_referral_audit_trg();

-- Trava de papéis no encaminhamento:
--  * Proteção Social: só status, e nunca em excluído.
--  * Secretaria: gera/edita/anexa/retorno, mas NÃO exclui
--    nem restaura, não troca o aluno do relatório.
--  * Excluir de verdade (DELETE): só coordenação/ADM via
--    policy protection_referrals_adm; o app usa exclusão lógica.
create or replace function public.protection_referrals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_protecao() and not public.is_adm() then
    if old.deleted_at is not null then
      raise exception 'Este encaminhamento foi excluído pela escola.';
    end if;
    if new.student_id is distinct from old.student_id
       or new.class_id is distinct from old.class_id
       or new.year is distinct from old.year
       or new.report_text is distinct from old.report_text
       or new.period_from is distinct from old.period_from
       or new.period_to is distinct from old.period_to
       or new.absences_count is distinct from old.absences_count
       or new.justified_count is distinct from old.justified_count
       or new.unjustified_count is distinct from old.unjustified_count
       or new.warnings_count is distinct from old.warnings_count
       or new.created_by is distinct from old.created_by
       or new.created_by_name is distinct from old.created_by_name
       or new.created_at is distinct from old.created_at
       or new.deleted_at is distinct from old.deleted_at then
      raise exception 'A Proteção Social só atualiza o status do encaminhamento.';
    end if;
  end if;
  if public.is_secretaria() and not public.is_adm() then
    if new.deleted_at is distinct from old.deleted_at
       or new.deleted_by_name is distinct from old.deleted_by_name then
      raise exception 'Excluir/restaurar relatório do Conselho é só coordenação/ADM.';
    end if;
    if new.student_id is distinct from old.student_id then
      raise exception 'A secretaria não troca o aluno do relatório enviado.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists protection_referrals_guard_trg
  on public.protection_referrals;
create trigger protection_referrals_guard_trg
  before update on public.protection_referrals
  for each row execute function public.protection_referrals_guard();

-- Secretaria na Rede de Proteção: lê (inclusive excluídos? não:
-- excluído some também para ela; histórico é da coordenação),
-- envia novo, edita e registra retorno. Sem DELETE.
drop policy if exists protection_referrals_secretaria_read
  on public.protection_referrals;
create policy protection_referrals_secretaria_read
  on public.protection_referrals for select to authenticated
  using (public.is_secretaria() and deleted_at is null);
drop policy if exists protection_referrals_secretaria_insert
  on public.protection_referrals;
create policy protection_referrals_secretaria_insert
  on public.protection_referrals for insert to authenticated
  with check (public.is_secretaria() and deleted_at is null);
drop policy if exists protection_referrals_secretaria_update
  on public.protection_referrals;
create policy protection_referrals_secretaria_update
  on public.protection_referrals for update to authenticated
  using (public.is_secretaria() and deleted_at is null)
  with check (public.is_secretaria());
drop policy if exists protection_updates_secretaria_read
  on public.protection_updates;
create policy protection_updates_secretaria_read
  on public.protection_updates for select to authenticated
  using (public.is_secretaria()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));
drop policy if exists protection_updates_secretaria_insert
  on public.protection_updates;
create policy protection_updates_secretaria_insert
  on public.protection_updates for insert to authenticated
  with check (public.is_secretaria() and author_id = auth.uid()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));

-- Excluído some do portal da Proteção Social (leitura/retorno).
drop policy if exists protection_referrals_protecao_read
  on public.protection_referrals;
create policy protection_referrals_protecao_read
  on public.protection_referrals for select to authenticated
  using (public.is_protecao() and deleted_at is null);
drop policy if exists protection_referrals_protecao_update
  on public.protection_referrals;
create policy protection_referrals_protecao_update
  on public.protection_referrals for update to authenticated
  using (public.is_protecao() and deleted_at is null)
  with check (public.is_protecao());
drop policy if exists protection_updates_protecao_read
  on public.protection_updates;
create policy protection_updates_protecao_read
  on public.protection_updates for select to authenticated
  using (public.is_protecao()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));
drop policy if exists protection_updates_protecao_insert
  on public.protection_updates;
create policy protection_updates_protecao_insert
  on public.protection_updates for insert to authenticated
  with check (public.is_protecao() and author_id = auth.uid()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));

-- Views da rede: excluído não aparece; secretaria também lê
-- os casos (nome/turma/presente hoje) para acompanhar.
drop view if exists public.protection_case_students cascade;
create or replace view public.protection_case_students as
select distinct s.id as student_id, s.name as student_name,
       s.enrollment, c.id as class_id, c.name as class_name,
       c.grade, c.shift, c.year
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
where r.deleted_at is null
  and (public.is_coord_adm_secretaria() or public.is_protecao());
grant select on public.protection_case_students to authenticated;
revoke all on public.protection_case_students from anon;

drop view if exists public.protection_present_today cascade;
create or replace view public.protection_present_today as
select distinct r.id as referral_id, r.student_id,
       s.name as student_name, r.class_id,
       c.name as class_name, a.date as present_date,
       r.status as referral_status
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
join public.attendance a
  on a.student_id = r.student_id
 and a.status = 'presente'
 and a.date = (now() at time zone 'America/Sao_Paulo')::date
where r.deleted_at is null
  and (public.is_coord_adm_secretaria() or public.is_protecao())
  and r.status not in ('resolvido','arquivado');
grant select on public.protection_present_today to authenticated;
revoke all on public.protection_present_today from anon;

-- ---------- Fotos do Conselho: secretaria anexa/lê ----------
drop policy if exists referral_attachments_secretaria
  on public.referral_attachments;
create policy referral_attachments_secretaria
  on public.referral_attachments for select to authenticated
  using (public.is_secretaria()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));
drop policy if exists referral_attachments_secretaria_insert
  on public.referral_attachments;
create policy referral_attachments_secretaria_insert
  on public.referral_attachments for insert to authenticated
  with check (public.is_secretaria()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));
-- Proteção Social não lê foto de relatório excluído.
drop policy if exists referral_attachments_protecao_read
  on public.referral_attachments;
create policy referral_attachments_protecao_read
  on public.referral_attachments for select to authenticated
  using (public.is_protecao()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null));
-- Bucket: secretaria envia e lê; excluir foto continua só
-- coordenação/ADM (conselho_fotos_delete_adm).
drop policy if exists conselho_fotos_insert_secretaria on storage.objects;
create policy conselho_fotos_insert_secretaria on storage.objects
  for insert to authenticated
  with check (bucket_id = 'conselho-fotos' and public.is_secretaria());
drop policy if exists conselho_fotos_read on storage.objects;
create policy conselho_fotos_read on storage.objects
  for select to authenticated
  using (bucket_id = 'conselho-fotos'
         and (public.is_coord_adm_secretaria()
              or (public.is_protecao()
                  and exists (select 1
                              from public.referral_attachments a
                              join public.protection_referrals r
                                on r.id = a.referral_id
                              where a.storage_path = name
                                and r.deleted_at is null))));

notify pgrst, 'reload schema';


-- ============================================================
-- Permanência Ativa / Busca Ativa Escolar
-- Fluxo coordenação -> secretaria -> Conselho Tutelar/Rede
-- + ciência LGPD, log de acessos e CPF do responsável
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
--
-- Fluxo: professor faz chamada -> coordenação vê alertas/busca
-- ativa, cria o relatório do Conselho e clica ENCAMINHAR PARA
-- SECRETARIA -> secretaria vê o aviso sinalizado, abre (fica
-- registrado o CIENTE: quem/quando), anexa fotos/documentos
-- (PDF também) e marca ENVIADO ao Conselho/Rede -> só então a
-- Proteção Social enxerga o caso. Coordenação acompanha a fila.
-- Status do fluxo (flow_status): criado_coordenacao,
-- encaminhado_secretaria, ciente_secretaria, aguardando_anexos,
-- pronto_envio, enviado_conselho, retorno.
-- ============================================================

-- ---------- Colunas do fluxo na secretaria ----------
alter table public.protection_referrals
  add column if not exists flow_status text not null default 'enviado_conselho';
alter table public.protection_referrals
  add column if not exists forwarded_secretaria_at timestamptz;
alter table public.protection_referrals
  add column if not exists forwarded_by_name text not null default '';
alter table public.protection_referrals
  add column if not exists secretaria_ack_at timestamptz;
alter table public.protection_referrals
  add column if not exists secretaria_ack_by uuid;
alter table public.protection_referrals
  add column if not exists secretaria_ack_by_name text not null default '';
alter table public.protection_referrals
  add column if not exists sent_conselho_at timestamptz;
alter table public.protection_referrals
  add column if not exists sent_conselho_by_name text not null default '';
-- Encaminhamentos antigos já estavam na Rede: ficam como enviados
-- (ou retorno, se o Conselho já respondeu).
update public.protection_referrals
   set flow_status = case when status in ('recebido','em_acompanhamento','visita','resolvido','arquivado')
                          then 'retorno' else 'enviado_conselho' end,
       sent_conselho_at = coalesce(sent_conselho_at, created_at)
 where flow_status = 'enviado_conselho' and sent_conselho_at is null;

-- ---------- Auditoria: registra cada etapa do fluxo ----------
create or replace function public.protection_referral_audit_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor text;
  v_action text;
  v_details text := '';
begin
  select coalesce(nullif(name,''), email, 'escola') into v_actor
    from public.profiles where id = auth.uid();
  v_actor := coalesce(v_actor, 'sistema');
  if tg_op = 'INSERT' then
    insert into public.protection_referral_audit
      (referral_id, action, actor_id, actor_name, details)
    values (new.id,
            case when new.flow_status = 'encaminhado_secretaria'
                 then 'encaminhado_secretaria' else 'criou' end,
            auth.uid(), v_actor,
            case when new.flow_status = 'encaminhado_secretaria'
                 then 'Coordenação criou o relatório e encaminhou para a secretaria anexar fotos/documentos e enviar ao Conselho Tutelar.'
                 else 'Relatório enviado à Rede de Proteção.' end);
    return new;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    v_action := 'excluiu';
    v_details := 'Relatório excluído (lógico): saiu da Rede e do portal da Proteção Social.';
  elsif old.deleted_at is not null and new.deleted_at is null then
    v_action := 'restaurou';
    v_details := 'Relatório restaurado para a Rede de Proteção.';
  elsif new.flow_status is distinct from old.flow_status then
    v_action := new.flow_status;
    v_details := 'Fluxo: ' || old.flow_status || ' → ' || new.flow_status || '.'
      || case when new.flow_status = 'ciente_secretaria'
              then ' Secretaria abriu o encaminhamento: ciente registrado (' || v_actor || ').'
              when new.flow_status = 'aguardando_anexos'
              then ' Secretaria sinalizou que faltam fotos/documentos.'
              when new.flow_status = 'pronto_envio'
              then ' Secretaria marcou pronto para enviar ao Conselho Tutelar.'
              when new.flow_status = 'enviado_conselho'
              then ' Secretaria enviou ao Conselho Tutelar/Rede de Proteção.'
              when new.flow_status = 'retorno'
              then ' Houve retorno do Conselho Tutelar/Rede.'
              else '' end;
  elsif new.secretaria_ack_at is distinct from old.secretaria_ack_at
     and new.secretaria_ack_at is not null then
    v_action := 'ciente_secretaria';
    v_details := 'Secretaria abriu o encaminhamento: ciente registrado (' || v_actor || ').';
  elsif new.report_text is distinct from old.report_text
     or new.period_from is distinct from old.period_from
     or new.period_to is distinct from old.period_to
     or new.absences_count is distinct from old.absences_count
     or new.justified_count is distinct from old.justified_count
     or new.unjustified_count is distinct from old.unjustified_count
     or new.warnings_count is distinct from old.warnings_count then
    v_action := 'editou';
    v_details := 'Editou o relatório já enviado'
      || case when new.report_text is distinct from old.report_text
              then ' (texto alterado; anterior guardado nesta auditoria)' else '' end
      || case when new.period_from is distinct from old.period_from
                or new.period_to is distinct from old.period_to
              then ' (período ' || coalesce(old.period_from::text,'—') || ' a '
                   || coalesce(old.period_to::text,'—') || ' → '
                   || coalesce(new.period_from::text,'—') || ' a '
                   || coalesce(new.period_to::text,'—') || ')' else '' end || '.';
  elsif new.status is distinct from old.status then
    v_action := 'status';
    v_details := 'Status: ' || old.status || ' → ' || new.status || '.';
  else
    return new;
  end if;
  insert into public.protection_referral_audit
    (referral_id, action, actor_id, actor_name, details, previous_report_text)
  values (new.id, v_action, auth.uid(), v_actor, v_details,
          case when v_action in ('editou','excluiu') then old.report_text end);
  return new;
end $$;
drop trigger if exists protection_referral_audit_ins on public.protection_referrals;
create trigger protection_referral_audit_ins
  after insert on public.protection_referrals
  for each row execute function public.protection_referral_audit_trg();
drop trigger if exists protection_referral_audit_upd on public.protection_referrals;
create trigger protection_referral_audit_upd
  after update on public.protection_referrals
  for each row execute function public.protection_referral_audit_trg();
-- Secretaria também lê a auditoria da fila dela (quem fez cada etapa).
drop policy if exists protection_audit_secretaria_read on public.protection_referral_audit;
create policy protection_audit_secretaria_read on public.protection_referral_audit
  for select to authenticated using (public.is_secretaria());

-- ---------- Proteção Social só vê o que já foi ENVIADO ----------
drop policy if exists protection_referrals_protecao_read on public.protection_referrals;
create policy protection_referrals_protecao_read
  on public.protection_referrals for select to authenticated
  using (public.is_protecao() and deleted_at is null
         and flow_status in ('enviado_conselho','retorno'));
drop policy if exists protection_referrals_protecao_update on public.protection_referrals;
create policy protection_referrals_protecao_update
  on public.protection_referrals for update to authenticated
  using (public.is_protecao() and deleted_at is null
         and flow_status in ('enviado_conselho','retorno'))
  with check (public.is_protecao());
drop policy if exists protection_updates_protecao_read on public.protection_updates;
create policy protection_updates_protecao_read
  on public.protection_updates for select to authenticated
  using (public.is_protecao()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null
                       and r.flow_status in ('enviado_conselho','retorno')));
drop policy if exists protection_updates_protecao_insert on public.protection_updates;
create policy protection_updates_protecao_insert
  on public.protection_updates for insert to authenticated
  with check (public.is_protecao() and author_id = auth.uid()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null
                       and r.flow_status in ('enviado_conselho','retorno')));
drop policy if exists referral_attachments_protecao_read on public.referral_attachments;
create policy referral_attachments_protecao_read
  on public.referral_attachments for select to authenticated
  using (public.is_protecao()
         and exists (select 1 from public.protection_referrals r
                     where r.id = referral_id and r.deleted_at is null
                       and r.flow_status in ('enviado_conselho','retorno')));
-- Bucket: PDF também (documento do caso), até 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('conselho-fotos', 'conselho-fotos', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880,
      allowed_mime_types =
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'];
drop policy if exists conselho_fotos_read on storage.objects;
create policy conselho_fotos_read on storage.objects
  for select to authenticated
  using (bucket_id = 'conselho-fotos'
         and (public.is_coord_adm_secretaria()
              or (public.is_protecao()
                  and exists (select 1
                              from public.referral_attachments a
                              join public.protection_referrals r
                                on r.id = a.referral_id
                              where a.storage_path = name
                                and r.deleted_at is null
                                and r.flow_status in ('enviado_conselho','retorno')))));

-- Views da rede: caso ainda na secretaria não aparece p/ Proteção.
drop view if exists public.protection_case_students cascade;
create or replace view public.protection_case_students as
select distinct s.id as student_id, s.name as student_name,
       s.enrollment, c.id as class_id, c.name as class_name,
       c.grade, c.shift, c.year
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
where r.deleted_at is null
  and (public.is_coord_adm_secretaria()
       or (public.is_protecao()
           and r.flow_status in ('enviado_conselho','retorno')));
grant select on public.protection_case_students to authenticated;
revoke all on public.protection_case_students from anon;

drop view if exists public.protection_present_today cascade;
create or replace view public.protection_present_today as
select distinct r.id as referral_id, r.student_id,
       s.name as student_name, r.class_id,
       c.name as class_name, a.date as present_date,
       r.status as referral_status
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
join public.attendance a
  on a.student_id = r.student_id
 and a.status = 'presente'
 and a.date = (now() at time zone 'America/Sao_Paulo')::date
where r.deleted_at is null
  and (public.is_coord_adm_secretaria()
       or (public.is_protecao()
           and r.flow_status in ('enviado_conselho','retorno')))
  and r.status not in ('resolvido','arquivado');
grant select on public.protection_present_today to authenticated;
revoke all on public.protection_present_today from anon;

-- ---------- Ciência LGPD + log de acessos ----------
create table if not exists public.lgpd_acknowledgements (
  id bigint generated always as identity primary key,
  profile_id uuid not null,
  email text not null default '',
  name text not null default '',
  role text not null default '',
  text_version text not null,
  acknowledged_at timestamptz not null default now(),
  unique (profile_id, text_version)
);
create table if not exists public.access_log (
  id bigint generated always as identity primary key,
  profile_id uuid not null,
  email text not null default '',
  name text not null default '',
  role text not null default '',
  event text not null default 'login', -- login | lgpd_ciencia
  text_version text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists access_log_profile_idx
  on public.access_log (profile_id, created_at desc);
alter table public.lgpd_acknowledgements enable row level security;
alter table public.access_log enable row level security;
-- Usuário registra o próprio; só coordenação/ADM lê os logs de todos
-- (o próprio usuário lê a própria ciência para não pedir de novo).
drop policy if exists lgpd_own_insert on public.lgpd_acknowledgements;
create policy lgpd_own_insert on public.lgpd_acknowledgements
  for insert to authenticated with check (profile_id = auth.uid());
drop policy if exists lgpd_read on public.lgpd_acknowledgements;
create policy lgpd_read on public.lgpd_acknowledgements
  for select to authenticated
  using (profile_id = auth.uid() or public.is_adm());
drop policy if exists access_log_own_insert on public.access_log;
create policy access_log_own_insert on public.access_log
  for insert to authenticated with check (profile_id = auth.uid());
drop policy if exists access_log_read on public.access_log;
create policy access_log_read on public.access_log
  for select to authenticated
  using (profile_id = auth.uid() or public.is_adm());
grant select, insert on public.lgpd_acknowledgements, public.access_log to authenticated;
revoke all on public.lgpd_acknowledgements, public.access_log from anon;

-- Registra login e, se p_ack, a ciência LGPD (uma vez por versão).
create or replace function public.register_access_lgpd(
  p_text_version text, p_ack boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_p public.profiles%rowtype;
  v_acked boolean;
begin
  select * into v_p from public.profiles where id = auth.uid();
  if not found then return jsonb_build_object('ok', false); end if;
  insert into public.access_log (profile_id, email, name, role, event, text_version)
  values (v_p.id, coalesce(v_p.email,''), coalesce(v_p.name,''),
          coalesce(v_p.role,''), 'login', coalesce(p_text_version,''));
  if coalesce(p_ack, false) then
    insert into public.lgpd_acknowledgements
      (profile_id, email, name, role, text_version)
    values (v_p.id, coalesce(v_p.email,''), coalesce(v_p.name,''),
            coalesce(v_p.role,''), p_text_version)
    on conflict (profile_id, text_version) do nothing;
    insert into public.access_log (profile_id, email, name, role, event, text_version)
    values (v_p.id, coalesce(v_p.email,''), coalesce(v_p.name,''),
            coalesce(v_p.role,''), 'lgpd_ciencia', p_text_version);
  end if;
  select exists (select 1 from public.lgpd_acknowledgements
                 where profile_id = v_p.id and text_version = p_text_version)
    into v_acked;
  return jsonb_build_object('ok', true, 'lgpd_ack', v_acked);
end $$;
grant execute on function public.register_access_lgpd(text, boolean) to authenticated;

-- ---------- CPF do responsável: normaliza e valida ----------
-- CPF válido na listagem = acesso automático ao portal dos pais
-- (login CPF + senha inicial 123456, sem autorização da coordenação).
create or replace function public.cpf_valido(p_cpf text)
returns boolean language plpgsql immutable as $$
declare
  d text := regexp_replace(coalesce(p_cpf,''), '\D', '', 'g');
  s int; i int; r int;
begin
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then return false; end if;
  s := 0;
  for i in 1..9 loop s := s + substr(d,i,1)::int * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(d,10,1)::int then return false; end if;
  s := 0;
  for i in 1..10 loop s := s + substr(d,i,1)::int * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = substr(d,11,1)::int;
end $$;
create or replace function public.students_cpf_normalize_trg()
returns trigger language plpgsql as $$
begin
  new.guardian_cpf := regexp_replace(coalesce(new.guardian_cpf,''), '\D', '', 'g');
  new.cpf := regexp_replace(coalesce(new.cpf,''), '\D', '', 'g');
  if new.guardian_cpf <> '' and not public.cpf_valido(new.guardian_cpf) then
    raise exception 'CPF do responsável inválido: confira os números. Com CPF válido, o acesso ao portal dos pais é automático (senha inicial 123456).';
  end if;
  return new;
end $$;
drop trigger if exists students_cpf_normalize on public.students;
create trigger students_cpf_normalize
  before insert or update of guardian_cpf, cpf on public.students
  for each row execute function public.students_cpf_normalize_trg();
-- Normaliza os já cadastrados (sem apagar: inválido antigo fica como está
-- até a escola corrigir; o trigger só barra gravação nova inválida).
update public.students
   set guardian_cpf = regexp_replace(coalesce(guardian_cpf,''), '\D', '', 'g')
 where guardian_cpf ~ '\D' and public.cpf_valido(guardian_cpf);

notify pgrst, 'reload schema';
-- ============================================================
-- Busca Ativa Escolar — Coordenador faz (quase) tudo
-- Complemento de Lil (27/12/2026): encaminhamento para a
-- secretaria é OPCIONAL (coordenação pode enviar direto ao
-- Conselho/Rede de Proteção). Coordenador pode fazer tudo no
-- dia a dia, quase tudo — só NÃO pode excluir, desativar,
-- rebaixar ou alterar o ADM, nem virar ADM. Só o ADM cria
-- ou remove outro ADM.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- Idempotente: pode rodar de novo sem apagar dados.
-- ============================================================

-- ---------- Convites: coordenação convida todo mundo, menos ADM ----------
-- (professor, secretaria, Proteção Social e outra coordenação)
drop policy if exists invited_read on public.invited_users;
create policy invited_read on public.invited_users for select to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role <> 'adm'));
drop policy if exists invited_write on public.invited_users;
create policy invited_write on public.invited_users for all to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and role <> 'adm'))
  with check (public.is_super_adm()
         or (public.is_adm() and role <> 'adm'));

-- Trava extra nos convites: coordenação não cria/altera/exclui
-- convite de ADM, nem transforma convite em ADM.
create or replace function public.invited_users_adm_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_super_adm() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.role = 'adm' then
      raise exception 'Só o ADM exclui convite de ADM.';
    end if;
    return old;
  end if;
  if new.role = 'adm' then
    raise exception 'Só o ADM convida outro ADM. A coordenação convida professor, secretaria, Proteção Social e coordenação.';
  end if;
  if tg_op = 'UPDATE' and old.role = 'adm' then
    raise exception 'Só o ADM altera convite de ADM.';
  end if;
  return new;
end $$;
drop trigger if exists invited_users_adm_guard_trg on public.invited_users;
create trigger invited_users_adm_guard_trg
  before insert or update or delete on public.invited_users
  for each row execute function public.invited_users_adm_guard();

-- ---------- Perfis: coordenação gerencia quem não é ADM ----------
-- Mudar papel (entre professor/secretaria/proteção/coordenação),
-- unidade, nome, disciplina e marcar redefinição de senha.
drop policy if exists profiles_coord_manage on public.profiles;
create policy profiles_coord_manage on public.profiles
  for update to authenticated
  using (public.is_adm() and role <> 'adm')
  with check (public.is_adm() and role <> 'adm');
-- Excluir perfil: coordenação exclui quem não é ADM (e nunca a si mesma).
drop policy if exists profiles_coord_delete on public.profiles;
create policy profiles_coord_delete on public.profiles
  for delete to authenticated
  using (public.is_adm() and role <> 'adm' and id <> auth.uid());
grant select, update, delete on public.profiles to authenticated;

-- Turmas liberadas: coordenação ajusta de qualquer usuário não-ADM.
drop policy if exists tc_adm on public.teacher_classes;
create policy tc_adm on public.teacher_classes for all to authenticated
  using (public.is_super_adm()
         or (public.is_adm() and exists (select 1 from public.profiles p
                                         where p.id = teacher_classes.profile_id
                                           and p.role <> 'adm')))
  with check (public.is_super_adm()
         or (public.is_adm() and exists (select 1 from public.profiles p
                                         where p.id = teacher_classes.profile_id
                                           and p.role <> 'adm')));

-- ---------- Unidades: coordenação cria/edita/desativa e troca ----------
drop policy if exists units_adm on public.units;
create policy units_adm on public.units for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

-- ---------- Trava do ADM (vale mesmo fora da tela) ----------
-- Coordenação (e qualquer não-ADM):
--  * não altera perfil de ADM (papel, unidade, nome, senha...);
--  * não exclui perfil de ADM;
--  * não promove ninguém (nem a si mesma) a ADM;
--  * não muda o próprio papel.
-- Exceções legítimas: SQL Editor/service (auth.uid() nulo),
-- o próprio ADM, e o resgate de convite pelo convidado
-- (claim_invite: convite casa e-mail + novo papel; nunca
-- rebaixa um ADM existente).
create or replace function public.profiles_adm_protect_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_claim boolean := false;
begin
  if auth.uid() is null or public.is_super_adm() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.role = 'adm' then
      raise exception 'Só o ADM exclui ou desativa outro ADM. A coordenação faz todo o resto.';
    end if;
    if old.id = auth.uid() then
      raise exception 'Você não pode excluir o próprio acesso.';
    end if;
    return old;
  end if;
  -- Resgate de convite pelo próprio convidado.
  v_claim := auth.uid() = new.id
    and exists (select 1 from public.invited_users i
                 where lower(i.email) = lower(new.email)
                   and i.role = new.role);
  if tg_op = 'INSERT' then
    if new.role = 'adm' and not v_claim then
      raise exception 'Só o ADM cria outro ADM.';
    end if;
    return new;
  end if;
  -- UPDATE
  if old.role = 'adm' then
    raise exception 'Só o ADM altera o perfil de um ADM (papel, unidade, nome ou senha).';
  end if;
  if new.role = 'adm' and not v_claim then
    raise exception 'Só o ADM promove alguém a ADM.';
  end if;
  if new.role is distinct from old.role and not v_claim then
    if auth.uid() = old.id then
      raise exception 'Você não muda o próprio papel. Peça ao ADM ou a outra coordenação.';
    end if;
    if not public.is_adm() then
      raise exception 'Só a coordenação/ADM muda o papel de um usuário.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_adm_protect_trg on public.profiles;
create trigger profiles_adm_protect_trg
  before insert or update or delete on public.profiles
  for each row execute function public.profiles_adm_protect_guard();

-- Substitui a trava antiga ("só o ADM muda papel"): agora a
-- coordenação muda papéis entre não-ADM; ADM continua só com ADM
-- (a trava profiles_adm_protect_guard acima é quem garante).
create or replace function public.profiles_role_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.is_super_adm()
     and not public.is_adm()
     and not exists (select 1 from public.invited_users i
                      where lower(i.email) = lower(new.email)
                        and i.role = new.role)
     and exists (select 1 from public.profiles where role = 'adm') then
    raise exception 'Só a coordenação/ADM muda o papel de um usuário.';
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';

-- ===== Auditoria Rede proteção (27/12/2026) =====
-- Papel 'protecao' exibido como "Rede proteção" / Portal da Rede de
-- Proteção: SOMENTE encaminhamentos do Conselho Tutelar já enviados
-- (flow_status enviado_conselho/retorno, não excluídos), respostas e
-- anexos do caso. Sem chamadas, informativos, calendário, atestados,
-- recados, acompanhamento/busca ativa ou alunos fora do caso.
-- Idempotente.

-- Settings: rede só lê o nome da escola (não telefone/ajustes).
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to anon, authenticated
  using (public.is_school_staff()
         or (public.is_protecao() and key = 'school_name')
         or public.current_guardian_cpf() is not null);

-- Presente hoje é dado de chamada: sai da rede, fica escola.
drop view if exists public.protection_present_today cascade;
create or replace view public.protection_present_today as
select distinct r.id as referral_id, r.student_id,
       s.name as student_name, r.class_id,
       c.name as class_name, a.date as present_date,
       r.status as referral_status
from public.protection_referrals r
join public.students s on s.id = r.student_id
left join public.classes c on c.id = r.class_id
join public.attendance a
  on a.student_id = r.student_id and a.status = 'presente'
 and a.date = (now() at time zone 'America/Sao_Paulo')::date
where r.deleted_at is null
  and public.is_coord_adm_secretaria()
  and r.status not in ('resolvido','arquivado');
grant select on public.protection_present_today to authenticated;
revoke all on public.protection_present_today from anon;

-- Busca ativa/acompanhamento: rede não lê (nem tópico, nem liberado);
-- observação continua só coordenação/ADM na tabela completa.
drop view if exists public.active_search_protection cascade;
create or replace view public.active_search_protection as
select r.id, r.student_id, r.class_id, r.kind, r.date, r.topics,
       ''::text as detail, false as share_with_protection,
       r.author_name, r.created_at
from public.active_search_records r
where public.is_coord_adm_secretaria();
grant select on public.active_search_protection to authenticated;
revoke all on public.active_search_protection from anon;

-- Convertido p/ protecao não mantém poderes de professor antigo:
-- turma especial criada, observações, acompanhamentos, alertas, recados.
drop policy if exists classes_creator_read on public.classes;
create policy classes_creator_read on public.classes
  for select to authenticated
  using (created_by = auth.uid() and public.is_school_staff());
drop policy if exists classes_creator_update on public.classes;
create policy classes_creator_update on public.classes
  for update to authenticated
  using (created_by = auth.uid() and kind = 'especial' and public.is_school_staff())
  with check (created_by = auth.uid() and kind = 'especial' and public.is_school_staff());
drop policy if exists tc_self_special on public.teacher_classes;
create policy tc_self_special on public.teacher_classes
  for insert to authenticated
  with check (profile_id = auth.uid() and public.is_school_staff()
    and exists (select 1 from public.classes c
                 where c.id = teacher_classes.class_id
                   and c.kind = 'especial' and c.created_by = auth.uid()));

drop policy if exists obs_insert on public.observations;
create policy obs_insert on public.observations for insert to authenticated
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists obs_update on public.observations;
create policy obs_update on public.observations for update to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()))
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists obs_delete on public.observations;
create policy obs_delete on public.observations for delete to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()));

drop policy if exists follow_insert on public.student_followups;
create policy follow_insert on public.student_followups for insert to authenticated
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists follow_update on public.student_followups;
create policy follow_update on public.student_followups for update to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()))
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm()));
drop policy if exists follow_delete on public.student_followups;
create policy follow_delete on public.student_followups for delete to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()));

drop policy if exists palert_insert on public.pedagogical_alerts;
create policy palert_insert on public.pedagogical_alerts for insert to authenticated
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists palert_update on public.pedagogical_alerts;
create policy palert_update on public.pedagogical_alerts for update to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()))
  with check (public.is_school_staff() and not public.is_secretaria()
              and (teacher_id = auth.uid() or public.is_adm())
              and (class_id is null or public.can_access_class(class_id)));
drop policy if exists palert_delete on public.pedagogical_alerts;
create policy palert_delete on public.pedagogical_alerts for delete to authenticated
  using (public.is_school_staff() and (teacher_id = auth.uid() or public.is_adm()));

drop policy if exists teacher_notice_reads_update on public.teacher_notice_reads;
create policy teacher_notice_reads_update on public.teacher_notice_reads
  for update to authenticated
  using (profile_id = auth.uid()
         and exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'professor'))
  with check (profile_id = auth.uid()
         and exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'professor'));

-- Rede responde só mudando status (+updated_at): qualquer outra
-- coluna (flow_status, secretaria_*, deleted_*, relatório...) barra.
create or replace function public.protection_referrals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_protecao() and not public.is_adm() then
    if old.deleted_at is not null
       or old.flow_status not in ('enviado_conselho','retorno') then
      raise exception 'Este encaminhamento não está enviado para a Rede proteção.';
    end if;
    if (to_jsonb(new) - 'status' - 'updated_at')
       is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
      raise exception 'A Rede proteção só atualiza o status do encaminhamento.';
    end if;
  end if;
  if public.is_secretaria() and not public.is_adm() then
    if new.deleted_at is distinct from old.deleted_at
       or new.deleted_by_name is distinct from old.deleted_by_name then
      raise exception 'Excluir/restaurar relatório do Conselho é só coordenação/ADM.';
    end if;
    if new.student_id is distinct from old.student_id then
      raise exception 'A secretaria não troca o aluno do relatório enviado.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists protection_referrals_guard_trg
  on public.protection_referrals;
create trigger protection_referrals_guard_trg
  before update on public.protection_referrals
  for each row execute function public.protection_referrals_guard();

notify pgrst, 'reload schema';

-- ===== Pacote 27/12/2026 tarde (atualizar-2026-12-27c) =====
-- ============================================================
-- Permanência Ativa — pacote 27/12/2026 (tarde)
-- Login por link no e-mail + liberar todas as turmas +
-- Atrasados/Corredor + comparecimento do responsável +
-- convocação na advertência + acompanhamento pedagógico
-- (advertência/intervenção/mediação, postura, obs. coordenação)
-- + secretaria somente leitura nos faltosos.
-- Idempotente: pode rodar de novo. SQL Editor -> Correr/Run.
-- ============================================================

-- ---------- Liberar todas as turmas ----------
alter table public.profiles
  add column if not exists all_classes boolean not null default false;
alter table public.invited_users
  add column if not exists all_classes boolean not null default false;

-- Professor com all_classes acessa qualquer turma; convertido para
-- 'protecao' continua sem acesso (exige papel professor atual).
create or replace function public.can_access_class(cid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_adm()
      or exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'professor'
                    and p.all_classes)
      or exists (select 1 from public.teacher_classes tc
                   join public.profiles p on p.id = tc.profile_id
                  where tc.profile_id = auth.uid() and tc.class_id = cid
                    and p.role = 'professor')
$$;
grant execute on function public.can_access_class(bigint) to authenticated;

-- Resgate de convite leva all_classes junto (link no e-mail, OTP ou
-- 123456: o papel/turmas vêm do convite, sem cadastro manual).
create or replace function public.claim_invite()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_invite record;
  v_current_role text;
begin
  if auth.uid() is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = auth.uid();
  if v_current_role = 'adm' and v_invite.role <> 'adm' then
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, subject, unit_id,
                               must_change_password, all_classes)
  values (auth.uid(), v_email, coalesce(v_invite.name, ''), v_invite.role,
          coalesce(v_invite.subject, ''), v_invite.unit_id,
          coalesce(v_invite.must_change_password, true),
          coalesce(v_invite.all_classes, false))
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name
                    else public.profiles.name end,
        role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject
                       else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password,
        all_classes = excluded.all_classes;
  insert into public.teacher_classes (profile_id, class_id)
  select auth.uid(), c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
grant execute on function public.claim_invite() to authenticated;

-- ---------- Atrasados do dia / Corredor ----------
create table if not exists public.school_occurrences (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('atrasado','corredor')),
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  date date not null default current_date,
  note text not null default '',
  attention_count int not null default 1 check (attention_count >= 0),
  warned boolean not null default false,
  parent_notified_at timestamptz,
  created_by uuid,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists school_occurrences_day_idx
  on public.school_occurrences (kind, date desc, class_id);
create index if not exists school_occurrences_student_idx
  on public.school_occurrences (student_id, date desc);
alter table public.school_occurrences enable row level security;
-- Só coordenação/ADM (pedido de Lil): professor, secretaria,
-- responsável e rede externa não leem nem escrevem.
drop policy if exists school_occurrences_adm on public.school_occurrences;
create policy school_occurrences_adm on public.school_occurrences
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());
grant select, insert, update, delete
  on public.school_occurrences to authenticated;

-- ---------- Responsável chamado / compareceu ----------
create table if not exists public.guardian_visits (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  guardian_name text not null default '',
  status text not null check (status in ('chamado','compareceu')),
  date date not null default current_date,
  note text not null default '',
  warning_id bigint references public.warnings(id) on delete set null,
  recorded_by uuid,
  recorded_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guardian_visits_student_idx
  on public.guardian_visits (student_id, created_at desc);
alter table public.guardian_visits enable row level security;
drop policy if exists guardian_visits_staff on public.guardian_visits;
create policy guardian_visits_staff on public.guardian_visits
  for all to authenticated
  using (public.is_coord_adm_secretaria())
  with check (public.is_coord_adm_secretaria());
-- Responsável só LÊ os chamados/comparecimentos do próprio filho.
drop policy if exists guardian_visits_guardian_read on public.guardian_visits;
create policy guardian_visits_guardian_read on public.guardian_visits
  for select to anon, authenticated
  using (public.guardian_owns_student(student_id));
grant select, insert, update, delete
  on public.guardian_visits to authenticated;
grant select on public.guardian_visits to anon;

-- ---------- Convocação na advertência ----------
alter table public.warnings
  add column if not exists summon_guardian boolean not null default false;
alter table public.warnings
  add column if not exists summon_message text not null default '';
alter table public.warnings
  add column if not exists created_by_id uuid;

-- ---------- Acompanhamento pedagógico ----------
-- action_type: advertencia | intervencao | mediacao
-- posture: botões de postura marcados (texto separado por '; ')
-- coordination_notes: observação da coordenação — professor NÃO
-- tem acesso (a tabela já é só coordenação/ADM e a view do
-- professor só entrega tópicos).
alter table public.pedagogical_followups
  add column if not exists action_type text not null default '';
alter table public.pedagogical_followups
  add column if not exists posture text not null default '';
alter table public.pedagogical_followups
  add column if not exists coordination_notes text not null default '';

-- ---------- Secretaria: faltosos somente leitura ----------
-- Atestados e faltas justificadas ela já lê/confere (políticas
-- existentes). Chamada vira só leitura e a justificativa coletiva
-- volta a ser só coordenação/ADM (regra nova de Lil).
drop policy if exists att_secretaria on public.attendance;
create policy att_secretaria on public.attendance
  for select to authenticated using (public.is_secretaria());
drop policy if exists collective_just_secretaria
  on public.collective_justifications;
create policy collective_just_secretaria
  on public.collective_justifications
  for select to authenticated using (public.is_secretaria());

-- ---------- Logins de teste fictícios (convites) ----------
-- Entram pelo link no e-mail OU com 123456 no 1º acesso e criam a
-- senha própria. São e-mails de EXEMPLO: para testar de verdade,
-- troque pelo e-mail real da pessoa em Usuários (o link precisa
-- chegar numa caixa real). Nenhuma senha real gravada.
insert into public.invited_users
  (email, name, role, class_ids, created_by, must_change_password, all_classes)
values
  ('coordenacao.teste@exemplo.com', 'Coordenação (teste)',
   'coordenacao', '{}', 'seed teste 27/12', true, true),
  ('professor.teste@exemplo.com', 'Professor(a) (teste)',
   'professor', '{}', 'seed teste 27/12', true, true),
  ('secretaria.teste@exemplo.com', 'Secretaria (teste)',
   'secretaria', '{}', 'seed teste 27/12', true, false),
  ('redeprotecao.teste@exemplo.com', 'Rede de Proteção (teste)',
   'protecao', '{}', 'seed teste 27/12', true, false)
on conflict (email) do update
  set name = excluded.name, role = excluded.role,
      must_change_password = true, all_classes = excluded.all_classes;

-- ---------- Realtime das tabelas novas ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.school_occurrences;
    exception when duplicate_object then null; end;
    begin
      alter publication supabase_realtime add table public.guardian_visits;
    exception when duplicate_object then null; end;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== Pacote 27/12/2026 noite (atualizar-2026-12-27d) =====
-- ============================================================
-- Permanência Ativa — pacote 27/12/2026 (noite, atualizar-2026-12-27d)
-- Pedido novo de Lil (superior aos anteriores):
--  * Login por CÓDIGO de 6 dígitos no e-mail como caminho principal
--    (não depende do link/redirect do Supabase Auth) + 123456.
--  * Coordenação/ADM adiciona, edita, desativa e remove conta sem
--    travar (a trava antiga só deixava o ADM trocar papel).
--  * Multi-papel: mesmo e-mail, vários cargos por turno
--    (ex.: professor de manhã, coordenador à tarde) — user_roles
--    + troca de cargo no app (set_active_role).
--  * Conversa com o responsável registrada (guardian_conversations).
--  * Acompanhamento pedagógico: cumpriu / parcialmente / não atendido.
-- Idempotente: pode rodar de novo. SQL Editor -> Correr/Run.
-- NENHUMA senha é gravada aqui.
-- ============================================================

-- ---------- Colunas novas ----------
alter table public.profiles
  add column if not exists active boolean not null default true;
alter table public.profiles
  add column if not exists active_role text not null default '';
alter table public.invited_users
  add column if not exists shift text not null default '';
alter table public.invited_users
  add column if not exists role2 text not null default '';
alter table public.invited_users
  add column if not exists shift2 text not null default '';
alter table public.pedagogical_followups
  add column if not exists compliance text not null default '';
alter table public.pedagogical_followups
  add column if not exists compliance_at timestamptz;
alter table public.pedagogical_followups
  add column if not exists compliance_sent boolean not null default false;
alter table public.pedagogical_followups
  add column if not exists compliance_note text not null default '';

-- ---------- Multi-papel: user_roles ----------
-- Um e-mail, vários cargos (com turno). profiles.role guarda o
-- cargo ATIVO (é o que as permissões/RLS leem); trocar de cargo
-- no app chama set_active_role(), que valida nesta tabela.
create table if not exists public.user_roles (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in
    ('adm','coordenacao','professor','secretaria','protecao','responsavel')),
  shift text not null default '',   -- Matutino | Vespertino | Noturno | ''
  unit_id bigint,
  all_classes boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (profile_id, role, shift)
);
create index if not exists user_roles_profile_idx
  on public.user_roles (profile_id);
alter table public.user_roles enable row level security;
drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read on public.user_roles
  for select to authenticated
  using (profile_id = auth.uid() or public.is_adm());
drop policy if exists user_roles_adm on public.user_roles;
create policy user_roles_adm on public.user_roles
  for all to authenticated
  using (public.is_adm()
         and (public.is_super_adm() or role <> 'adm'))
  with check (public.is_adm()
              and (public.is_super_adm() or role <> 'adm'));
grant select, insert, update, delete on public.user_roles to authenticated;

-- Todo perfil existente ganha o cargo atual em user_roles.
insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
select p.id, p.role, '', p.unit_id, coalesce(p.all_classes, false)
  from public.profiles p
on conflict (profile_id, role, shift) do nothing;
update public.profiles set active_role = role
 where coalesce(active_role, '') = '';

-- Trocar de cargo (o próprio usuário, só cargos que ele tem).
create or replace function public.set_active_role(p_role text, p_shift text default '')
returns json language plpgsql security definer set search_path = public as $$
declare v_shift text := coalesce(p_shift, '');
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  if not exists (select 1 from public.user_roles
                  where profile_id = auth.uid()
                    and role = p_role and shift = v_shift)
     and not exists (select 1 from public.profiles
                      where id = auth.uid() and role = p_role) then
    return json_build_object('ok', false,
      'error', 'Você não tem esse cargo. Peça à coordenação/ADM em Usuários.');
  end if;
  update public.profiles
     set role = p_role, active_role = p_role
   where id = auth.uid();
  return json_build_object('ok', true, 'role', p_role, 'shift', v_shift);
end $$;
grant execute on function public.set_active_role(text, text) to authenticated;

-- ---------- Trava de papel nova (sem travar a coordenação) ----------
-- Antes: só o ADM trocava papel -> coordenação cadastrava e o
-- banco barrava (erro na tela). Agora: coordenação/ADM gerencia
-- qualquer conta, EXCETO criar/remover/rebaixar ADM (só ADM) e
-- o próprio usuário só troca para cargo que tem em user_roles.
create or replace function public.profiles_role_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    -- Troca do próprio cargo ativo (multi-papel validado).
    if new.id = auth.uid()
       and exists (select 1 from public.user_roles ur
                    where ur.profile_id = new.id and ur.role = new.role) then
      return new;
    end if;
    -- Resgate de convite.
    if exists (select 1 from public.invited_users i
                where lower(i.email) = lower(new.email)
                  and (i.role = new.role or i.role2 = new.role)) then
      return new;
    end if;
    -- Primeiro ADM do sistema.
    if not exists (select 1 from public.profiles where role = 'adm') then
      return new;
    end if;
    -- ADM faz tudo; coordenação faz tudo menos mexer em ADM
    -- (criar, remover ou rebaixar ADM é só com o ADM).
    if public.is_super_adm() then return new; end if;
    if public.is_adm() and old.role <> 'adm' and new.role <> 'adm' then
      return new;
    end if;
    raise exception 'Sem permissão para trocar o papel desta conta. Só o ADM cria/remove ADM.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_guard_trg on public.profiles;
create trigger profiles_role_guard_trg
  before update on public.profiles
  for each row execute function public.profiles_role_guard();

-- Coordenação/ADM edita e remove contas (menos ADM, se não for ADM).
drop policy if exists profiles_adm_manage on public.profiles;
create policy profiles_adm_manage on public.profiles
  for update to authenticated
  using (public.is_adm() and (public.is_super_adm() or role <> 'adm'))
  with check (public.is_adm() and (public.is_super_adm() or role <> 'adm'));
drop policy if exists profiles_adm_delete on public.profiles;
create policy profiles_adm_delete on public.profiles
  for delete to authenticated
  using (public.is_adm() and id <> auth.uid()
         and (public.is_super_adm() or role <> 'adm'));
grant select, insert, update, delete on public.profiles to authenticated;

-- Convites: coordenação/ADM adiciona/edita/remove sem travar
-- (convidar ADM continua só com o ADM).
alter table public.invited_users enable row level security;
drop policy if exists invited_users_adm on public.invited_users;
create policy invited_users_adm on public.invited_users
  for all to authenticated
  using (public.is_adm()
         and (public.is_super_adm() or role <> 'adm'))
  with check (public.is_adm()
              and (public.is_super_adm() or role <> 'adm'));
grant select, insert, update, delete on public.invited_users to authenticated;

-- ---------- Resgate de convite com multi-papel ----------
create or replace function public.claim_invite()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_invite record;
  v_current_role text;
begin
  if auth.uid() is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = auth.uid();
  if v_current_role = 'adm' and v_invite.role <> 'adm'
     and coalesce(v_invite.role2, '') <> 'adm' then
    -- ADM mantém o cargo, mas ganha os cargos do convite p/ alternar.
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (auth.uid(), v_invite.role, coalesce(v_invite.shift, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
    if coalesce(v_invite.role2, '') <> '' then
      insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
      values (auth.uid(), v_invite.role2, coalesce(v_invite.shift2, ''),
              v_invite.unit_id, coalesce(v_invite.all_classes, false))
      on conflict (profile_id, role, shift) do nothing;
    end if;
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, active_role, subject,
                               unit_id, must_change_password, all_classes, active)
  values (auth.uid(), v_email, coalesce(v_invite.name, ''), v_invite.role,
          v_invite.role, coalesce(v_invite.subject, ''), v_invite.unit_id,
          coalesce(v_invite.must_change_password, true),
          coalesce(v_invite.all_classes, false), true)
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name
                    else public.profiles.name end,
        role = excluded.role,
        active_role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject
                       else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password,
        all_classes = excluded.all_classes,
        active = true;
  insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
  values (auth.uid(), v_invite.role, coalesce(v_invite.shift, ''),
          v_invite.unit_id, coalesce(v_invite.all_classes, false))
  on conflict (profile_id, role, shift) do update
    set unit_id = coalesce(excluded.unit_id, public.user_roles.unit_id),
        all_classes = excluded.all_classes;
  if coalesce(v_invite.role2, '') <> '' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (auth.uid(), v_invite.role2, coalesce(v_invite.shift2, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
  end if;
  insert into public.teacher_classes (profile_id, class_id)
  select auth.uid(), c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
grant execute on function public.claim_invite() to authenticated;

-- ---------- Conversa com o responsável ----------
-- Registro semelhante ao do professor, direcionado aos responsáveis:
-- tópicos clicáveis + texto + histórico, com chamado/compareceu.
create table if not exists public.guardian_conversations (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  guardian_name text not null default '',
  kind text not null default 'conversa'
    check (kind in ('conversa','chamado','compareceu')),
  topics text not null default '',
  detail text not null default '',
  date date not null default current_date,
  author_id uuid,
  author_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guardian_conversations_student_idx
  on public.guardian_conversations (student_id, created_at desc);
alter table public.guardian_conversations enable row level security;
drop policy if exists guardian_conversations_staff on public.guardian_conversations;
create policy guardian_conversations_staff on public.guardian_conversations
  for all to authenticated
  using (public.is_coord_adm_secretaria())
  with check (public.is_coord_adm_secretaria());
drop policy if exists guardian_conversations_guardian_read
  on public.guardian_conversations;
create policy guardian_conversations_guardian_read
  on public.guardian_conversations
  for select to anon, authenticated
  using (public.guardian_owns_student(student_id));
grant select, insert, update, delete
  on public.guardian_conversations to authenticated;
grant select on public.guardian_conversations to anon;

-- ---------- Realtime das tabelas novas ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.guardian_conversations;
    exception when duplicate_object then null; end;
    begin
      alter publication supabase_realtime add table public.user_roles;
    exception when duplicate_object then null; end;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================
-- Permanência Ativa — código de acesso gerado NA PLATAFORMA
-- (27/12/2026, pedido do Lil: tirar confirmação por e-mail)
--
-- Como funciona, sem e-mail no meio:
--   1) Coordenação/ADM adiciona o usuário em Usuários.
--   2) O banco gera um código curto (ex.: K7P-2QX), válido por
--      30 dias e de USO ÚNICO. A mensagem de boas-vindas pronta
--      (link + e-mail + código) é copiada e mandada no WhatsApp.
--   3) A pessoa digita e-mail, cria a senha dela e digita o
--      código. O banco confere o código (hash), cria/confirma a
--      conta já com a senha escolhida (sem confirmação por
--      e-mail) e resgata o convite: papel, turmas, multi-cargo.
--   4) Convites antigos pendentes ganham código nesta migração.
--      Na tela de Usuários a coordenação vê o código, copia a
--      mensagem de novo ou gera um código novo (o antigo morre).
--
-- Segurança: validação por hash SHA-256, 5 tentativas erradas
-- travam o código por 15 minutos, código usado/expirado não
-- entra, e o código em texto só é visível para coordenação/ADM
-- (RLS de invited_users). Nenhuma senha fica gravada aqui.
-- Idempotente: pode rodar de novo sem apagar nada e sem trocar
-- códigos válidos já gerados.
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

alter table public.invited_users
  add column if not exists access_code text,
  add column if not exists access_code_hash text,
  add column if not exists access_code_created_at timestamptz,
  add column if not exists access_code_expires_at timestamptz,
  add column if not exists access_code_used_at timestamptz,
  add column if not exists access_code_attempts int not null default 0,
  add column if not exists access_code_locked_until timestamptz;

-- Código curto legível (sem 0/O/1/I/L para não confundir na leitura).
create or replace function public.make_invite_access_code()
returns text language plpgsql volatile set search_path = public as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_bytes bytea := extensions.gen_random_bytes(6);
  v_code text := '';
  i int;
begin
  for i in 0..5 loop
    v_code := v_code || substr(v_alphabet,
      1 + (get_byte(v_bytes, i) % length(v_alphabet)), 1);
  end loop;
  return substr(v_code, 1, 3) || '-' || substr(v_code, 4, 3);
end $$;

create or replace function public.invite_code_hash(p_email text, p_code text)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(
    lower(trim(coalesce(p_email, ''))) || ':' ||
    upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')),
    'UTF8')), 'hex')
$$;

-- Gera (ou regenera) o código de um convite. Só coordenação/ADM;
-- convite de ADM só o ADM gera (coordenação não reseta senha do ADM).
create or replace function public.generate_invite_access_code(
  p_invite_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_invite record;
  v_code text;
begin
  if not public.is_adm() then
    return json_build_object('ok', false,
      'error', 'Só a coordenação/ADM gera código de acesso.');
  end if;
  select * into v_invite from public.invited_users where id = p_invite_id;
  if not found then
    return json_build_object('ok', false, 'error', 'Convite não encontrado.');
  end if;
  if not public.is_super_adm() and (v_invite.role = 'adm'
       or coalesce(v_invite.role2, '') = 'adm'
       or exists (select 1 from public.profiles p
                   where lower(p.email) = lower(v_invite.email)
                     and p.role = 'adm')) then
    return json_build_object('ok', false,
      'error', 'Código de ADM só o próprio ADM gera.');
  end if;
  v_code := public.make_invite_access_code();
  update public.invited_users
     set access_code = v_code,
         access_code_hash = public.invite_code_hash(email, v_code),
         access_code_created_at = now(),
         access_code_expires_at = now() + interval '30 days',
         access_code_used_at = null,
         access_code_attempts = 0,
         access_code_locked_until = null
   where id = p_invite_id;
  return json_build_object('ok', true, 'code', v_code,
    'email', v_invite.email, 'name', coalesce(v_invite.name, ''),
    'role', v_invite.role,
    'expires_at', now() + interval '30 days');
end $$;
grant execute on function public.generate_invite_access_code(bigint)
  to authenticated;

-- Convite novo já nasce com código, venha de onde vier.
create or replace function public.invited_users_code_fill()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.access_code is null or new.access_code = '' then
    new.access_code := public.make_invite_access_code();
    new.access_code_hash :=
      public.invite_code_hash(new.email, new.access_code);
    new.access_code_created_at := now();
    new.access_code_expires_at := now() + interval '30 days';
    new.access_code_used_at := null;
    new.access_code_attempts := 0;
    new.access_code_locked_until := null;
  end if;
  return new;
end $$;
drop trigger if exists invited_users_code_fill_trg on public.invited_users;
create trigger invited_users_code_fill_trg
  before insert on public.invited_users
  for each row execute function public.invited_users_code_fill();

-- Convites anteriores pendentes: gera código para quem não tem
-- (ou já venceu). Código válido já gerado NÃO é trocado.
do $$
declare r record; v_code text;
begin
  for r in select id, email from public.invited_users
            where access_code is null or access_code = ''
               or access_code_hash is null
               or access_code_used_at is not null
               or access_code_expires_at is null
               or access_code_expires_at < now()
  loop
    v_code := public.make_invite_access_code();
    update public.invited_users
       set access_code = v_code,
           access_code_hash = public.invite_code_hash(r.email, v_code),
           access_code_created_at = now(),
           access_code_expires_at = now() + interval '30 days',
           access_code_used_at = null,
           access_code_attempts = 0,
           access_code_locked_until = null
     where id = r.id;
  end loop;
end $$;

-- ---------- Resgate do convite (papel/turmas/multi-cargo) ----------
-- Mesma lógica do claim_invite, parametrizada para o resgate por
-- código (a pessoa ainda não tem sessão quando digita o código).
create or replace function public.claim_invite_for(
  p_user_id uuid, p_email text, p_password_chosen boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(p_email, ''));
  v_invite record;
  v_current_role text;
begin
  if p_user_id is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = p_user_id;
  if v_current_role = 'adm' and v_invite.role <> 'adm'
     and coalesce(v_invite.role2, '') <> 'adm' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
    if coalesce(v_invite.role2, '') <> '' then
      insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
      values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
              v_invite.unit_id, coalesce(v_invite.all_classes, false))
      on conflict (profile_id, role, shift) do nothing;
    end if;
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, active_role, subject,
                               unit_id, must_change_password, all_classes, active)
  values (p_user_id, v_email, coalesce(v_invite.name, ''), v_invite.role,
          v_invite.role, coalesce(v_invite.subject, ''), v_invite.unit_id,
          case when p_password_chosen then false
               else coalesce(v_invite.must_change_password, true) end,
          coalesce(v_invite.all_classes, false), true)
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name
                    else public.profiles.name end,
        role = excluded.role,
        active_role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject
                       else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password,
        all_classes = excluded.all_classes,
        active = true;
  insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
  values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
          v_invite.unit_id, coalesce(v_invite.all_classes, false))
  on conflict (profile_id, role, shift) do update
    set unit_id = coalesce(excluded.unit_id, public.user_roles.unit_id),
        all_classes = excluded.all_classes;
  if coalesce(v_invite.role2, '') <> '' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
  end if;
  insert into public.teacher_classes (profile_id, class_id)
  select p_user_id, c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
revoke all on function public.claim_invite_for(uuid, text, boolean)
  from public, anon, authenticated;

create or replace function public.claim_invite()
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  return public.claim_invite_for(auth.uid(),
    lower(coalesce(auth.jwt() ->> 'email', '')), false);
end $$;
grant execute on function public.claim_invite() to authenticated;

-- ---------- Entrar com e-mail + código + senha escolhida ----------
-- Sem confirmação por e-mail: o código prova o convite, a conta é
-- criada (ou destravada, se ficou pendente de confirmação) já
-- confirmada e com a senha que a pessoa escolheu. Conta que já
-- existe tem a senha redefinida para a escolhida (é assim que a
-- coordenação reseta senha agora: gera código novo e manda).
create or replace function public.redeem_invite_access_code(
  p_email text, p_code text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_code text := upper(regexp_replace(coalesce(p_code, ''),
                    '[^A-Za-z0-9]', '', 'g'));
  v_invite record;
  v_user_id uuid;
  v_claim json;
  v_cols text;
  v_vals text;
begin
  if v_email = '' or v_email not like '%@%' then
    return json_build_object('ok', false, 'error', 'Digite o e-mail do convite.');
  end if;
  if length(v_code) < 6 then
    return json_build_object('ok', false,
      'error', 'Digite o código de acesso que a coordenação mandou (ex.: K7P-2QX).');
  end if;
  if length(coalesce(p_password, '')) < 6 then
    return json_build_object('ok', false,
      'error', 'Crie uma senha com pelo menos 6 caracteres.');
  end if;
  if p_password = '123456' or upper(p_password) = v_code then
    return json_build_object('ok', false,
      'error', 'Escolha uma senha sua, diferente do código e de 123456.');
  end if;

  select * into v_invite from public.invited_users
   where lower(email) = v_email for update;
  if not found then
    return json_build_object('ok', false,
      'error', 'E-mail ou código não conferem. Confira a mensagem da coordenação ou peça um código novo.');
  end if;
  if v_invite.access_code_locked_until is not null
     and v_invite.access_code_locked_until > now() then
    return json_build_object('ok', false,
      'error', 'Muitas tentativas com código errado. Aguarde 15 minutos ou peça um código novo à coordenação.');
  end if;
  if v_invite.access_code_used_at is not null
     or v_invite.access_code_hash is null then
    return json_build_object('ok', false,
      'error', 'Este código já foi usado. Entre com e-mail e sua senha, ou peça um código novo à coordenação.');
  end if;
  if v_invite.access_code_expires_at is not null
     and v_invite.access_code_expires_at < now() then
    return json_build_object('ok', false,
      'error', 'Este código venceu. Peça um código novo à coordenação (ela gera na hora, em Usuários).');
  end if;
  if v_invite.access_code_hash <>
       public.invite_code_hash(v_email, v_code) then
    update public.invited_users
       set access_code_attempts = access_code_attempts + 1,
           access_code_locked_until = case
             when access_code_attempts + 1 >= 5
             then now() + interval '15 minutes'
             else access_code_locked_until end
     where id = v_invite.id;
    return json_build_object('ok', false,
      'error', 'E-mail ou código não conferem. Confira a mensagem da coordenação ou peça um código novo.');
  end if;

  -- Conta no Supabase Auth: cria confirmada ou destrava a que
  -- ficou pendente de confirmação por e-mail, sempre com a
  -- senha escolhida agora. Colunas montadas conforme a versão
  -- do Auth instalada (provider_id etc. variam).
  begin
    select id into v_user_id from auth.users
     where lower(email) = v_email
     order by created_at limit 1;
    if v_user_id is null then
      v_user_id := extensions.gen_random_uuid();
      select string_agg(quote_ident(column_name), ', '),
             string_agg(case column_name
               when 'instance_id' then quote_literal('00000000-0000-0000-0000-000000000000')
               when 'id' then quote_literal(v_user_id::text)
               when 'aud' then quote_literal('authenticated')
               when 'role' then quote_literal('authenticated')
               when 'email' then quote_literal(v_email)
               when 'encrypted_password' then quote_literal(
                 extensions.crypt(p_password, extensions.gen_salt('bf')))
               when 'email_confirmed_at' then 'now()'
               when 'raw_app_meta_data' then
                 quote_literal('{"provider":"email","providers":["email"]}') || '::jsonb'
               when 'raw_user_meta_data' then
                 quote_literal(json_build_object(
                   'name', coalesce(v_invite.name, ''),
                   'email_verified', true)::text) || '::jsonb'
               when 'is_super_admin' then 'false'
               when 'is_sso_user' then 'false'
               when 'is_anonymous' then 'false'
               when 'created_at' then 'now()'
               when 'updated_at' then 'now()'
               else quote_literal('') end, ', ')
        into v_cols, v_vals
        from information_schema.columns
       where table_schema = 'auth' and table_name = 'users'
         and column_name in ('instance_id','id','aud','role','email',
           'encrypted_password','email_confirmed_at','raw_app_meta_data',
           'raw_user_meta_data','is_super_admin','is_sso_user',
           'is_anonymous','created_at','updated_at',
           'confirmation_token','recovery_token',
           'email_change_token_new','email_change','reauthentication_token');
      execute 'insert into auth.users (' || v_cols || ') values (' ||
              v_vals || ')';
    else
      update auth.users
         set encrypted_password =
               extensions.crypt(p_password, extensions.gen_salt('bf')),
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             updated_at = now()
       where id = v_user_id;
    end if;

    -- Identidade e-mail (sem ela o login por senha não reconhece).
    if to_regclass('auth.identities') is not null
       and not exists (select 1 from auth.identities
                        where user_id = v_user_id and provider = 'email') then
      select string_agg(quote_ident(column_name), ', '),
             string_agg(case column_name
               when 'id' then quote_literal(extensions.gen_random_uuid()::text)
               when 'user_id' then quote_literal(v_user_id::text)
               when 'identity_data' then
                 quote_literal(json_build_object(
                   'sub', v_user_id::text, 'email', v_email,
                   'email_verified', true, 'phone_verified', false)::text)
                 || '::jsonb'
               when 'provider' then quote_literal('email')
               when 'provider_id' then quote_literal(v_email)
               when 'last_sign_in_at' then 'now()'
               when 'created_at' then 'now()'
               when 'updated_at' then 'now()'
               else 'null' end, ', ')
        into v_cols, v_vals
        from information_schema.columns
       where table_schema = 'auth' and table_name = 'identities'
         and column_name in ('id','user_id','identity_data','provider',
           'provider_id','last_sign_in_at','created_at','updated_at');
      execute 'insert into auth.identities (' || v_cols || ') values (' ||
              v_vals || ')';
    end if;
  exception when others then
    return json_build_object('ok', false,
      'error', 'O código confere, mas não consegui criar sua conta agora (' ||
               sqlerrm || '). Avise a coordenação para rodar o SQL ' ||
               'atualizar-2026-12-27e.sql no Supabase e tente de novo com o mesmo código.');
  end;

  -- Uso único: marca usado e resgata o convite (o resgate apaga
  -- a linha do convite; o código não entra uma segunda vez).
  update public.invited_users
     set access_code_used_at = now(), access_code_attempts = 0,
         access_code_locked_until = null
   where id = v_invite.id;
  v_claim := public.claim_invite_for(v_user_id, v_email, true);
  if not coalesce((v_claim ->> 'ok')::boolean, false) then
    return json_build_object('ok', false,
      'error', coalesce(v_claim ->> 'error',
        'Não consegui liberar seu acesso. Avise a coordenação.'));
  end if;
  return json_build_object('ok', true, 'email', v_email,
    'role', v_claim ->> 'role');
end $$;
grant execute on function
  public.redeem_invite_access_code(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================
-- Permanência Ativa — permissões por usuário + excluir turma
-- 27/12/2026 (f) — idempotente: pode rodar de novo sem apagar dados.
-- Cole no SQL Editor do Supabase e clique Correr/Run.
-- ============================================================

-- 1) Permissões por módulo (tópicos igual às turmas + liberar tudo).
--    null = padrão do papel (professor bloqueado nos sensíveis).
alter table public.profiles
  add column if not exists permissions jsonb;
alter table public.invited_users
  add column if not exists permissions jsonb;

create or replace function public.has_module_perm(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.role in ('adm','coordenacao') then true
      when p.permissions is not null
           and jsonb_typeof(p.permissions -> p_key) = 'boolean'
        then (p.permissions ->> p_key)::boolean
      when p.role = 'professor' then p_key not in
        ('alerta','provas','advertencias','conselho','redeprotecao',
         'atestados','importar','usuarios','professores','pedagogico',
         'acompanhamentos','portalpais','atrasados','corredor',
         'whatsapp_familias','retorno_responsavel')
      when p.role = 'secretaria' then p_key not in
        ('usuarios','professores','pedagogico','acompanhamento',
         'acompanhamentos','recados','recadosturma','atrasados','corredor')
      else false end
    from public.profiles p where p.id = auth.uid()
  ), false)
$$;
grant execute on function public.has_module_perm(text) to authenticated;

-- Coordenação/ADM edita permissões; coordenação NÃO altera o ADM.
-- (As policies existentes de profiles/invited_users já limitam a
-- escrita a coordenação/ADM; aqui só a trava extra do ADM.)
create or replace function public.permissions_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'profiles' and old.role = 'adm'
     and new.permissions is distinct from old.permissions
     and not public.is_super_adm() then
    raise exception 'Só o ADM altera as permissões do ADM.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_permissions_guard on public.profiles;
create trigger profiles_permissions_guard
  before update on public.profiles
  for each row execute function public.permissions_guard();

-- 2) RLS restritiva: mesmo chamando a API direto, professor sem
--    liberação não lê/aplica advertência, não vê Conselho/Rede,
--    retorno de responsável nem acompanhamento dos outros.
--    Exceção: coordenação marca o módulo em Usuários e libera.
do $$
declare t text;
begin
  foreach t in array array['warnings'] loop
    execute format('drop policy if exists %I on public.%I',
      t || '_perm_restrict', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated '
      'using (public.has_module_perm(''advertencias'')) '
      'with check (public.has_module_perm(''advertencias''))',
      t || '_perm_restrict', t);
  end loop;
  foreach t in array array['protection_referrals','protection_updates',
                           'referral_attachments'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I',
        t || '_perm_restrict', t);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated '
        'using (public.has_module_perm(''redeprotecao'') '
        '       or exists (select 1 from public.profiles p '
        '                  where p.id = auth.uid() and p.role = ''protecao'')) '
        'with check (public.has_module_perm(''redeprotecao'') '
        '       or exists (select 1 from public.profiles p '
        '                  where p.id = auth.uid() and p.role = ''protecao''))',
        t || '_perm_restrict', t);
    end if;
  end loop;
end $$;

drop policy if exists guardian_events_perm_restrict on public.guardian_events;
create policy guardian_events_perm_restrict on public.guardian_events
  as restrictive for all to authenticated
  using (public.has_module_perm('retorno_responsavel'))
  with check (public.has_module_perm('retorno_responsavel'));

do $$ begin
  if to_regclass('public.student_followups') is not null then
    execute 'drop policy if exists student_followups_perm_restrict '
            'on public.student_followups';
    execute 'create policy student_followups_perm_restrict '
            'on public.student_followups as restrictive for all to authenticated '
            'using (public.has_module_perm(''acompanhamentos'') '
            '       or teacher_id = auth.uid()) '
            'with check (public.has_module_perm(''acompanhamentos'') '
            '       or teacher_id = auth.uid())';
  end if;
  if to_regclass('public.active_search_records') is not null then
    execute 'drop policy if exists active_search_perm_restrict '
            'on public.active_search_records';
    execute 'create policy active_search_perm_restrict '
            'on public.active_search_records as restrictive for all to authenticated '
            'using (public.has_module_perm(''alerta'')) '
            'with check (public.has_module_perm(''alerta''))';
  end if;
end $$;

-- 3) Contato da família fora da vista do professor (sem liberação):
--    students_safe devolve nome/telefone do responsável em branco.
drop view if exists public.students_safe cascade;
create or replace view public.students_safe as
select s.id, s.name, s.enrollment,
  case when public.is_adm() or public.is_secretaria()
         or public.guardian_owns_student(s.id)
         or public.has_module_perm('whatsapp_familias')
       then s.guardian_name else '' end as guardian_name,
  case when public.is_adm() or public.is_secretaria()
         or public.guardian_owns_student(s.id)
         or public.has_module_perm('whatsapp_familias')
       then s.guardian_phone else '' end as guardian_phone
from public.students s
where public.is_adm()
   or public.is_secretaria()
   or public.guardian_owns_student(s.id)
   or exists (select 1 from public.enrollments e
              where e.student_id = s.id and public.can_access_class(e.class_id))
   or exists (select 1 from public.special_class_students sc
              where sc.student_id = s.id and public.can_access_class(sc.class_id));
grant select on public.students_safe to anon, authenticated;

-- 4) Acompanhamento pedagógico: professor vê a PARTE PÚBLICA
--    (tópicos + seções de orientação + cumprimento enviado).
--    Postura, observação escrita, notas da coordenação e
--    sinalização interna NÃO sobem para o professor.
drop view if exists public.pedagogical_teacher_notices cascade;
create or replace view public.pedagogical_teacher_notices as
select f.id, f.teacher_id, f.date, f.topics, f.signal,
       f.sections, f.compliance, f.compliance_sent,
       f.author_name, f.sent_teacher_at, f.teacher_ack_at, f.created_at
from public.pedagogical_followups f
where f.sent_to_teacher
  and (public.is_adm()
       or (f.teacher_id = auth.uid()
           and exists (select 1 from public.profiles p
                        where p.id = auth.uid() and p.role = 'professor')));
grant select on public.pedagogical_teacher_notices to authenticated;
revoke all on public.pedagogical_teacher_notices from anon;

-- 5) Convite leva as permissões junto ao resgatar o código.
create or replace function public.claim_invite_for(
  p_user_id uuid, p_email text, p_password_chosen boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(p_email, ''));
  v_invite record;
  v_current_role text;
begin
  if p_user_id is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = p_user_id;
  if v_current_role = 'adm' and v_invite.role <> 'adm'
     and coalesce(v_invite.role2, '') <> 'adm' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
    if coalesce(v_invite.role2, '') <> '' then
      insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
      values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
              v_invite.unit_id, coalesce(v_invite.all_classes, false))
      on conflict (profile_id, role, shift) do nothing;
    end if;
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, active_role, subject,
                               unit_id, must_change_password, all_classes,
                               active, permissions)
  values (p_user_id, v_email, coalesce(v_invite.name, ''), v_invite.role,
          v_invite.role, coalesce(v_invite.subject, ''), v_invite.unit_id,
          case when p_password_chosen then false
               else coalesce(v_invite.must_change_password, true) end,
          coalesce(v_invite.all_classes, false), true, v_invite.permissions)
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name
                    else public.profiles.name end,
        role = excluded.role,
        active_role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject
                       else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = excluded.must_change_password,
        all_classes = excluded.all_classes,
        permissions = coalesce(excluded.permissions,
                               public.profiles.permissions),
        active = true;
  insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
  values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
          v_invite.unit_id, coalesce(v_invite.all_classes, false))
  on conflict (profile_id, role, shift) do update
    set unit_id = coalesce(excluded.unit_id, public.user_roles.unit_id),
        all_classes = excluded.all_classes;
  if coalesce(v_invite.role2, '') <> '' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
  end if;
  insert into public.teacher_classes (profile_id, class_id)
  select p_user_id, c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
revoke all on function public.claim_invite_for(uuid, text, boolean)
  from public, anon, authenticated;

-- 6) Excluir turma / limpar eletiva (só coordenação/ADM).
--    Excluir: turma + matrículas nela + chamada dela somem;
--    alunos NÃO são apagados; advertências/acompanhamentos/
--    encaminhamentos ficam no histórico (class_id vira null).
create or replace function public.delete_class_cascade(p_class_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare v_name text; v_students int; v_att int;
begin
  if not public.is_adm() then
    return json_build_object('ok', false,
      'error', 'Só a coordenação/ADM exclui turma.');
  end if;
  select name into v_name from public.classes where id = p_class_id;
  if v_name is null then
    return json_build_object('ok', false, 'error', 'Turma não encontrada.');
  end if;
  select count(*) into v_students from public.enrollments
   where class_id = p_class_id;
  select count(*) into v_att from public.attendance
   where class_id = p_class_id;
  delete from public.classes where id = p_class_id;
  return json_build_object('ok', true, 'name', v_name,
    'students_unenrolled', v_students, 'attendance_deleted', v_att);
end $$;
grant execute on function public.delete_class_cascade(bigint) to authenticated;

-- Limpar eletiva/especial: tira alunos e chamada, mantém a turma
-- e não mexe na turma regular de ninguém.
create or replace function public.clear_special_class(p_class_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare v_kind text; v_members int; v_att int;
begin
  if not public.is_adm() then
    return json_build_object('ok', false,
      'error', 'Só a coordenação/ADM limpa a eletiva.');
  end if;
  select kind into v_kind from public.classes where id = p_class_id;
  if v_kind is null then
    return json_build_object('ok', false, 'error', 'Turma não encontrada.');
  end if;
  if v_kind <> 'especial' then
    return json_build_object('ok', false,
      'error', 'Limpar é só para eletiva/turma especial. Turma regular: use Excluir turma.');
  end if;
  delete from public.special_class_students where class_id = p_class_id;
  get diagnostics v_members = row_count;
  delete from public.attendance where class_id = p_class_id;
  get diagnostics v_att = row_count;
  return json_build_object('ok', true,
    'members_removed', v_members, 'attendance_deleted', v_att);
end $$;
grant execute on function public.clear_special_class(bigint) to authenticated;

notify pgrst, 'reload schema';

-- ===== Pacote 27/12/2026 (atualizar-2026-12-27g) =====
-- ============================================================
-- Permanência Ativa — pacote 27/12/2026 (atualizar-2026-12-27g)
-- Acompanhamento pedagógico / notificação ao professor:
--  * Devolutiva completa ao professor (seções + combinados de
--    mediação), semelhante à impressão — não só "Tópicos".
--  * Combinados de mediação: metodologias ativas, atenção
--    individualizada, recuperação contínua, projetos, aulas
--    expositivas.
--  * Avaliação 0 a 5 (prestativo/colaborativo, mediador,
--    entrega sem atrasos, pontual, trabalho em equipe,
--    projetos/inovação, convivência) com opção de aparecer
--    ou não para o professor (evaluation_visible).
--  * Devolutiva do professor: comentário de resposta.
--  * "Advertência" ao professor vira "notificação" na tela
--    (colunas sent_to_teacher etc. mantidas, sem perda).
-- Professor NUNCA recebe postura, detalhe (observação escrita)
-- nem observações da coordenação; avaliação oculta também não.
-- Idempotente: pode rodar de novo. SQL Editor -> Correr/Run.
-- ============================================================

alter table public.pedagogical_followups
  add column if not exists mediation_options text not null default '';
alter table public.pedagogical_followups
  add column if not exists evaluation jsonb not null default '{}'::jsonb;
alter table public.pedagogical_followups
  add column if not exists evaluation_visible boolean not null default false;
alter table public.pedagogical_followups
  add column if not exists teacher_comment text not null default '';
alter table public.pedagogical_followups
  add column if not exists teacher_comment_at timestamptz;

-- View do professor: parte pública completa. Avaliação só
-- quando evaluation_visible; senão sobe '{}' vazio.
drop view if exists public.pedagogical_teacher_notices cascade;
create or replace view public.pedagogical_teacher_notices as
select f.id, f.teacher_id, f.date, f.topics, f.signal,
       f.sections, f.mediation_options,
       case when f.evaluation_visible then f.evaluation
            else '{}'::jsonb end as evaluation,
       f.evaluation_visible,
       f.compliance, f.compliance_sent,
       f.teacher_comment, f.teacher_comment_at,
       f.author_name, f.sent_teacher_at, f.teacher_ack_at, f.created_at
from public.pedagogical_followups f
where f.sent_to_teacher
  and (public.is_adm()
       or (f.teacher_id = auth.uid()
           and exists (select 1 from public.profiles p
                        where p.id = auth.uid() and p.role = 'professor')));
grant select on public.pedagogical_teacher_notices to authenticated;
revoke all on public.pedagogical_teacher_notices from anon;

-- Devolutiva do professor: só o dono da notificação enviada
-- comenta; não altera nenhum outro campo do registro.
create or replace function public.teacher_comment_pedagogical(
  p_id bigint, p_comment text)
returns json language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  if coalesce(trim(p_comment), '') = '' then
    return json_build_object('ok', false,
      'error', 'Escreva o comentário da devolutiva antes de enviar.');
  end if;
  update public.pedagogical_followups
     set teacher_comment = trim(p_comment),
         teacher_comment_at = now(),
         updated_at = now()
   where id = p_id
     and teacher_id = auth.uid()
     and sent_to_teacher;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return json_build_object('ok', false,
      'error', 'Notificação não encontrada para o seu usuário.');
  end if;
  return json_build_object('ok', true);
end $$;
grant execute on function public.teacher_comment_pedagogical(bigint, text)
  to authenticated;

notify pgrst, 'reload schema';
-- ============================================================
-- Permanência Ativa — pacote 28/12/2026 (atualizar-2026-12-28)
--  * Papéis novos: 'gestor' (amplo) e 'coordenador_turno'
--    (como coordenação). Ambos entram em is_adm(), então herdam
--    as políticas existentes de coordenação/ADM (turmas,
--    advertências, Conselho, usuários exceto ADM). Só o ADM de
--    verdade continua em is_super_adm() (criar/remover ADM).
--  * Tabelas: mediações com professores, horários de aula,
--    faltas de professor, documentos da escola, mensagens
--    internas (chat), reuniões com liderança, saídas seguras,
--    tentativas de contato, modelos de mensagem e tokens de
--    resposta sim/não (link público de uso único).
--  * Bucket privado 'documentos-escola'.
-- Idempotente: pode rodar de novo sem apagar dados.
-- SQL Editor do Supabase -> cole o arquivo inteiro -> Correr/Run.
-- ============================================================

-- ---------- Papéis gestor / coordenador_turno ----------
-- Mesmo padrão do pacote da secretaria: derruba os checks de
-- role existentes e recria com a lista completa.
alter table public.invited_users
  add column if not exists role2 text not null default '';
do $$
declare c record;
begin
  for c in
    select conname, conrelid::regclass as tbl
      from pg_constraint
     where conrelid in ('public.profiles'::regclass,
                        'public.invited_users'::regclass,
                        'public.user_roles'::regclass)
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%role%'
       and pg_get_constraintdef(oid) ilike '%professor%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('adm','gestor','coordenacao','coordenador_turno',
                  'professor','secretaria','protecao','responsavel'));
alter table public.invited_users
  add constraint invited_users_role_check
  check (role in ('adm','gestor','coordenacao','coordenador_turno',
                  'professor','secretaria','protecao','responsavel'));
alter table public.invited_users
  add constraint invited_users_role2_check
  check (role2 in ('','adm','gestor','coordenacao','coordenador_turno',
                   'professor','secretaria','protecao','responsavel'));
alter table public.user_roles
  add constraint user_roles_role_check
  check (role in ('adm','gestor','coordenacao','coordenador_turno',
                  'professor','secretaria','protecao','responsavel'));

-- ---------- Quem é quem (helpers atualizados) ----------
-- is_adm = nível coordenação para cima: ADM, gestor (amplo),
-- coordenação e coordenador de turno.
create or replace function public.is_adm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','gestor','coordenacao',
                                'coordenador_turno'))
$$;
-- Gestor (e o ADM, que passa em tudo): para travas só de gestão.
create or replace function public.is_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role in ('adm','gestor'))
$$;
create or replace function public.is_secretaria() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'secretaria')
$$;
create or replace function public.is_coord_adm_secretaria() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','gestor','coordenacao',
                                'coordenador_turno','secretaria'))
$$;
create or replace function public.is_school_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid()
                   and role in ('adm','gestor','coordenacao',
                                'coordenador_turno','professor',
                                'secretaria'))
$$;
-- Gestor e coordenador de turno têm todos os módulos, como a
-- coordenação; professor/secretaria seguem no padrão de antes.
create or replace function public.has_module_perm(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.role in ('adm','gestor','coordenacao','coordenador_turno')
        then true
      when p.permissions is not null
           and jsonb_typeof(p.permissions -> p_key) = 'boolean'
        then (p.permissions ->> p_key)::boolean
      when p.role = 'professor' then p_key not in
        ('alerta','provas','advertencias','conselho','redeprotecao',
         'atestados','importar','usuarios','professores','pedagogico',
         'acompanhamentos','portalpais','atrasados','corredor',
         'whatsapp_familias','retorno_responsavel')
      when p.role = 'secretaria' then p_key not in
        ('usuarios','professores','pedagogico','acompanhamento',
         'acompanhamentos','recados','recadosturma','atrasados','corredor')
      else false end
    from public.profiles p where p.id = auth.uid()
  ), false)
$$;
grant execute on function public.is_adm() to authenticated;
grant execute on function public.is_gestor() to authenticated;
grant execute on function public.is_secretaria() to authenticated;
grant execute on function public.is_coord_adm_secretaria() to authenticated;
grant execute on function public.is_school_staff() to authenticated;
grant execute on function public.has_module_perm(text) to authenticated;

-- ---------- Tabelas novas ----------
-- Mediação com professor: só nível coordenação (is_adm).
-- Professor NÃO lê nem escreve (nem a própria mediação aqui;
-- a devolutiva dele continua em pedagogical_followups).
create table if not exists public.teacher_mediations (
  id bigint generated always as identity primary key,
  teacher_profile_id uuid references public.profiles(id) on delete set null,
  teacher_name text not null default '',
  class_id bigint references public.classes(id) on delete set null,
  date date not null default current_date,
  topics text not null default '',
  detail text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists teacher_mediations_date_idx
  on public.teacher_mediations (date desc, teacher_profile_id);

-- Horário de aula: equipe lê, coordenação/ADM escreve.
create table if not exists public.schedule_entries (
  id bigint generated always as identity primary key,
  teacher_name text not null default '',
  teacher_profile_id uuid references public.profiles(id) on delete set null,
  class_id bigint references public.classes(id) on delete set null,
  weekday int not null default 1 check (weekday between 0 and 7),
  time_start time,
  time_end time,
  subject text not null default '',
  shift text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists schedule_entries_class_idx
  on public.schedule_entries (class_id, weekday, time_start);

-- Falta de professor: só nível coordenação (is_adm).
create table if not exists public.teacher_absences (
  id bigint generated always as identity primary key,
  teacher_name text not null default '',
  teacher_profile_id uuid references public.profiles(id) on delete set null,
  class_id bigint references public.classes(id) on delete set null,
  date date not null default current_date,
  lessons_lost int not null default 0 check (lessons_lost >= 0),
  reason text not null default '',
  replacement_suggestion text not null default '',
  status text not null default 'registrada',
  created_at timestamptz not null default now()
);
create index if not exists teacher_absences_date_idx
  on public.teacher_absences (date desc, teacher_profile_id);

-- Documento da escola (arquivo no bucket documentos-escola):
-- equipe lê, coordenação/ADM escreve.
create table if not exists public.school_documents (
  id bigint generated always as identity primary key,
  title text not null default '',
  kind text not null default '',
  storage_path text not null default '',
  version text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- Mensagem interna (chat): só remetente e destinatário.
create table if not exists public.internal_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null default '',
  body text not null default '',
  student_id bigint references public.students(id) on delete set null,
  kind text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists internal_messages_recipient_idx
  on public.internal_messages (recipient_id, read_at, created_at desc);
create index if not exists internal_messages_sender_idx
  on public.internal_messages (sender_id, created_at desc);

-- Reunião com liderança de turma: equipe lê/escreve.
create table if not exists public.leadership_meetings (
  id bigint generated always as identity primary key,
  date date not null default current_date,
  class_id bigint references public.classes(id) on delete set null,
  leader_name text not null default '',
  kind text not null default 'topico'
    check (kind in ('reclamacao','elogio','topico')),
  detail text not null default '',
  status text not null default 'registrada',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists leadership_meetings_class_idx
  on public.leadership_meetings (class_id, date desc);

-- Saída segura do aluno: equipe lê/escreve.
create table if not exists public.safe_exits (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  class_id bigint references public.classes(id) on delete set null,
  date date not null default current_date,
  exit_time text not null default '',
  reason text not null default '',
  detail text not null default '',
  contact_name text not null default '',
  contact_phone text not null default '',
  confirmed_by text not null default '',
  status text not null default 'registrada',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists safe_exits_student_idx
  on public.safe_exits (student_id, date desc);

-- Tentativa de contato com a família: equipe registra;
-- leitura geral só coordenação/ADM e secretaria (quem registrou
-- também lê o próprio registro, p/ o insert retornar a linha).
create table if not exists public.contact_attempts (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  channel text not null default 'whatsapp'
    check (channel in ('whatsapp','ligacao')),
  phone text not null default '',
  context text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists contact_attempts_student_idx
  on public.contact_attempts (student_id, created_at desc);

-- Modelo de mensagem (WhatsApp etc.): equipe lê, coord./ADM escreve.
create table if not exists public.message_templates (
  key text primary key,
  body text not null default '',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

-- Token de resposta sim/não (link p/ família): coordenação/ADM e
-- secretaria criam/leem; a resposta entra só pela RPC pública
-- answer_response(), uma única vez. Anônimo NÃO lê a tabela.
create table if not exists public.response_tokens (
  token text primary key default gen_random_uuid()::text,
  student_id bigint not null references public.students(id) on delete cascade,
  context text not null default '',
  answer text not null default '' check (answer in ('','sim','nao')),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists response_tokens_student_idx
  on public.response_tokens (student_id, created_at desc);

-- ---------- RLS ----------
alter table public.teacher_mediations enable row level security;
alter table public.schedule_entries enable row level security;
alter table public.teacher_absences enable row level security;
alter table public.school_documents enable row level security;
alter table public.internal_messages enable row level security;
alter table public.leadership_meetings enable row level security;
alter table public.safe_exits enable row level security;
alter table public.contact_attempts enable row level security;
alter table public.message_templates enable row level security;
alter table public.response_tokens enable row level security;

drop policy if exists teacher_mediations_adm on public.teacher_mediations;
create policy teacher_mediations_adm on public.teacher_mediations
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists teacher_absences_adm on public.teacher_absences;
create policy teacher_absences_adm on public.teacher_absences
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists schedule_entries_staff_read on public.schedule_entries;
create policy schedule_entries_staff_read on public.schedule_entries
  for select to authenticated using (public.is_school_staff());
drop policy if exists schedule_entries_adm_write on public.schedule_entries;
create policy schedule_entries_adm_write on public.schedule_entries
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists school_documents_staff_read on public.school_documents;
create policy school_documents_staff_read on public.school_documents
  for select to authenticated using (public.is_school_staff());
drop policy if exists school_documents_adm_write on public.school_documents;
create policy school_documents_adm_write on public.school_documents
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists leadership_meetings_staff on public.leadership_meetings;
create policy leadership_meetings_staff on public.leadership_meetings
  for all to authenticated
  using (public.is_school_staff()) with check (public.is_school_staff());

drop policy if exists safe_exits_staff on public.safe_exits;
create policy safe_exits_staff on public.safe_exits
  for all to authenticated
  using (public.is_school_staff()) with check (public.is_school_staff());

drop policy if exists internal_messages_read on public.internal_messages;
create policy internal_messages_read on public.internal_messages
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists internal_messages_insert on public.internal_messages;
create policy internal_messages_insert on public.internal_messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_school_staff());
-- Destinatário marca como lida (read_at); remetente edita a sua.
drop policy if exists internal_messages_update on public.internal_messages;
create policy internal_messages_update on public.internal_messages
  for update to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid())
  with check (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists internal_messages_delete on public.internal_messages;
create policy internal_messages_delete on public.internal_messages
  for delete to authenticated
  using (sender_id = auth.uid());

drop policy if exists contact_attempts_insert on public.contact_attempts;
create policy contact_attempts_insert on public.contact_attempts
  for insert to authenticated
  with check (public.is_school_staff()
              and (created_by is null or created_by = auth.uid()
                   or public.is_adm()));
drop policy if exists contact_attempts_read on public.contact_attempts;
create policy contact_attempts_read on public.contact_attempts
  for select to authenticated
  using (public.is_adm() or public.is_secretaria()
         or created_by = auth.uid());
drop policy if exists contact_attempts_adm on public.contact_attempts;
create policy contact_attempts_adm on public.contact_attempts
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists message_templates_staff_read on public.message_templates;
create policy message_templates_staff_read on public.message_templates
  for select to authenticated using (public.is_school_staff());
drop policy if exists message_templates_adm_write on public.message_templates;
create policy message_templates_adm_write on public.message_templates
  for all to authenticated
  using (public.is_adm()) with check (public.is_adm());

drop policy if exists response_tokens_read on public.response_tokens;
create policy response_tokens_read on public.response_tokens
  for select to authenticated
  using (public.is_adm() or public.is_secretaria());
drop policy if exists response_tokens_insert on public.response_tokens;
create policy response_tokens_insert on public.response_tokens
  for insert to authenticated
  with check (public.is_adm() or public.is_secretaria());
drop policy if exists response_tokens_delete_adm on public.response_tokens;
create policy response_tokens_delete_adm on public.response_tokens
  for delete to authenticated
  using (public.is_adm());

grant select, insert, update, delete on
  public.teacher_mediations, public.schedule_entries,
  public.teacher_absences, public.school_documents,
  public.internal_messages, public.leadership_meetings,
  public.safe_exits, public.contact_attempts,
  public.message_templates
  to authenticated;
-- response_tokens sem update direto: resposta só pela RPC.
grant select, insert, delete on public.response_tokens to authenticated;
revoke all on
  public.teacher_mediations, public.schedule_entries,
  public.teacher_absences, public.school_documents,
  public.internal_messages, public.leadership_meetings,
  public.safe_exits, public.contact_attempts,
  public.message_templates, public.response_tokens
  from anon;

-- ---------- RPC pública: responder sim/não uma única vez ----------
create or replace function public.answer_response(
  p_token text, p_answer text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_answer text := lower(trim(coalesce(p_answer, '')));
  v_count int;
begin
  if v_answer = 'não' then v_answer := 'nao'; end if;
  if v_answer not in ('sim','nao') then
    return json_build_object('ok', false,
      'error', 'Resposta inválida. Use sim ou não.');
  end if;
  if coalesce(trim(p_token), '') = '' then
    return json_build_object('ok', false,
      'error', 'Link inválido ou já respondido.');
  end if;
  update public.response_tokens
     set answer = v_answer, answered_at = now()
   where token = trim(p_token)
     and answered_at is null
     and answer = '';
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return json_build_object('ok', false,
      'error', 'Link inválido ou já respondido.');
  end if;
  return json_build_object('ok', true, 'answer', v_answer);
end $$;
revoke all on function public.answer_response(text, text) from public;
grant execute on function public.answer_response(text, text)
  to anon, authenticated;

-- ---------- Bucket privado dos documentos da escola ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos-escola', 'documentos-escola', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp',
              'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'text/plain','text/csv'])
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types =
        array['application/pdf','image/jpeg','image/png','image/webp',
              'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'text/plain','text/csv'];

drop policy if exists documentos_escola_read on storage.objects;
create policy documentos_escola_read on storage.objects
  for select to authenticated
  using (bucket_id = 'documentos-escola' and public.is_school_staff());
drop policy if exists documentos_escola_insert_adm on storage.objects;
create policy documentos_escola_insert_adm on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documentos-escola' and public.is_adm());
drop policy if exists documentos_escola_update_adm on storage.objects;
create policy documentos_escola_update_adm on storage.objects
  for update to authenticated
  using (bucket_id = 'documentos-escola' and public.is_adm())
  with check (bucket_id = 'documentos-escola' and public.is_adm());
drop policy if exists documentos_escola_delete_adm on storage.objects;
create policy documentos_escola_delete_adm on storage.objects
  for delete to authenticated
  using (bucket_id = 'documentos-escola' and public.is_adm());

-- ---------- Realtime (chat, saída segura, resposta do link) ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication
              where pubname = 'supabase_realtime') then
    foreach t in array array['internal_messages','safe_exits',
                             'response_tokens'] loop
      begin
        execute format(
          'alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================
-- 28/12/2026 (3ª rodada, URGENTE) — chat responde + senha 1x só
-- Causas: (1) convites-semente recriados a cada CORRIGIR e o
-- claim_invite reaplicava must_change_password=true em quem já
-- tinha perfil -> pedia troca de senha a cada entrada; e ainda
-- apagava convite com código de reset ainda não usado.
-- (2) chat dependia só de insert direto/RLS e permissão salva
-- antiga podia bloquear o módulo. Agora: RPC própria de envio/
-- leitura, chat sempre liberado p/ equipe, diretório seguro.
-- Idempotente.
-- ============================================================

-- Quem já tem perfil ativo já escolheu senha (código/1º acesso):
-- nunca mais pedir troca a cada entrada.
update public.profiles
   set must_change_password = false, password_reset_requested_at = null
 where coalesce(active, true) and must_change_password;

-- Chat liberado p/ toda equipe mesmo se permissão salva antiga dizia não.
update public.profiles
   set permissions = coalesce(permissions, '{}'::jsonb) || '{"chat": true}'::jsonb
 where role in ('adm','gestor','coordenacao','coordenador_turno','professor','secretaria')
   and permissions is not null
   and coalesce((permissions ->> 'chat')::boolean, true) = false;

-- claim_invite: perfil existente NUNCA volta a must_change=true;
-- convite com código ainda válido não é aplicado nem apagado no
-- login comum (só no resgate com código, p_password_chosen=true).
create or replace function public.claim_invite_for(
  p_user_id uuid, p_email text, p_password_chosen boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(p_email, ''));
  v_invite record;
  v_current_role text;
  v_has_profile boolean;
begin
  if p_user_id is null or v_email = '' then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  select * into v_invite from public.invited_users where lower(email) = v_email;
  if not found then
    return json_build_object('ok', false, 'error', 'Nenhum convite para este e-mail.');
  end if;
  select role into v_current_role from public.profiles where id = p_user_id;
  v_has_profile := found;
  if v_has_profile and not p_password_chosen
     and v_invite.access_code_hash is not null
     and v_invite.access_code_used_at is null
     and (v_invite.access_code_expires_at is null
          or v_invite.access_code_expires_at > now()) then
    return json_build_object('ok', false, 'pending_code', true,
      'error', 'Convite aguardando código de acesso.');
  end if;
  if v_current_role = 'adm' and v_invite.role <> 'adm'
     and coalesce(v_invite.role2, '') <> 'adm' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
    if coalesce(v_invite.role2, '') <> '' then
      insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
      values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
              v_invite.unit_id, coalesce(v_invite.all_classes, false))
      on conflict (profile_id, role, shift) do nothing;
    end if;
    delete from public.invited_users where id = v_invite.id;
    return json_build_object('ok', true, 'role', 'adm', 'kept_adm', true);
  end if;
  insert into public.profiles (id, email, name, role, active_role, subject,
                               unit_id, must_change_password, all_classes,
                               active, permissions)
  values (p_user_id, v_email, coalesce(v_invite.name, ''), v_invite.role,
          v_invite.role, coalesce(v_invite.subject, ''), v_invite.unit_id,
          case when p_password_chosen then false
               else coalesce(v_invite.must_change_password, true) end,
          coalesce(v_invite.all_classes, false), true, v_invite.permissions)
  on conflict (id) do update
    set email = excluded.email,
        name = case when excluded.name <> '' then excluded.name
                    else public.profiles.name end,
        role = excluded.role,
        active_role = excluded.role,
        subject = case when excluded.subject <> '' then excluded.subject
                       else public.profiles.subject end,
        unit_id = coalesce(excluded.unit_id, public.profiles.unit_id),
        must_change_password = case when p_password_chosen then false
                                    else public.profiles.must_change_password end,
        all_classes = excluded.all_classes,
        permissions = coalesce(excluded.permissions,
                               public.profiles.permissions),
        active = true;
  insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
  values (p_user_id, v_invite.role, coalesce(v_invite.shift, ''),
          v_invite.unit_id, coalesce(v_invite.all_classes, false))
  on conflict (profile_id, role, shift) do update
    set unit_id = coalesce(excluded.unit_id, public.user_roles.unit_id),
        all_classes = excluded.all_classes;
  if coalesce(v_invite.role2, '') <> '' then
    insert into public.user_roles (profile_id, role, shift, unit_id, all_classes)
    values (p_user_id, v_invite.role2, coalesce(v_invite.shift2, ''),
            v_invite.unit_id, coalesce(v_invite.all_classes, false))
    on conflict (profile_id, role, shift) do nothing;
  end if;
  insert into public.teacher_classes (profile_id, class_id)
  select p_user_id, c.id from public.classes c
   where c.id = any (coalesce(v_invite.class_ids, '{}'))
  on conflict do nothing;
  delete from public.invited_users where id = v_invite.id;
  return json_build_object('ok', true, 'role', v_invite.role);
end $$;
revoke all on function public.claim_invite_for(uuid, text, boolean)
  from public, anon, authenticated;

-- Limpar a flag após trocar a senha: RPC do próprio usuário
-- (não depende de policy de update em profiles).
create or replace function public.clear_must_change_password()
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  update public.profiles
     set must_change_password = false, password_reset_requested_at = null
   where id = auth.uid();
  return json_build_object('ok', true);
end $$;
revoke all on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;

-- Chat: diretório seguro + envio/leitura por RPC (todos os perfis
-- da equipe, inclusive professor; proteção/responsável fora).
create or replace function public.chat_directory()
returns table (id uuid, name text, email text, role text,
               subject text, unit_id bigint, active boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.email, p.role, p.subject, p.unit_id, p.active
    from public.profiles p
   where public.is_school_staff()
     and coalesce(p.active, true)
     and p.role in ('adm','gestor','coordenacao','coordenador_turno',
                    'professor','secretaria')
   order by p.name, p.email
$$;
revoke all on function public.chat_directory() from public, anon;
grant execute on function public.chat_directory() to authenticated;

create or replace function public.send_chat_message(
  p_recipient_id uuid, p_body text)
returns json language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null or not public.is_school_staff() then
    return json_build_object('ok', false,
      'error', 'Só a equipe da escola usa o chat interno.');
  end if;
  if v_body = '' then
    return json_build_object('ok', false, 'error', 'Escreva a mensagem primeiro.');
  end if;
  if p_recipient_id is null or p_recipient_id = auth.uid()
     or not exists (select 1 from public.profiles p
                     where p.id = p_recipient_id
                       and coalesce(p.active, true)
                       and p.role in ('adm','gestor','coordenacao',
                         'coordenador_turno','professor','secretaria')) then
    return json_build_object('ok', false,
      'error', 'Escolha um usuário ativo da equipe para conversar.');
  end if;
  insert into public.internal_messages (sender_id, recipient_id, body, kind)
  values (auth.uid(), p_recipient_id, left(v_body, 4000), 'chat')
  returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.send_chat_message(uuid, text) from public, anon;
grant execute on function public.send_chat_message(uuid, text) to authenticated;

create or replace function public.mark_chat_read(p_sender_id uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Faça login primeiro.');
  end if;
  update public.internal_messages set read_at = now()
   where recipient_id = auth.uid() and sender_id = p_sender_id
     and read_at is null;
  return json_build_object('ok', true);
end $$;
revoke all on function public.mark_chat_read(uuid) from public, anon;
grant execute on function public.mark_chat_read(uuid) to authenticated;

alter table public.internal_messages enable row level security;
drop policy if exists internal_messages_read on public.internal_messages;
create policy internal_messages_read on public.internal_messages
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists internal_messages_insert on public.internal_messages;
create policy internal_messages_insert on public.internal_messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_school_staff()
              and exists (select 1 from public.profiles p
                           where p.id = recipient_id
                             and coalesce(p.active, true)
                             and p.role in ('adm','gestor','coordenacao',
                               'coordenador_turno','professor','secretaria')));
drop policy if exists internal_messages_update on public.internal_messages;
create policy internal_messages_update on public.internal_messages
  for update to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid())
  with check (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists internal_messages_delete on public.internal_messages;
create policy internal_messages_delete on public.internal_messages
  for delete to authenticated using (sender_id = auth.uid());
grant select, insert, update, delete on public.internal_messages to authenticated;
revoke all on public.internal_messages from anon;

-- has_module_perm: chat sempre liberado p/ equipe.
create or replace function public.has_module_perm(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.role in ('adm','gestor','coordenacao','coordenador_turno')
        then true
      when p_key = 'chat' and p.role in ('professor','secretaria')
        then true
      when p.permissions is not null
           and jsonb_typeof(p.permissions -> p_key) = 'boolean'
        then (p.permissions ->> p_key)::boolean
      when p.role = 'professor' then p_key not in
        ('alerta','provas','advertencias','conselho','redeprotecao',
         'atestados','importar','usuarios','professores','pedagogico',
         'acompanhamentos','portalpais','atrasados','corredor',
         'whatsapp_familias','retorno_responsavel','mediacaoprof',
         'controle','saidasegura')
      when p.role = 'secretaria' then p_key not in
        ('usuarios','professores','pedagogico','acompanhamento',
         'acompanhamentos','recados','recadosturma','atrasados','corredor')
      else false end
    from public.profiles p where p.id = auth.uid()
  ), false)
$$;
grant execute on function public.has_module_perm(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.internal_messages';
    exception when duplicate_object then null; end;
  end if;
end $$;

notify pgrst, 'reload schema';
