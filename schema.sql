-- 쿠지 뽑기 (kj_) — onlinegym Supabase 프로젝트에 덧붙인다. 다른 앱의 표·함수는 건드리지 않는다.
-- 규칙은 js/local.js(체험 모드)와 같다. 한쪽을 고치면 다른 쪽도 고칠 것.
-- 여러 번 돌려도 된다(자료는 그대로).
-- 처음 넣을 때만: 맨 아래 insert 문의 비밀번호 자리(밑줄 두 개로 감싼 PW_HASH)를 관리자 비밀번호의 sha256 값으로 바꾼다.
-- 자료 보호: 네 표 모두 지우기(delete·truncate)를 트리거로 막는다. 지우기는 늘 「표시」로만 한다(되살릴 수 있게).

-- ── 표 ──
create table if not exists kj_meta (
  id int primary key check (id = 1),
  pw_hash text not null,
  fails int not null default 0,
  lock_until timestamptz,
  cur text                                   -- 기본 행사(주소에 행사 코드가 없을 때)
);

create table if not exists kj_events (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,23}$'),   -- 행사 코드(주소의 e=)
  name text not null,
  sub text not null default '',
  open boolean not null default true,         -- 뽑기 열림/멈춤
  cfg jsonb not null default '{}'::jsonb,     -- 미션·만족도 문항·스태프 PIN·소리 등
  rev bigint not null default 1,              -- 무엇이든 바뀌면 1씩 오른다(화면이 이것만 보고 새로 받음)
  created_at timestamptz not null default now(),
  del_at timestamptz                          -- 지운 행사(휴지통). 되살릴 수 있다
);

