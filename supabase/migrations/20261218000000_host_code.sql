-- Code animateur : il faut le connaître pour créer une session (pas de comptes).
-- Le code lui-même n'est pas dans le dépôt : seule son empreinte est rangée en base, à la main.
create table if not exists public.app_secrets (
  key text primary key,
  value_hash text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;

drop function if exists public.create_game(text);

create or replace function public.create_game(p_name text, p_host_code text)
returns table (game_id uuid, code text, host_token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if not exists (
    select 1 from public.app_secrets s
    where s.key = 'host_code' and s.value_hash = public._hash(upper(trim(coalesce(p_host_code, ''))))
  ) then
    perform pg_sleep(1); -- freine les essais au hasard
    raise exception 'Code animateur incorrect';
  end if;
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

revoke all on function public.create_game(text, text) from public;
grant execute on function public.create_game(text, text) to anon, authenticated;
