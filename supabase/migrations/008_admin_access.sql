alter table public.profiles
  add column if not exists is_admin boolean not null default false;

-- Run this manually for the account that should administer the application:
-- update public.profiles set is_admin = true where id = 'USER_UUID';