create table if not exists kj_prizes (
  id uuid primary key default gen_random_uuid(),
  ev text not null references kj_events (id),
  grade text not null,                        -- A, B, C … (화면에는 「A상」)
  name text not null default '',
  qty int not null default 1 check (qty >= 0),
  ord int not null default 0,
  tier text not null default 'n' check (tier in ('n', 'top')),   -- top = 대박 연출
  last boolean not null default false,        -- 라스트원상(마지막 한 장을 뽑은 분께 덤으로)
  img text,                                   -- 사진(data: 주소)
  iv int not null default 0,                  -- 사진이 바뀔 때마다 오른다
  del boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists kj_draws (
  id uuid primary key default gen_random_uuid(),
  ev text not null references kj_events (id),
  no int not null,                            -- 이 행사에서 몇 번째 뽑기인지
  kind text not null default 'n' check (kind in ('n', 'last')),
  slot int,                                   -- 카드 판의 몇 번째 칸인지
  prize uuid references kj_prizes (id),
  grade text not null,
  pname text not null,
  at timestamptz not null default clock_timestamp(),
  void boolean not null default false,        -- 취소(초기화 포함). 되돌릴 수 있다
  void_at timestamptz,
  vbatch uuid,                                -- 한꺼번에 취소한 묶음(초기화)
  got boolean not null default false,         -- 경품 건넴 확인
  got_at timestamptz,
  sv uuid                                     -- 같이 낸 만족도 응답
);

create table if not exists kj_surveys (
  id uuid primary key default gen_random_uuid(),
  ev text not null references kj_events (id),
  answers jsonb not null,
  at timestamptz not null default clock_timestamp(),
  draw uuid
);

create index if not exists kj_prizes_ev on kj_prizes (ev, ord);
create index if not exists kj_draws_ev on kj_draws (ev, no);
create index if not exists kj_draws_prize on kj_draws (prize) where not void;
create index if not exists kj_surveys_ev on kj_surveys (ev, at);

alter table kj_meta enable row level security;
alter table kj_events enable row level security;
alter table kj_prizes enable row level security;
alter table kj_draws enable row level security;
alter table kj_surveys enable row level security;
revoke all on kj_meta, kj_events, kj_prizes, kj_draws, kj_surveys from anon, authenticated;

-- ── 지우기 막기 ──
create or replace function kj__nodel() returns trigger language plpgsql as $$
begin raise exception 'kj_ 표의 자료는 지울 수 없습니다(표시로만 지웁니다).'; end $$;
create or replace trigger kj_events_nodel before delete on kj_events for each row execute function kj__nodel();
create or replace trigger kj_prizes_nodel before delete on kj_prizes for each row execute function kj__nodel();
create or replace trigger kj_draws_nodel before delete on kj_draws for each row execute function kj__nodel();
create or replace trigger kj_surveys_nodel before delete on kj_surveys for each row execute function kj__nodel();
create or replace trigger kj_events_notrunc before truncate on kj_events for each statement execute function kj__nodel();
create or replace trigger kj_prizes_notrunc before truncate on kj_prizes for each statement execute function kj__nodel();
create or replace trigger kj_draws_notrunc before truncate on kj_draws for each statement execute function kj__nodel();
create or replace trigger kj_surveys_notrunc before truncate on kj_surveys for each statement execute function kj__nodel();

-- ── 도움 함수 ──
create or replace function kj__ms(t timestamptz) returns bigint language sql immutable as
$$ select (extract(epoch from t) * 1000)::bigint $$;

create or replace function kj__sha(s text) returns text language sql immutable as
$$ select encode(sha256(convert_to(coalesce(s, ''), 'UTF8')), 'hex') $$;

-- 행사 코드 정하기: 비어 있으면 기본 행사. 없거나 지운 행사면 null.
create or replace function kj__ev(p text) returns text language sql stable set search_path = public as
$$ select id from kj_events where del_at is null
     and id = coalesce(nullif(lower(trim(coalesce(p, ''))), ''), (select cur from kj_meta where id = 1)) $$;

create or replace function kj__used(p_prize uuid) returns int language sql stable set search_path = public as
$$ select count(*)::int from kj_draws where prize = p_prize and not void $$;

create or replace function kj__bump(p_ev text) returns void language sql set search_path = public as
$$ update kj_events set rev = rev + 1 where id = p_ev $$;

-- 화면에 보여 줄 행사 상태(사진 본문은 빼고 iv만)
create or replace function kj__state(p_ev text, p_admin boolean default false) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'ev', e.id, 'name', e.name, 'sub', e.sub, 'open', e.open, 'rev', e.rev, 'del', e.del_at is not null,
    'cfg', case when p_admin then e.cfg else (e.cfg - 'pin') || jsonb_build_object('hasPin', coalesce(e.cfg->>'pin', '') <> '') end,
    'prizes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'grade', p.grade, 'name', p.name, 'qty', p.qty, 'ord', p.ord,
                 'tier', p.tier, 'last', p.last, 'iv', p.iv, 'img', p.img is not null, 'used', kj__used(p.id))
               order by p.ord, p.created_at, p.id) from kj_prizes p where p.ev = e.id and not p.del), '[]'::jsonb),
    'opened', coalesce((select jsonb_agg(jsonb_build_array(d.slot, d.grade) order by d.no)
               from kj_draws d where d.ev = e.id and not d.void and d.kind = 'n'), '[]'::jsonb),
    'now', kj__ms(clock_timestamp()))
  from kj_events e where e.id = p_ev $$;

create or replace function kj__events() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'sub', e.sub, 'open', e.open, 'at', kj__ms(e.created_at),
           'del', kj__ms(e.del_at), 'cur', e.id = (select cur from kj_meta where id = 1),
           'qty', (select coalesce(sum(qty), 0) from kj_prizes p where p.ev = e.id and not p.del and not p.last),
           'used', (select count(*) from kj_draws d where d.ev = e.id and not d.void and d.kind = 'n'))
         order by e.created_at, e.id), '[]'::jsonb) from kj_events e $$;

-- ── 누구나 부르는 함수 ──
-- 화면 상태. p_rev가 지금 판과 같으면 짧게 「같음」만 돌려준다(1~2초마다 불러도 가볍게).
create or replace function kj_pub(p_ev text default null, p_rev bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ev text := kj__ev(p_ev); v_rev bigint;
begin
  if v_ev is null then
    return jsonb_build_object('ok', false, 'err', 'noev',
      'events', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at), '[]'::jsonb) from kj_events where del_at is null));
  end if;
  select rev into v_rev from kj_events where id = v_ev;
  if p_rev is not null and p_rev = v_rev then return jsonb_build_object('ok', true, 'same', true, 'rev', v_rev); end if;
  return jsonb_build_object('ok', true, 'state', kj__state(v_ev));
end $$;

create or replace function kj_img(p_id uuid) returns text
language sql stable security definer set search_path = public as
$$ select img from kj_prizes where id = p_id and not del $$;

