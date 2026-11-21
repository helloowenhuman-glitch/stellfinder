-- Confirmed source groups are metadata only. Existing events are changed by explicit plan application.
alter table public.events add column source_title text;

create table public.event_merge_groups (
  group_key text primary key,
  source_urls text[] not null,
  source_url text not null,
  title text not null,
  source_title text not null,
  category text not null check (category in ('offline', 'performance', 'collaboration', 'goods')),
  participants text[] not null
);
alter table public.event_merge_groups enable row level security;
grant select on public.event_merge_groups to service_role;

insert into public.event_merge_groups (group_key, source_urls, source_url, title, source_title, category, participants)
select item->>'key', array(select jsonb_array_elements_text(item->'sources')),
  item->>'source', item->>'title', item->>'sourceTitle', item->>'category',
  array(select jsonb_array_elements_text(item->'participants'))
from jsonb_array_elements('[{"key":"stella-mode-on-2026","sources":["https://stellive.me/news/13865","https://stellive.me/news/13905","https://stellive.me/news/13962"],"source":"https://stellive.me/news/13865","title":"2026 STELLIVE POP-UP STELLA MODE:ON","sourceTitle":"<2026 STELLIVE POP-UP STELLA MODE:ON> is on standby","category":"offline","participants":["스텔라이브 단체"]},{"key":"everys-anniversary-2026","sources":["https://stellive.me/news/14786","https://stellive.me/news/13796","https://stellive.me/news/13805"],"source":"https://stellive.me/news/13805","title":"<스텔라이브 에버리스 1주년> 아크릴 스탠드 예약 판매 오픈!","sourceTitle":"<스텔라이브 에버리스 1주년> 아크릴 스탠드 예약 판매 오픈!","category":"goods","participants":["아야츠노 유니","사키하네 후야"]},{"key":"nana-birthday-2026","sources":["https://stellive.me/news/13047","https://stellive.me/news/13580"],"source":"https://stellive.me/news/13047","title":"2026 하나코 나나 생일 한정 굿즈 예약 판매 오픈!","sourceTitle":"2026 하나코 나나 생일 한정 굿즈 예약 판매 오픈!","category":"goods","participants":["하나코 나나"]},{"key":"fuya-birthday-2026","sources":["https://stellive.me/news/12566","https://stellive.me/news/13043"],"source":"https://stellive.me/news/12566","title":"2026 사키하네 후야 생일 한정 굿즈 예약 판매 오픈!","sourceTitle":"2026 사키하네 후야 생일 한정 굿즈 예약 판매 오픈!","category":"goods","participants":["사키하네 후야"]}]'::jsonb) as item;

create function public.event_participant_key(members text[])
returns text[] language sql immutable strict set search_path = ''
as $$ select array_agg(distinct member order by member) from unnest(members) as member $$;

create function public.event_category_priority(category text)
returns integer language sql immutable strict set search_path = ''
as $$
  select case category when 'offline' then 4 when 'performance' then 3
    when 'collaboration' then 2 when 'goods' then 1 else 0 end
$$;

create function public.event_notice_rank(title text)
returns integer language sql immutable strict set search_path = ''
as $$
  select case
    when title ~ '예약[[:space:]]*판매[[:space:]]*오픈' then 2
    when title ~ '선[[:space:]]*안내|오픈[[:space:]]*!|마감[[:space:]]*임박[[:space:]]*안내|예약[[:space:]]*방법[[:space:]]*안내|링크[[:space:]]*안내' then 0
    else 1 end
$$;

create or replace function public.upsert_calendar_events(candidates jsonb)
returns jsonb language plpgsql set search_path = ''
as $$
declare
  candidate public.events%rowtype;
  existing public.events%rowtype;
  approval public.event_merge_groups%rowtype;
  candidate_rank integer;
  existing_rank integer;
  promote boolean;
  chosen_category text;
  chosen_title text;
  chosen_source text;
  target_id uuid;
  touched_ids uuid[] := '{}';
  created_ids uuid[] := '{}';
