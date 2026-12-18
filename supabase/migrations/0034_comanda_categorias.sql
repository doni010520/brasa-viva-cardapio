-- Quais categorias do cardápio são "refeição" (passo 1 da comanda). O resto
-- (bebidas, doces, porções) vai pro passo 2. O dono marca em Configurações.
alter table public.configuracoes
  add column if not exists comanda_categorias_refeicao uuid[] not null default '{}';

-- ponto de partida: as categorias de comida do cardápio atual
update public.configuracoes
set comanda_categorias_refeicao = (
  select coalesce(array_agg(id), '{}')
  from public.categorias
  where upper(nome) in ('BUFFET LIVRE', 'ALMOCO EM FAMILIA', 'MARMITEX DA CASA', 'GRELHA CHURRASCO', 'COMIDA BAIANA')
)
where id = 1 and comanda_categorias_refeicao = '{}';
