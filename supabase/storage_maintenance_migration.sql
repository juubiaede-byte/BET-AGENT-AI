-- BET AGENT AI storage monitor and explicit cleanup RPC.
-- Run once in Supabase SQL Editor. No automatic deletion is installed.
create or replace function public.bet_agent_storage_maintenance(p_action text,p_scope text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_size bigint; v_tracked bigint:=0; v_total bigint; v_del bigint; v_done bigint;
 v_table text; v_order text; v_tables jsonb:='[]'::jsonb; v_spec text[];
begin
 if p_action='stats' then
  select pg_database_size(current_database()) into v_size;
  foreach v_table in array array['api_cache','api_requests','daily_reports','match_analyses','predictions'] loop
   if to_regclass('public.'||v_table) is not null then
    execute format('select pg_total_relation_size(%L::regclass)','public.'||v_table) into v_total;
    v_tracked:=v_tracked+coalesce(v_total,0);
    v_tables:=v_tables||jsonb_build_array(jsonb_build_object('table',v_table,'bytes',coalesce(v_total,0)));
   end if;
  end loop;
  return jsonb_build_object('database_size_bytes',v_size,'tracked_tables_bytes',v_tracked,'tables',v_tables,'measured_at',now());
 end if;
 if p_action not in ('preview','execute') or p_scope not in ('technical','archives') then raise exception 'Action ou catégorie invalide.'; end if;
 if p_scope='technical' then
  foreach v_spec slice 1 in array array[['api_cache','created_at'],['api_requests','requested_at'],['daily_reports','report_date']] loop
   v_table:=v_spec[1];v_order:=v_spec[2];
   if to_regclass('public.'||v_table) is null then continue; end if;
   execute format('select count(*) from public.%I',v_table) into v_total;
   v_del:=floor(coalesce(v_total,0)/2.0)::bigint;v_done:=0;
   if p_action='execute' and v_del>0 then
    execute format('delete from public.%I where ctid in (select ctid from public.%I order by %I asc nulls first,ctid asc limit $1)',v_table,v_table,v_order) using v_del;
    get diagnostics v_done=row_count;
   end if;
   v_tables:=v_tables||jsonb_build_array(jsonb_build_object('table',v_table,'total',v_total,'to_delete',v_del,'deleted',v_done));
  end loop;
 else
  foreach v_spec slice 1 in array array[['match_analyses','created_at'],['predictions','match_start']] loop
   v_table:=v_spec[1];v_order:=v_spec[2];
   if to_regclass('public.'||v_table) is null then continue; end if;
   execute format('select count(*) from public.%I',v_table) into v_total;
   v_del:=floor(coalesce(v_total,0)/2.0)::bigint;v_done:=0;
   if p_action='execute' and v_del>0 then
    execute format('delete from public.%I where ctid in (select ctid from public.%I order by %I asc nulls first,ctid asc limit $1)',v_table,v_table,v_order) using v_del;
    get diagnostics v_done=row_count;
   end if;
   v_tables:=v_tables||jsonb_build_array(jsonb_build_object('table',v_table,'total',v_total,'to_delete',v_del,'deleted',v_done));
  end loop;
 end if;
 return jsonb_build_object('scope',p_scope,'action',p_action,'tables',v_tables,'completed_at',case when p_action='execute' then to_jsonb(now()) else null end);
end;$$;
revoke all on function public.bet_agent_storage_maintenance(text,text) from public,anon,authenticated;
grant execute on function public.bet_agent_storage_maintenance(text,text) to service_role;
