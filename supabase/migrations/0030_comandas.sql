-- Comanda de refeição impressa pelo sistema (buffet livre, almoço em família...).
--
-- Mesmo estilo do ticket da balança UPX: o cliente leva a comanda pra mesa,
-- o garçom marca bebidas à caneta e no caixa a atendente passa o código de
-- barras no leitor. O código é um EAN-13 "2 1 NNNNN TTTTT D": o prefixo 21
-- separa as comandas do sistema dos tickets da balança (prefixo 20).
--
-- A comanda só vale uma vez: ao ser lançada no caixa ela vira 'lancada' e
-- aponta para o pedido.

create table if not exists public.comandas (
  id              uuid primary key default gen_random_uuid(),
  numero          bigint generated always as identity,
  produto_id      uuid references public.produtos(id) on delete set null,
  descricao       text not null,
  valor_centavos  int not null check (valor_centavos > 0 and valor_centavos <= 99999),
  status          text not null default 'aberta' check (status in ('aberta', 'lancada', 'cancelada')),
  pedido_id       uuid references public.pedidos(id) on delete set null,
  criado_em       timestamptz not null default now(),
  lancada_em      timestamptz
);

create unique index if not exists comandas_numero_idx on public.comandas (numero);
create index if not exists comandas_abertas_idx on public.comandas (status, criado_em desc);

-- só o servidor (service role) mexe: sem política = ninguém de fora lê
alter table public.comandas enable row level security;

-- a fila de impressão passa a imprimir também comandas (sem pedido ainda)
alter table public.impressoes alter column pedido_id drop not null;
alter table public.impressoes
  add column if not exists comanda_id uuid references public.comandas(id) on delete cascade;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'impressoes_tem_alvo') then
    alter table public.impressoes
      add constraint impressoes_tem_alvo check (pedido_id is not null or comanda_id is not null);
  end if;
end $$;
