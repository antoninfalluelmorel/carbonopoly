-- Les corrections de l'animateur passent par la file d'actions, pour que seul
-- l'onglet qui fait tourner le moteur de règles écrive l'état de la partie.
alter table public.actions add column if not exists from_host boolean not null default false;

create or replace function public.host_submit_action(p_game uuid, p_token text, p_team uuid, p_payload jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform public._check_host(p_game, p_token);
  if not exists (select 1 from public.teams t where t.id = p_team and t.game_id = p_game) then
    raise exception 'Équipe inconnue';
  end if;
  if jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 4000 then
    raise exception 'Action invalide';
  end if;
  insert into public.actions (game_id, team_id, payload, from_host)
    values (p_game, p_team, p_payload, true) returning id into v_id;
  return v_id;
end $$;

create or replace function public.host_load(p_game uuid, p_token text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._check_host(p_game, p_token);
  return jsonb_build_object(
    'state', (select s.state from public.game_secrets s where s.game_id = p_game),
    'pending', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'team_id', a.team_id, 'payload', a.payload,
                                            'from_host', a.from_host, 'created_at', a.created_at) order by a.id)
          from public.actions a where a.game_id = p_game and not a.processed), '[]'::jsonb),
    'pins', coalesce((
        select jsonb_object_agg(s.team_id, s.pin) from public.team_secrets s
          join public.teams t on t.id = s.team_id where t.game_id = p_game), '{}'::jsonb)
  );
end $$;

revoke all on function public.host_submit_action(uuid, text, uuid, jsonb) from public;
grant execute on function public.host_submit_action(uuid, text, uuid, jsonb) to anon, authenticated;
