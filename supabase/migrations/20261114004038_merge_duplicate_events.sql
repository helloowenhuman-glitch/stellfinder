create function public.normalize_event_title(value text)
returns text
language sql immutable strict
set search_path = ''
as $$
  select lower(btrim(regexp_replace(value, '[[:space:]]+', ' ', 'g')));
$$;

create function public.normalize_event_url(value text)
returns text
language sql immutable strict
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(btrim(value), '^(https?://)www\.', '\1', 'i'),
    '^([^?#]*?)/+([?#].*)?$', '\1\2'
  );
$$;

create function public.merge_event_links(urls text[])
returns text[]
language sql immutable strict
set search_path = ''
as $$
  select coalesce(array_agg(url order by first_position), '{}'::text[])
  from (
    select public.normalize_event_url(value) as url, min(position) as first_position
    from unnest(urls) with ordinality as links(value, position)
    where value is not null
    group by public.normalize_event_url(value)
  ) as normalized;
$$;

alter table public.events
  add column links text[] not null default '{}',
  add column normalized_title text generated always as (public.normalize_event_title(title)) stored,
  add column start_date date generated always as ((start_at at time zone 'Asia/Seoul')::date) stored,
  drop constraint events_source_url_key;

create index events_duplicate_key_idx on public.events (normalized_title, start_date, category);
grant select, insert, update, delete on public.events to service_role;

update public.events set
  source_url = public.normalize_event_url(source_url),
  links = public.merge_event_links(array[source_url] || links);

create table public.calendar_cache (
  id smallint primary key check (id = 1),
  version bigint not null default 1
);

insert into public.calendar_cache (id) values (1);

alter table public.calendar_cache enable row level security;
grant select on public.calendar_cache to anon, authenticated;
grant select, update on public.calendar_cache to service_role;
create policy "Calendar version is public" on public.calendar_cache for select to anon, authenticated using (true);

create function public.upsert_calendar_events(candidates jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  candidate record;
  existing public.events%rowtype;
  created_count integer := 0;
  updated_count integer := 0;
  review_count integer := 0;
begin
  -- Serialize the lookup and write, including while legacy duplicate rows still exist.
  lock table public.events in share row exclusive mode;

  for candidate in
    with incoming as (
      select entry.position, row.*,
        public.normalize_event_title(row.title) as title_key,
        (row.start_at at time zone 'Asia/Seoul')::date as date_key
      from jsonb_array_elements(candidates) with ordinality as entry(value, position)
      cross join lateral jsonb_populate_record(null::public.events, entry.value) as row
    ),
    grouped as (
      select title_key, date_key, category, array_agg(source_url order by position desc) as urls
      from incoming
      group by title_key, date_key, category
    )
    select distinct on (title_key, date_key, category) incoming.*, grouped.urls
    from incoming join grouped using (title_key, date_key, category)
    order by title_key, date_key, category, position desc
  loop
    select * into existing
    from public.events
    where normalized_title = candidate.title_key
      and start_date = candidate.date_key
      and category = candidate.category
    order by (status = 'verified') desc, created_at, id
    limit 1;

    if found then
      update public.events set
        title = candidate.title,
        start_at = candidate.start_at,
        end_at = candidate.end_at,
        all_day = candidate.all_day,
        participants = candidate.participants,
        display_color = candidate.display_color,
        location = coalesce(candidate.location, existing.location),
        summary = coalesce(nullif(candidate.summary, ''), existing.summary),
        purchase_url = coalesce(candidate.purchase_url, existing.purchase_url),
        source_url = public.normalize_event_url(existing.source_url),
        links = public.merge_event_links(array[existing.source_url] || existing.links || candidate.urls),
        status = candidate.status,
        updated_at = now()
      where id = existing.id;

      updated_count := updated_count + 1;
    else
      insert into public.events (
        title, category, start_at, end_at, all_day, participants, display_color,
        location, summary, source_url, links, purchase_url, source_channel,
        source_published_at, status, external_id
      ) values (
        candidate.title, candidate.category, candidate.start_at, candidate.end_at, candidate.all_day,
        candidate.participants, candidate.display_color, candidate.location, candidate.summary,
        public.normalize_event_url(candidate.source_url), public.merge_event_links(candidate.urls),
        candidate.purchase_url, candidate.source_channel, candidate.source_published_at,
        candidate.status, gen_random_uuid()::text
      );

      created_count := created_count + 1;
    end if;

    if candidate.status = 'needs_review' then
      review_count := review_count + 1;
    end if;
  end loop;

  if created_count + updated_count > 0 then
    update public.calendar_cache set version = version + 1 where id = 1;
  end if;

  return jsonb_build_object('created', created_count, 'updated', updated_count, 'review', review_count);
end;
$$;

create function public.merge_duplicate_calendar_events(expected_plan jsonb default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  plan jsonb;
  duplicate_group jsonb;
  keep_id uuid;
begin
  if expected_plan is not null then
    lock table public.events in share row exclusive mode;
  end if;

  with groups as (
    select normalized_title, start_date, category,
      jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'source_url', source_url, 'links', links,
        'updated_at', updated_at
      ) order by (status = 'verified') desc, created_at, id) as rows
    from public.events
    group by normalized_title, start_date, category
    having count(*) > 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'title', normalized_title, 'start_date', start_date, 'category', category, 'rows', rows
  ) order by start_date, category, normalized_title), '[]'::jsonb)
  into plan
  from groups;

  if expected_plan is null then
    return plan;
  end if;

  if expected_plan <> plan then
    raise exception 'Duplicate events changed after preview. Generate a new preview.';
  end if;

  for duplicate_group in select value from jsonb_array_elements(plan)
  loop
    keep_id := (duplicate_group #>> '{rows,0,id}')::uuid;

    with matching as (
      select event.*, entry.position
      from jsonb_array_elements(duplicate_group->'rows') with ordinality as entry(value, position)
      join public.events as event on event.id = (entry.value->>'id')::uuid
    ),
    combined as (
      select public.merge_event_links(array_agg(link order by matching.position, urls.position)) as links
      from matching
      cross join lateral unnest(array[matching.source_url] || matching.links) with ordinality as urls(link, position)
    )
    update public.events as kept set
      source_url = combined.links[1],
      links = combined.links,
      end_at = (select max(end_at) from matching),
      purchase_url = (select purchase_url from matching where purchase_url is not null order by position limit 1),
      location = (select location from matching where location is not null order by position limit 1),
      summary = coalesce((select summary from matching where summary <> '' order by position limit 1), ''),
      updated_at = now()
    from combined
    where kept.id = keep_id;

    delete from public.events
    where id <> keep_id
      and id in (select (entry->>'id')::uuid from jsonb_array_elements(duplicate_group->'rows') as entry);
  end loop;

  if jsonb_array_length(plan) > 0 then
    update public.calendar_cache set version = version + 1 where id = 1;
  end if;

  return plan;
end;
$$;

revoke execute on function public.upsert_calendar_events(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_calendar_events(jsonb) to service_role;
revoke execute on function public.merge_duplicate_calendar_events(jsonb) from public, anon, authenticated;
grant execute on function public.merge_duplicate_calendar_events(jsonb) to service_role;
