-- Nome do cliente na comanda: sem mesa numerada, é por ele que o caixa acha
-- a comanda quando o cliente perde o papel.
alter table public.comandas add column if not exists cliente_nome text;
