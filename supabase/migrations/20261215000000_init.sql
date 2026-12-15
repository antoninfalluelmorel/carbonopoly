-- Carbonopoly : schéma de l'outil d'aide à la partie.
-- Pas de compte utilisateur : l'animateur et chaque équipe reçoivent un jeton secret
-- (gardé dans le navigateur). Toutes les écritures passent par des fonctions qui
-- vérifient ce jeton. Les tables privées ne sont lisibles par personne en direct.

create extension if not exists pgcrypto with schema extensions;

create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  status text not null default 'lobby' check (status in ('lobby','playing','finished')),
  public_state jsonb not null default '{}'::jsonb,
  version integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.game_secrets (
  game_id uuid primary key references public.games(id) on delete cascade,
  host_token_hash text not null,
  state jsonb not null default '{}'::jsonb
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  name text not null,
  players text[] not null default '{}',
  seat integer not null,
  color text not null,
  created_at timestamptz not null default now(),
  unique (game_id, seat),
  unique (game_id, name)
);

create table public.team_secrets (
  team_id uuid primary key references public.teams(id) on delete cascade,
  pin text not null,
  view jsonb not null default '{}'::jsonb
);

-- Un jeton par appareil connecté à une équipe
create table public.team_devices (
  token_hash text primary key,
  team_id uuid not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.actions (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  payload jsonb not null,
  processed boolean not null default false,
  result text,
  created_at timestamptz not null default now()
);
create index actions_pending_idx on public.actions (game_id) where not processed;
create index actions_team_idx on public.actions (team_id);
create index teams_game_idx on public.teams (game_id);
create index team_devices_team_idx on public.team_devices (team_id);

alter table public.games enable row level security;
alter table public.game_secrets enable row level security;
alter table public.teams enable row level security;
alter table public.team_secrets enable row level security;
alter table public.team_devices enable row level security;
alter table public.actions enable row level security;

-- Lecture publique des seules tables publiques (nom, code, phase, carbone de chaque équipe…)
create policy "games are readable" on public.games for select to anon, authenticated using (true);
create policy "teams are readable" on public.teams for select to anon, authenticated using (true);

create or replace function public._hash(t text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(t, 'sha256'), 'hex')
$$;

create or replace function public._check_host(p_game uuid, p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.game_secrets s
                  where s.game_id = p_game and s.host_token_hash = public._hash(p_token)) then
    raise exception 'Accès animateur refusé';
  end if;
end $$;

create or replace function public._check_team(p_team uuid, p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select t.game_id into g from public.teams t
    join public.team_devices d on d.team_id = t.id
   where t.id = p_team and d.token_hash = public._hash(p_token);
  if g is null then raise exception 'Accès équipe refusé'; end if;
  return g;
end $$;

-- Animateur : créer une session
create or replace function public.create_game(p_name text)
returns table (game_id uuid, code text, host_token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Nom de session requis'; end if;
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.games g where g.code = v_code);
  end loop;
  insert into public.games (code, name) values (v_code, left(trim(p_name), 80)) returning id into v_id;
  insert into public.game_secrets (game_id, host_token_hash) values (v_id, public._hash(v_token));
  return query select v_id, v_code, v_token;
end $$;

-- Équipe : créer sa briqueterie dans une session (salon uniquement)
create or replace function public.join_game(p_code text, p_team_name text, p_player text)
returns table (game_id uuid, team_id uuid, team_token text, pin text)
language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games;
  v_seat int;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_pin text := lpad((floor(random() * 10000))::int::text, 4, '0');
  v_team uuid;
  colors text[] := array['#c8553d','#2f8f6b','#3a6ea5','#c99a1a'];
begin
  select * into v_game from public.games g where g.code = upper(trim(p_code));
  if v_game.id is null then raise exception 'Aucune session avec ce code'; end if;
  if v_game.status <> 'lobby' then
    raise exception 'La partie a déjà commencé : rejoignez votre équipe avec son code PIN';
  end if;
  if coalesce(trim(p_team_name), '') = '' then raise exception 'Nom de briqueterie requis'; end if;
  if (select count(*) from public.teams t where t.game_id = v_game.id) >= 4 then
    raise exception 'La session est complète (4 équipes)';
  end if;
  select min(s) into v_seat from generate_series(0, 3) s
   where s not in (select t.seat from public.teams t where t.game_id = v_game.id);
  begin
    insert into public.teams (game_id, name, players, seat, color)
      values (v_game.id, left(trim(p_team_name), 40),
              array_remove(array[left(trim(coalesce(p_player, '')), 30)], ''), v_seat, colors[v_seat + 1])
      returning id into v_team;
  exception when unique_violation then
    raise exception 'Une briqueterie porte déjà ce nom dans la session';
  end;
  insert into public.team_secrets (team_id, pin) values (v_team, v_pin);
  insert into public.team_devices (token_hash, team_id) values (public._hash(v_token), v_team);
  update public.games set version = version + 1 where id = v_game.id;
  return query select v_game.id, v_team, v_token, v_pin;
end $$;

-- Coéquipier : rejoindre une équipe existante avec son code PIN (à tout moment)
create or replace function public.join_team(p_code text, p_team uuid, p_pin text, p_player text)
returns table (game_id uuid, team_id uuid, team_token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_game uuid;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  select t.game_id into v_game from public.teams t
    join public.team_secrets s on s.team_id = t.id
    join public.games g on g.id = t.game_id
   where t.id = p_team and s.pin = trim(p_pin) and g.code = upper(trim(p_code));
  if v_game is null then raise exception 'Code PIN incorrect'; end if;
  insert into public.team_devices (token_hash, team_id) values (public._hash(v_token), p_team);
  if coalesce(trim(p_player), '') <> '' then
    update public.teams set players = array_append(players, left(trim(p_player), 30))
     where id = p_team and not (left(trim(p_player), 30) = any(players)) and cardinality(players) < 6;
  end if;
  update public.games set version = version + 1 where id = v_game;
  return query select v_game, p_team, v_token;
end $$;

-- Équipe : lire sa vue privée (trésorerie, stock, cartes en main…)
create or replace function public.get_team_view(p_team uuid, p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._check_team(p_team, p_token);
  return (select s.view || jsonb_build_object('pin', s.pin) from public.team_secrets s where s.team_id = p_team);
end $$;

-- Équipe : envoyer une décision (traitée par le navigateur de l'animateur)
create or replace function public.submit_action(p_team uuid, p_token text, p_payload jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare g uuid; v_id bigint;
begin
  g := public._check_team(p_team, p_token);
  if jsonb_typeof(p_payload) <> 'object' or p_payload->>'type' is null then
    raise exception 'Action invalide';
  end if;
  if octet_length(p_payload::text) > 4000 then raise exception 'Action trop volumineuse'; end if;
  if (select count(*) from public.actions a where a.game_id = g and not a.processed) > 200 then
    raise exception 'Trop d''actions en attente, patientez quelques secondes';
  end if;
  insert into public.actions (game_id, team_id, payload) values (g, p_team, p_payload) returning id into v_id;
  return v_id;
end $$;

-- Animateur : lire l'état complet, les actions en attente et les codes PIN
create or replace function public.host_load(p_game uuid, p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._check_host(p_game, p_token);
  return jsonb_build_object(
    'state', (select s.state from public.game_secrets s where s.game_id = p_game),
    'pending', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'team_id', a.team_id, 'payload', a.payload,
                                            'created_at', a.created_at) order by a.id)
          from public.actions a where a.game_id = p_game and not a.processed), '[]'::jsonb),
    'pins', coalesce((
        select jsonb_object_agg(s.team_id, s.pin) from public.team_secrets s
          join public.teams t on t.id = s.team_id where t.game_id = p_game), '{}'::jsonb)
  );
end $$;

-- Animateur : enregistrer l'état. Le moteur de règles tourne dans son navigateur.
create or replace function public.host_save(p_game uuid, p_token text, p_status text, p_state jsonb,
                                            p_public jsonb, p_views jsonb, p_processed jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v int; k text;
begin
  perform public._check_host(p_game, p_token);
  update public.game_secrets set state = p_state where game_id = p_game;
  update public.games set public_state = p_public, status = coalesce(p_status, status), version = version + 1
   where id = p_game returning version into v;
  for k in select jsonb_object_keys(coalesce(p_views, '{}'::jsonb)) loop
    update public.team_secrets s set view = p_views->k
     where s.team_id = k::uuid
       and exists (select 1 from public.teams t where t.id = s.team_id and t.game_id = p_game);
  end loop;
  update public.actions a set processed = true, result = r.value->>'result'
    from jsonb_array_elements(coalesce(p_processed, '[]'::jsonb)) r
   where a.game_id = p_game and a.id = (r.value->>'id')::bigint;
  return v;
end $$;

-- Animateur : retirer une équipe du salon
create or replace function public.host_remove_team(p_game uuid, p_token text, p_team uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._check_host(p_game, p_token);
  if (select status from public.games where id = p_game) <> 'lobby' then
    raise exception 'La partie est déjà lancée';
  end if;
  delete from public.teams where id = p_team and game_id = p_game;
  update public.games set version = version + 1 where id = p_game;
end $$;

revoke all on function public._hash(text) from public, anon, authenticated;
revoke all on function public._check_host(uuid, text) from public, anon, authenticated;
revoke all on function public._check_team(uuid, text) from public, anon, authenticated;
revoke all on function public.create_game(text) from public;
revoke all on function public.join_game(text, text, text) from public;
revoke all on function public.join_team(text, uuid, text, text) from public;
revoke all on function public.get_team_view(uuid, text) from public;
revoke all on function public.submit_action(uuid, text, jsonb) from public;
revoke all on function public.host_load(uuid, text) from public;
revoke all on function public.host_save(uuid, text, text, jsonb, jsonb, jsonb, jsonb) from public;
revoke all on function public.host_remove_team(uuid, text, uuid) from public;
grant execute on function public.create_game(text) to anon, authenticated;
grant execute on function public.join_game(text, text, text) to anon, authenticated;
grant execute on function public.join_team(text, uuid, text, text) to anon, authenticated;
grant execute on function public.get_team_view(uuid, text) to anon, authenticated;
grant execute on function public.submit_action(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.host_load(uuid, text) to anon, authenticated;
grant execute on function public.host_save(uuid, text, text, jsonb, jsonb, jsonb, jsonb) to anon, authenticated;
grant execute on function public.host_remove_team(uuid, text, uuid) to anon, authenticated;