begin
  lock table public.events in share row exclusive mode;

  for candidate in
    select populated.* from jsonb_array_elements(candidates) as entry(value)
    cross join lateral jsonb_populate_record(null::public.events, entry.value) as populated
  loop
    candidate.source_url := public.normalize_event_url(candidate.source_url);
    candidate.participants := public.event_participant_key(candidate.participants);
    candidate.source_title := coalesce(candidate.source_title, candidate.title);

    select * into approval from public.event_merge_groups
    where candidate.source_url = any(source_urls);

    candidate_rank := public.event_notice_rank(candidate.source_title);
    if approval.group_key is not null then
      candidate.participants := approval.participants;
      if candidate.source_url = approval.source_url then
        candidate.source_title := approval.source_title;
        candidate_rank := public.event_notice_rank(approval.source_title);
      else
        candidate_rank := 0;
      end if;
    end if;

    select event.* into existing from public.events as event
    where (
      public.event_participant_key(event.participants) = public.event_participant_key(candidate.participants)
      and (
        (event.start_at = candidate.start_at and event.end_at is not distinct from candidate.end_at)
        or (
          (event.source_url = candidate.source_url or candidate.source_url = any(event.links))
          and (event.start_date = (candidate.start_at at time zone 'Asia/Seoul')::date
            or event.source_title = candidate.source_title)
        )
      )
    ) or (
      public.event_participant_key(event.participants) = public.event_participant_key(candidate.participants)
      and
      public.normalize_event_title(event.title) = public.normalize_event_title(candidate.title)
      and event.start_date = (candidate.start_at at time zone 'Asia/Seoul')::date
      and event.category = candidate.category
    ) or (
      approval.group_key is not null
      and (event.source_url = any(approval.source_urls) or event.links && approval.source_urls)
    )
    order by (event.source_url = approval.source_url) desc nulls last,
      public.event_notice_rank(coalesce(event.source_title, event.title)) desc,
      (event.status = 'verified') desc, event.created_at, event.id
    limit 1;

    if found then
      existing_rank := public.event_notice_rank(coalesce(existing.source_title,
        case when existing.source_url = approval.source_url then approval.source_title end, existing.title));
      promote := candidate_rank > existing_rank
        or (candidate_rank > 0 and candidate.source_url = existing.source_url and candidate_rank >= existing_rank);
      chosen_category := existing.category;
      if public.event_category_priority(candidate.category) > public.event_category_priority(chosen_category) then
        chosen_category := candidate.category;
      end if;
      if public.event_category_priority(approval.category) > public.event_category_priority(chosen_category) then
        chosen_category := approval.category;
      end if;
      chosen_title := existing.title;
      chosen_source := existing.source_url;
      if promote then
        chosen_title := case when candidate_rank = 2 then candidate.source_title else candidate.title end;
        chosen_source := candidate.source_url;
        if approval.group_key is not null then
          chosen_title := approval.title;
          chosen_source := approval.source_url;
        end if;
      end if;

      update public.events set
        title = chosen_title,
        source_title = case when promote then candidate.source_title else existing.source_title end,
        category = chosen_category,
        source_url = chosen_source,
        source_channel = case when promote then candidate.source_channel else existing.source_channel end,
        source_published_at = case when promote then candidate.source_published_at else existing.source_published_at end,
        links = public.merge_event_links(array[chosen_source, existing.source_url, candidate.source_url] || existing.links),
        start_at = case when promote and candidate.source_url = existing.source_url then candidate.start_at else existing.start_at end,
        end_at = case when promote and candidate.source_url = existing.source_url then candidate.end_at else existing.end_at end,
        purchase_url = case when candidate_rank = 0 then existing.purchase_url else coalesce(candidate.purchase_url, existing.purchase_url) end,
        location = case when candidate_rank = 0 then existing.location else coalesce(candidate.location, existing.location) end,
        summary = case when candidate_rank = 0 then existing.summary else coalesce(nullif(candidate.summary, ''), existing.summary) end,
        status = case when candidate_rank = 0 then existing.status
          when existing.status = 'verified' or candidate.status = 'verified' then 'verified' else 'needs_review' end,
        updated_at = now()
      where id = existing.id;
      target_id := existing.id;
    else
      chosen_title := case when candidate_rank = 2 then candidate.source_title else candidate.title end;
      if approval.group_key is not null and candidate.source_url = approval.source_url then
        chosen_title := approval.title;
      end if;
      chosen_category := candidate.category;
      if public.event_category_priority(approval.category) > public.event_category_priority(chosen_category) then
        chosen_category := approval.category;
      end if;

      -- The first notice creates the event, including a pre-announcement.
      insert into public.events (
        title, source_title, category, start_at, end_at, all_day, participants, display_color,
        location, summary, source_url, links, purchase_url, source_channel, source_published_at, status, external_id
      ) values (
        chosen_title, candidate.source_title, chosen_category, candidate.start_at, candidate.end_at,
        candidate.all_day, candidate.participants, candidate.display_color, candidate.location,
        candidate.summary, candidate.source_url, array[candidate.source_url], candidate.purchase_url,
        candidate.source_channel, candidate.source_published_at, candidate.status, gen_random_uuid()::text
      ) returning id into target_id;
      created_ids := array_append(created_ids, target_id);
    end if;
    touched_ids := array_append(touched_ids, target_id);
  end loop;

  if cardinality(touched_ids) > 0 then
    update public.calendar_cache set version = version + 1 where id = 1;
  end if;

  return jsonb_build_object(
    'created', cardinality(created_ids),
    'updated', (select count(distinct id) from unnest(touched_ids) as id where not (id = any(created_ids))),
    'review', (select count(*) from public.events where id = any(touched_ids) and status = 'needs_review')
  );