-- 만족도 응답 넣기
create or replace function kj_survey(p_ev text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ev text := kj__ev(p_ev); v_id uuid;
begin
  if v_ev is null then return jsonb_build_object('ok', false, 'err', 'noev'); end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 4000 then
    return jsonb_build_object('ok', false, 'err', 'bad');
  end if;
  insert into kj_surveys (ev, answers) values (v_ev, p_answers) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- 뽑기 한 번. 행사 한 줄을 잠가 동시에 눌러도 한 장씩 차례로 나간다.
-- 남은 장수만큼의 가중치로 상을 고른다(= 남은 카드 중 한 장을 고르는 것과 같다).
create or replace function kj_draw(p_ev text, p_slot int default null, p_pin text default null, p_sv uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ev text := kj__ev(p_ev); m kj_events; pr record; v_pick kj_prizes; lp kj_prizes; d kj_draws; l kj_draws;
  v_left int; v_total int; v_r int; v_acc int := 0; v_slot int; v_no int;
begin
  if v_ev is null then return jsonb_build_object('ok', false, 'err', 'noev'); end if;
  select * into m from kj_events where id = v_ev for update;
  if not m.open then return jsonb_build_object('ok', false, 'err', 'closed'); end if;
  if coalesce(m.cfg->>'pin', '') <> '' and coalesce(p_pin, '') <> m.cfg->>'pin' then return jsonb_build_object('ok', false, 'err', 'pin'); end if;

  select coalesce(sum(qty), 0) into v_total from kj_prizes where ev = v_ev and not del and not last;
  select coalesce(sum(greatest(p.qty - kj__used(p.id), 0)), 0) into v_left from kj_prizes p where p.ev = v_ev and not p.del and not p.last;
  if v_left <= 0 then return jsonb_build_object('ok', false, 'err', 'soldout'); end if;

  v_r := floor(random() * v_left)::int;
  for pr in select p.id, greatest(p.qty - kj__used(p.id), 0) as lft from kj_prizes p
            where p.ev = v_ev and not p.del and not p.last order by p.ord, p.created_at, p.id loop
    v_acc := v_acc + pr.lft;
    if v_r < v_acc then select * into v_pick from kj_prizes where id = pr.id; exit; end if;
  end loop;

  if p_slot is not null and p_slot between 1 and v_total
     and not exists (select 1 from kj_draws where ev = v_ev and not void and kind = 'n' and slot = p_slot) then
    v_slot := p_slot;
  else
    select s into v_slot from generate_series(1, v_total) s
     where not exists (select 1 from kj_draws where ev = v_ev and not void and kind = 'n' and slot = s)
     order by random() limit 1;
  end if;

  select coalesce(max(no), 0) + 1 into v_no from kj_draws where ev = v_ev;
  insert into kj_draws (ev, no, kind, slot, prize, grade, pname, sv)
    values (v_ev, v_no, 'n', v_slot, v_pick.id, v_pick.grade, v_pick.name, p_sv) returning * into d;
  if p_sv is not null then update kj_surveys set draw = d.id where id = p_sv and ev = v_ev and draw is null; end if;

  -- 마지막 한 장이면 라스트원상도 함께
  if v_left = 1 then
    select * into lp from kj_prizes where ev = v_ev and not del and last order by ord, created_at, id limit 1;
    if found and lp.qty > kj__used(lp.id) then
      insert into kj_draws (ev, no, kind, slot, prize, grade, pname, sv)
        values (v_ev, v_no + 1, 'last', null, lp.id, lp.grade, lp.name, p_sv) returning * into l;
    end if;
  end if;

  perform kj__bump(v_ev);
  return jsonb_build_object('ok', true, 'left', v_left - 1,
    'draw', jsonb_build_object('id', d.id, 'no', d.no, 'slot', d.slot, 'grade', d.grade, 'name', d.pname, 'prize', d.prize,
                               'tier', v_pick.tier, 'iv', v_pick.iv, 'img', v_pick.img is not null),
    'last', case when l.id is null then null else jsonb_build_object('id', l.id, 'grade', l.grade, 'name', l.pname, 'prize', l.prize,
                               'iv', lp.iv, 'img', lp.img is not null) end);
end $$;

-- ── 관리자 함수(비밀번호 확인 뒤 일을 나눠 한다) ──
create or replace function kj_admin(p_pw text, p_action text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g kj_meta; m kj_events; z kj_prizes; d kj_draws; r record;
  v_now timestamptz := clock_timestamp();
  v_ev text; v_new text; v_id uuid; v_n int; v_qty int; v_slot int; v_total int; v_b uuid; v_ord int;
begin
  p := coalesce(p, '{}'::jsonb);
  select * into g from kj_meta where id = 1;
  if g.lock_until is not null and g.lock_until > v_now then return jsonb_build_object('ok', false, 'err', 'lock'); end if;
  if g.pw_hash is distinct from kj__sha(p_pw) then
    update kj_meta set fails = case when fails + 1 >= 8 then 0 else fails + 1 end,
           lock_until = case when fails + 1 >= 8 then v_now + interval '2 minutes' else null end where id = 1;
    return jsonb_build_object('ok', false, 'err', 'pw');
  end if;
  if g.fails > 0 then update kj_meta set fails = 0 where id = 1; end if;

  if p_action in ('login', 'events') then return jsonb_build_object('ok', true, 'events', kj__events()); end if;

  if p_action = 'setpw' then
    if g.pw_hash is distinct from kj__sha(coalesce(p->>'cur', '')) then return jsonb_build_object('ok', false, 'err', '현재 비밀번호가 맞지 않습니다.'); end if;
    if length(coalesce(p->>'pw', '')) < 4 then return jsonb_build_object('ok', false, 'err', '4자 이상으로 정해 주세요.'); end if;
    update kj_meta set pw_hash = kj__sha(p->>'pw') where id = 1;
    return jsonb_build_object('ok', true);
  end if;

  -- 행사 만들기·복사
  if p_action in ('ev_add', 'ev_copy') then
    v_new := lower(trim(coalesce(p->>'id', '')));
    if v_new = '' then v_new := 'k' || substr(md5(random()::text || clock_timestamp()::text), 1, 6); end if;
    if v_new !~ '^[a-z0-9][a-z0-9-]{1,23}$' then return jsonb_build_object('ok', false, 'err', '행사 코드는 영어 소문자·숫자·- 로 2~24자입니다.'); end if;
    if exists (select 1 from kj_events where id = v_new) then return jsonb_build_object('ok', false, 'err', '이미 있는 행사 코드입니다.'); end if;
    if length(trim(coalesce(p->>'name', ''))) = 0 then return jsonb_build_object('ok', false, 'err', '행사 이름을 적어 주세요.'); end if;
    if p_action = 'ev_add' then
      insert into kj_events (id, name, sub, cfg) values (v_new, trim(p->>'name'), coalesce(p->>'sub', ''), coalesce(p->'cfg', '{}'::jsonb));
      for r in select * from jsonb_array_elements(coalesce(p->'prizes', '[]'::jsonb)) with ordinality as x(j, i) loop
        insert into kj_prizes (ev, grade, name, qty, ord, tier, last)
          values (v_new, coalesce(r.j->>'grade', '?'), coalesce(r.j->>'name', ''), greatest(coalesce((r.j->>'qty')::int, 1), 0), r.i,
                  case when r.j->>'tier' = 'top' then 'top' else 'n' end, coalesce((r.j->>'last')::boolean, false));
      end loop;
    else
      select * into m from kj_events where id = p->>'from';
      if not found then return jsonb_build_object('ok', false, 'err', '복사할 행사가 없습니다.'); end if;
      insert into kj_events (id, name, sub, cfg, open) values (v_new, trim(p->>'name'), m.sub, m.cfg, true);
      insert into kj_prizes (ev, grade, name, qty, ord, tier, last, img, iv)
        select v_new, grade, name, qty, ord, tier, last, img, iv from kj_prizes where ev = m.id and not del order by ord, created_at, id;
    end if;
    update kj_meta set cur = coalesce((select cur from kj_meta where id = 1 and cur in (select id from kj_events where del_at is null)), v_new) where id = 1;
    return jsonb_build_object('ok', true, 'id', v_new, 'events', kj__events());
  end if;

  -- 여기부터는 행사 하나를 다룬다
  v_ev := p->>'ev';
  select * into m from kj_events where id = v_ev for update;
  if not found then return jsonb_build_object('ok', false, 'err', '행사를 찾을 수 없습니다.'); end if;

  if p_action = 'detail' then
    return jsonb_build_object('ok', true, 'state', kj__state(v_ev, true),
      'draws', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'no', no, 'kind', kind, 'slot', slot, 'prize', prize, 'grade', grade, 'name', pname,
                 'at', kj__ms(at), 'void', void, 'got', got, 'sv', sv) order by no desc) from kj_draws where ev = v_ev), '[]'::jsonb),
      'trash', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'grade', grade, 'name', name, 'qty', qty) order by created_at) from kj_prizes where ev = v_ev and del), '[]'::jsonb),
      'surveys', (select count(*) from kj_surveys where ev = v_ev));
  end if;

  if p_action = 'surveys' then
    return jsonb_build_object('ok', true, 'list', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', kj__ms(at), 'a', answers, 'draw', draw) order by at)
                 from kj_surveys where ev = v_ev), '[]'::jsonb));
  end if;

  if p_action = 'ev_save' then
    if p ? 'name' and length(trim(p->>'name')) = 0 then return jsonb_build_object('ok', false, 'err', '행사 이름을 적어 주세요.'); end if;
    if p ? 'cfg' and length((p->'cfg')::text) > 30000 then return jsonb_build_object('ok', false, 'err', '설정이 너무 깁니다.'); end if;
    update kj_events set name = case when p ? 'name' then trim(p->>'name') else name end,
                         sub = case when p ? 'sub' then coalesce(p->>'sub', '') else sub end,
                         open = case when p ? 'open' then (p->>'open')::boolean else open end,
                         cfg = case when p ? 'cfg' then p->'cfg' else cfg end
     where id = v_ev;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'ev_del' then
    update kj_events set del_at = v_now where id = v_ev and del_at is null;
    if (select cur from kj_meta where id = 1) = v_ev then
      update kj_meta set cur = (select id from kj_events where del_at is null order by created_at, id limit 1) where id = 1;
    end if;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true, 'events', kj__events());
  end if;
  if p_action = 'ev_restore' then
    update kj_events set del_at = null where id = v_ev;
    update kj_meta set cur = coalesce(cur, v_ev) where id = 1;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true, 'events', kj__events());
  end if;
  if p_action = 'ev_cur' then
    if m.del_at is not null then return jsonb_build_object('ok', false, 'err', '지운 행사는 기본 행사로 정할 수 없습니다.'); end if;
    update kj_meta set cur = v_ev where id = 1;
    return jsonb_build_object('ok', true, 'events', kj__events());
  end if;

  -- 경품
  if p_action = 'prize_save' then
    v_qty := greatest(coalesce((p->>'qty')::int, 1), 0);
    if p->>'id' is null then
      select coalesce(max(ord), 0) + 1 into v_ord from kj_prizes where ev = v_ev;
      insert into kj_prizes (ev, grade, name, qty, ord, tier, last)
        values (v_ev, coalesce(nullif(trim(p->>'grade'), ''), '?'), coalesce(p->>'name', ''), v_qty, v_ord,
                case when p->>'tier' = 'top' then 'top' else 'n' end, coalesce((p->>'last')::boolean, false))
        returning * into z;
    else
      select * into z from kj_prizes where id = (p->>'id')::uuid and ev = v_ev;
      if not found then return jsonb_build_object('ok', false, 'err', '경품을 찾을 수 없습니다.'); end if;
      if p ? 'qty' and v_qty < kj__used(z.id) then
        return jsonb_build_object('ok', false, 'err', format('이미 %s개가 뽑혀서 그보다 적게 줄일 수 없습니다.', kj__used(z.id)));
      end if;
      update kj_prizes set grade = case when p ? 'grade' then coalesce(nullif(trim(p->>'grade'), ''), grade) else grade end,
                           name = case when p ? 'name' then coalesce(p->>'name', '') else name end,
                           qty = case when p ? 'qty' then v_qty else qty end,
                           tier = case when p ? 'tier' then (case when p->>'tier' = 'top' then 'top' else 'n' end) else tier end,
                           last = case when p ? 'last' then coalesce((p->>'last')::boolean, false) else last end
       where id = z.id returning * into z;
    end if;
    if p ? 'img' then
      if length(coalesce(p->>'img', '')) > 1500000 then return jsonb_build_object('ok', false, 'err', '사진이 너무 큽니다.'); end if;
      update kj_prizes set img = nullif(p->>'img', ''), iv = iv + 1 where id = z.id returning * into z;
    end if;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true, 'id', z.id);
  end if;
  if p_action = 'prize_order' then
    for r in select x.v::uuid as id, x.i from jsonb_array_elements_text(coalesce(p->'ids', '[]'::jsonb)) with ordinality as x(v, i) loop
      update kj_prizes set ord = r.i where id = r.id and ev = v_ev;
    end loop;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true);
  end if;
  if p_action = 'prize_del' then
    if kj__used((p->>'id')::uuid) > 0 then return jsonb_build_object('ok', false, 'err', '이미 뽑힌 경품이라 지울 수 없습니다. 수량을 줄여 주세요.'); end if;
    update kj_prizes set del = true where id = (p->>'id')::uuid and ev = v_ev;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true);
  end if;
  if p_action = 'prize_restore' then
    update kj_prizes set del = false where id = (p->>'id')::uuid and ev = v_ev;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true);
  end if;

  -- 뽑기 기록
  if p_action = 'draw_got' then
    update kj_draws set got = coalesce((p->>'v')::boolean, true), got_at = v_now where id = (p->>'id')::uuid and ev = v_ev;
    return jsonb_build_object('ok', true);
  end if;
  if p_action = 'draw_void' then
    select * into d from kj_draws where id = (p->>'id')::uuid and ev = v_ev;
    if not found then return jsonb_build_object('ok', false, 'err', '기록을 찾을 수 없습니다.'); end if;
    if coalesce((p->>'v')::boolean, true) then
      update kj_draws set void = true, void_at = v_now, vbatch = null where id = d.id;
    elsif d.void then
      if d.prize is not null and kj__used(d.prize) >= (select qty from kj_prizes where id = d.prize) then
        return jsonb_build_object('ok', false, 'err', '그 경품이 이미 다 나가서 되살릴 수 없습니다.');
      end if;
      v_slot := d.slot;
      if d.kind = 'n' and exists (select 1 from kj_draws where ev = v_ev and not void and kind = 'n' and slot = d.slot) then
        select coalesce(sum(qty), 0) into v_total from kj_prizes where ev = v_ev and not del and not last;
        select s into v_slot from generate_series(1, v_total) s
         where not exists (select 1 from kj_draws where ev = v_ev and not void and kind = 'n' and slot = s) order by s limit 1;
      end if;
      update kj_draws set void = false, void_at = null, vbatch = null, slot = v_slot where id = d.id;
    end if;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true);
  end if;
  if p_action = 'reset' then
    v_b := gen_random_uuid();
    update kj_draws set void = true, void_at = v_now, vbatch = v_b where ev = v_ev and not void;
    get diagnostics v_n = row_count;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true, 'n', v_n);
  end if;
  if p_action = 'reset_undo' then
    if exists (select 1 from kj_draws where ev = v_ev and not void) then
      return jsonb_build_object('ok', false, 'err', '초기화한 뒤 새로 뽑은 기록이 있어 되돌릴 수 없습니다.');
    end if;
    select vbatch into v_b from kj_draws where ev = v_ev and vbatch is not null order by void_at desc limit 1;
    if v_b is null then return jsonb_build_object('ok', false, 'err', '되돌릴 초기화가 없습니다.'); end if;
    update kj_draws set void = false, void_at = null, vbatch = null where ev = v_ev and vbatch = v_b;
    get diagnostics v_n = row_count;
    perform kj__bump(v_ev);
    return jsonb_build_object('ok', true, 'n', v_n);
  end if;

  return jsonb_build_object('ok', false, 'err', '모르는 요청입니다: ' || p_action);
end $$;

-- ── 권한: 브라우저는 함수 다섯 개만 ──
revoke all on function kj__nodel(), kj__ms(timestamptz), kj__sha(text), kj__ev(text), kj__used(uuid), kj__bump(text), kj__state(text, boolean), kj__events() from public, anon, authenticated;
revoke all on function kj_pub(text, bigint), kj_img(uuid), kj_survey(text, jsonb), kj_draw(text, int, text, uuid), kj_admin(text, text, jsonb) from public;
grant execute on function kj_pub(text, bigint), kj_img(uuid), kj_survey(text, jsonb), kj_draw(text, int, text, uuid), kj_admin(text, text, jsonb) to anon, authenticated;

-- ── 처음 한 번 ──
insert into kj_meta (id, pw_hash) values (1, '__PW_HASH__') on conflict (id) do nothing;
