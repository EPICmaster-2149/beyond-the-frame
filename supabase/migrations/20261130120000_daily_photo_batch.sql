-- Cache one random ten-photo selection per date. Visitors can read only through
-- the function; clients cannot edit cache rows directly.
create table if not exists public.daily_photo_batches (
  batch_date date primary key,
  photo_batch jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.daily_photo_batches enable row level security;
revoke all on public.daily_photo_batches from anon, authenticated;

create or replace function public.get_daily_photo_batch(p_batch_date date default current_date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch jsonb;
begin
  delete from public.daily_photo_batches where batch_date < p_batch_date;

  select photo_batch into v_batch
  from public.daily_photo_batches
  where batch_date = p_batch_date;

  if v_batch is null then
    select coalesce(jsonb_agg(to_jsonb(batch_row)), '[]'::jsonb) into v_batch
    from (
      select s.id, s.user_id, s.image_url, s.category, s.is_color_graded,
             s.image_layout, s.title, s.description, s.votes_count, s.created_at
      from public.submissions s
      order by random()
      limit 10
    ) as batch_row;

    insert into public.daily_photo_batches(batch_date, photo_batch)
    values (p_batch_date, v_batch)
    on conflict (batch_date) do nothing;

    select photo_batch into v_batch
    from public.daily_photo_batches
    where batch_date = p_batch_date;
  end if;

  return coalesce(v_batch, '[]'::jsonb);
end;
$$;

revoke all on function public.get_daily_photo_batch(date) from public;
grant execute on function public.get_daily_photo_batch(date) to anon, authenticated;
