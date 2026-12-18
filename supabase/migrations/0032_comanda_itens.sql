-- Comanda de refeição com bebidas já escolhidas na impressão.
-- itens = linhas do pedido que a comanda vira no caixa (a refeição primeiro,
-- depois o que a atendente já marcou), no mesmo formato de pedido_itens.
-- valor_centavos continua sendo o total (é o que vai no código de barras).
alter table public.comandas
  add column if not exists itens jsonb not null default '[]'::jsonb;
