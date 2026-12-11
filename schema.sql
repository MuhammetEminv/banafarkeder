-- Supabase > SQL Editor içine tamamını yapıştırıp bir kez çalıştır.
-- Tablolarda RLS açık ve politika yok: istemci tablolara doğrudan erişemez,
-- yalnızca aşağıdaki fonksiyonları çağırabilir.
-- Oda süresi: 6 saat sonra oylama kapanır. 7 günden eski odalar silinir (günlük sayılar stats_arsiv'de kalır).

create table public.rooms (
  id          text primary key,
  city        text not null,
  cards       jsonb not null,
  times       jsonb not null default '[]',
  expected    int  not null check (expected between 2 and 10),
  result      jsonb,                       -- oda kapanınca dolar
  created_at  timestamptz not null default now()
);

create table public.members (
  token     uuid primary key default gen_random_uuid(),  -- katılımcının gizli anahtarı
  room_id   text not null references public.rooms(id) on delete cascade,
  is_host   boolean not null default false,
  done      boolean not null default false,
  likes     int[] not null default '{}',
  veto      int,
  star      int,                                         -- süper beğeni (2 puan)
  time_pick int,
  name      text not null default '',                    -- isteğe bağlı takma ad (en fazla 20 karakter)
  joined_at timestamptz not null default now()
);
create index on public.members(room_id);

alter table public.rooms   enable row level security;
alter table public.members enable row level security;
revoke all on public.rooms, public.members from anon, authenticated;

-- Kazananı sunucu belirler; herkes aynı sonucu görür.
create function public.close_room(p_room text) returns void
language plpgsql security definer set search_path = public as $$
declare
  n_cards int; n_done int; scores int[] := '{}'; vetoed boolean[] := '{}';
  best int := 0; tied int[] := '{}'; winner int; t int; i int; s int; v boolean;
begin
  select jsonb_array_length(cards) into n_cards from rooms where id = p_room;
  select count(*) into n_done from members where room_id = p_room and done;
  for i in 0 .. n_cards - 1 loop
    select count(*) filter (where i = any(likes)) + count(*) filter (where star = i) into s   -- her beğeni 1, süper beğeni +1
      from members where room_id = p_room and done;
    select exists(select 1 from members where room_id = p_room and done and veto = i) into v;
    scores := scores || s;
    vetoed := vetoed || v;
    if not v and s > best then best := s; tied := array[i];
    elsif not v and s = best and s > 0 then tied := tied || i;
    end if;
  end loop;
  if cardinality(tied) > 0 then
    winner := tied[1 + floor(random() * cardinality(tied))::int];
  end if;
  select time_pick into t from members
   where room_id = p_room and done and time_pick is not null
   group by time_pick order by count(*) desc, time_pick limit 1;
  update rooms set result = jsonb_build_object(
    'scores', to_jsonb(scores), 'vetoed', to_jsonb(vetoed), 'tied', to_jsonb(tied),
    'winner', winner, 'time', t, 'voters', n_done)
  where id = p_room and result is null;
end $$;

-- Takma adı temizler: kontrol karakterlerini atar, 20 karaktere keser; boşsa 'Misafir N' verir.
create function public.clean_name(p_name text, p_room text) returns text
language sql set search_path = public as $$
  select coalesce(
    nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g')), 20), ''),
    'Misafir ' || ((select count(*) from members where room_id = p_room) + 1));
$$;

create function public.create_room(p_city text, p_cards jsonb, p_times jsonb, p_expected int, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare new_id text; new_token uuid;
begin
  if coalesce(jsonb_typeof(p_cards), '') <> 'array'
     or jsonb_array_length(p_cards) not between 2 and 15
     or coalesce(jsonb_typeof(p_times), '') <> 'array'
     or jsonb_array_length(p_times) > 6
     or length(p_cards::text) > 6000 or length(p_times::text) > 200 or length(p_city) > 30
  then raise exception 'gecersiz_oda'; end if;
  if random() < 0.05 then perform cleanup_rooms(); end if;   -- pg_cron kurmadan da eski odalar silinir
  new_id := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into rooms(id, city, cards, times, expected)
    values (new_id, p_city, p_cards, p_times, p_expected);
  insert into members(room_id, is_host, name) values (new_id, true, clean_name(p_name, new_id)) returning token into new_token;
  return jsonb_build_object('room', new_id, 'token', new_token);
end $$;

create function public.join_room(p_room text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rooms; new_token uuid;
begin
  select * into r from rooms where id = p_room for update;   -- aynı anda katılımda sıra
  if not found then raise exception 'oda_yok'; end if;
  if r.result is not null or r.created_at < now() - interval '6 hours' then raise exception 'oda_kapali'; end if;
  if (select count(*) from members where room_id = p_room) >= r.expected
  then raise exception 'oda_dolu'; end if;
  insert into members(room_id, name) values (p_room, clean_name(p_name, p_room)) returning token into new_token;
  return jsonb_build_object('token', new_token);
end $$;

create function public.get_room(p_room text, p_token uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rooms; m members;
begin
  select * into r from rooms where id = p_room;
  if not found then raise exception 'oda_yok'; end if;
  if r.result is null and r.created_at < now() - interval '6 hours' then   -- 6 saat doldu: eldeki oylarla kapat
    perform close_room(p_room);
    select * into r from rooms where id = p_room;
  end if;
  select * into m from members where token = p_token and room_id = p_room;
  return jsonb_build_object(
    'city', r.city, 'cards', r.cards, 'times', r.times, 'expected', r.expected,
    'joined', (select count(*) from members where room_id = p_room),
    'done',   (select count(*) from members where room_id = p_room and done),
    'member', m.token is not null, 'host', coalesce(m.is_host, false),
    'voted',  coalesce(m.done, false), 'result', r.result,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'done', x.done) order by x.joined_at), '[]')
               from members x where x.room_id = p_room));