end;
$$;

create function public.apply_calendar_merge_plan(
  expected_groups jsonb, expected_before_count integer default null, expected_after_count integer default null
)
returns jsonb language plpgsql set search_path = ''
as $$
declare
  merge_group jsonb;
  before_row jsonb;
  current_row public.events%rowtype;
  expected_row public.events%rowtype;
  merged public.events%rowtype;
  group_ids uuid[];
  all_ids uuid[] := '{}';
  removed_count integer := 0;
  before_count integer;
  after_count integer;
begin
  lock table public.events in share row exclusive mode;
  select count(*) into before_count from public.events;
  select before_count - coalesce(sum(jsonb_array_length(value->'rows') - 1), 0)
    into after_count from jsonb_array_elements(expected_groups);
  if (expected_before_count is not null and before_count <> expected_before_count)
    or (expected_after_count is not null and after_count <> expected_after_count) then
    raise exception 'Merge count mismatch. Expected % -> %, got % -> %. No changes applied.',
      expected_before_count, expected_after_count, before_count, after_count;
  end if;

  -- Validate every snapshot before the first write.
  for merge_group in select value from jsonb_array_elements(expected_groups)
  loop
    if jsonb_array_length(merge_group->'rows') < 2 then
      raise exception 'Each merge group must contain at least two rows';
    end if;
    group_ids := '{}';
    for before_row in select value from jsonb_array_elements(merge_group->'rows')
    loop
      expected_row := jsonb_populate_record(null::public.events, before_row);
      if expected_row.id = any(all_ids) then
        raise exception 'A row appears in multiple merge groups';
      end if;
      select * into current_row from public.events where id = expected_row.id;
      if not found or current_row is distinct from expected_row then
        raise exception 'Events changed after preview. Generate a new preview.';
      end if;
      all_ids := array_append(all_ids, expected_row.id);
      group_ids := array_append(group_ids, expected_row.id);
    end loop;
    merged := jsonb_populate_record(null::public.events, merge_group->'merged');
    if not (merged.id = any(group_ids)) then
      raise exception 'The representative must belong to the merge group';
    end if;
  end loop;

  for merge_group in select value from jsonb_array_elements(expected_groups)
  loop
    merged := jsonb_populate_record(null::public.events, merge_group->'merged');
    select array_agg((value->>'id')::uuid) into group_ids
      from jsonb_array_elements(merge_group->'rows');
    delete from public.events where id = any(group_ids) and id <> merged.id;
    removed_count := removed_count + cardinality(group_ids) - 1;
  end loop;

  -- Every redundant row has been removed before any representative key is recalculated.
  for merge_group in select value from jsonb_array_elements(expected_groups)
  loop
    merged := jsonb_populate_record(null::public.events, merge_group->'merged');
    update public.events set
      title = merged.title, source_title = merged.source_title, category = merged.category,
      start_at = merged.start_at, end_at = merged.end_at, participants = merged.participants,
      display_color = merged.display_color, all_day = merged.all_day,
      source_url = merged.source_url, links = merged.links, source_channel = merged.source_channel,
      source_published_at = merged.source_published_at, purchase_url = merged.purchase_url,
      location = merged.location, summary = merged.summary, status = merged.status, updated_at = now()
    where id = merged.id;
  end loop;

  -- Stored key refresh follows all previewed merges in the same transaction.
  update public.events set title = title
    where normalized_title is distinct from public.normalize_event_title(title);
  select count(*) into after_count from public.events;
  if expected_after_count is not null and after_count <> expected_after_count then
    raise exception 'Unexpected post-merge count. Transaction rolled back.';
  end if;
  update public.calendar_cache set version = version + 1 where id = 1;
  return jsonb_build_object('groups', jsonb_array_length(expected_groups), 'removed', removed_count,
    'before', before_count, 'after', after_count);
end;
$$;
revoke execute on function public.apply_calendar_merge_plan(jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.apply_calendar_merge_plan(jsonb, integer, integer) to service_role;