end $$;

create function public.submit_vote(p_room text, p_token uuid, p_likes int[], p_veto int, p_time int, p_star int default null)
returns void language plpgsql security definer set search_path = public as $$
declare r rooms; n int;
begin
  select * into r from rooms where id = p_room for update;
  if not found then raise exception 'oda_yok'; end if;
  if r.result is not null or r.created_at < now() - interval '6 hours' then raise exception 'oda_kapali'; end if;
  n := jsonb_array_length(r.cards);
  if exists(select 1 from unnest(p_likes) x where x is null or x < 0 or x >= n)
     or cardinality(p_likes) > n
     or (p_veto is not null and (p_veto < 0 or p_veto >= n))
     or (p_star is not null and not (p_star = any(p_likes)))   -- süper beğeni beğenilen bir kart olmalı
     or (p_time is not null and (p_time < 0 or p_time >= jsonb_array_length(r.times)))
  then raise exception 'gecersiz_oy'; end if;
  update members set done = true, likes = p_likes, veto = p_veto, time_pick = p_time, star = p_star
   where token = p_token and room_id = p_room and not done;
  if not found then raise exception 'oy_kullanilmis'; end if;
  if (select count(*) from members where room_id = p_room and done) >= r.expected
  then perform close_room(p_room); end if;
end $$;

-- Biri oy vermezse odayı kuran sonuçlandırabilir.
create function public.finish_room(p_room text, p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from rooms where id = p_room for update;
  if not exists(select 1 from members where token = p_token and room_id = p_room and is_host)
  then raise exception 'yetkisiz'; end if;
  if not exists(select 1 from members where room_id = p_room and done)
  then raise exception 'oy_yok'; end if;
  perform close_room(p_room);
end $$;

revoke execute on function
  public.close_room(text), public.clean_name(text, text), public.create_room(text, jsonb, jsonb, int, text), public.join_room(text, text),
  public.get_room(text, uuid), public.submit_vote(text, uuid, int[], int, int, int),
  public.finish_room(text, uuid)
from public, anon, authenticated;
grant execute on function
  public.create_room(text, jsonb, jsonb, int, text), public.join_room(text, text), public.get_room(text, uuid),
  public.submit_vote(text, uuid, int[], int, int, int), public.finish_room(text, uuid)
to anon;

-- ÖLÇÜM: SQL Editor'da `select * from stats;` ile bak. İsim ya da konum tutulmaz.
-- Oda silinmeden önce günlük sayılar stats_arsiv'e yazılır; böylece 7 gün sonra da rakamlar kalır.
create table public.stats_arsiv (
  gun date primary key, acilan_oda int not null, ikinci_kisi_katildi int not null, sonuca_ulasan int not null
);
alter table public.stats_arsiv enable row level security;
revoke all on public.stats_arsiv from anon, authenticated;

create function public.cleanup_rooms() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into stats_arsiv
  select date_trunc('day', r.created_at at time zone 'Europe/Istanbul')::date, count(*),
         count(*) filter (where m.joined >= 2), count(*) filter (where r.result is not null)
    from rooms r join (select room_id, count(*) as joined from members group by room_id) m on m.room_id = r.id
   where r.created_at < now() - interval '7 days'
   group by 1
  on conflict (gun) do update set
    acilan_oda = stats_arsiv.acilan_oda + excluded.acilan_oda,
    ikinci_kisi_katildi = stats_arsiv.ikinci_kisi_katildi + excluded.ikinci_kisi_katildi,
    sonuca_ulasan = stats_arsiv.sonuca_ulasan + excluded.sonuca_ulasan;
  delete from rooms where created_at < now() - interval '7 days';   -- üyeler de birlikte silinir
end $$;
revoke execute on function public.cleanup_rooms() from public, anon, authenticated;

create view public.stats with (security_invoker = true) as
select gun, sum(acilan_oda)::int as acilan_oda, sum(ikinci_kisi_katildi)::int as ikinci_kisi_katildi, sum(sonuca_ulasan)::int as sonuca_ulasan
from (
  select * from public.stats_arsiv
  union all
  select date_trunc('day', r.created_at at time zone 'Europe/Istanbul')::date, 1,
         (m.joined >= 2)::int, (r.result is not null)::int
    from public.rooms r join (select room_id, count(*) as joined from public.members group by room_id) m on m.room_id = r.id
   where r.created_at >= now() - interval '7 days'
) x group by gun order by gun desc;
revoke all on public.stats from anon, authenticated;

-- İSTEĞE BAĞLI: her gece 03:00'te (Türkiye) temizlik. Database > Extensions > pg_cron açıldıktan sonra çalıştır.
-- Açmasan da olur: yeni oda açıldıkça temizlik zaten ara sıra kendiliğinden çalışır.
-- select cron.schedule('oda-temizligi', '0 0 * * *', 'select public.cleanup_rooms()');
