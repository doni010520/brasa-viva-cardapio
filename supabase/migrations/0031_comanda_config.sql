-- Itens da comanda de refeição (linhas pra marcar bebidas/sobremesa à caneta),
-- cabeçalho e rodapé: o dono edita em Configurações, sem depender do
-- configurador da balança UPX (que só aceitava 10 linhas).
alter table public.configuracoes
  add column if not exists comanda_linhas text[] not null default array[
    'CERV GARRAFA', 'CERVEJA LATA', 'REFRIGERANTE', 'DEL VALE', 'SUCO',
    'SUCO MISTO', 'H2O', 'AGUA GARRAFA', 'AGUA COM GAS', 'SOBREMESA'
  ],
  add column if not exists comanda_cabecalho text,
  add column if not exists comanda_rodape text default 'VOLTE SEMPRE',
  add column if not exists comanda_logo boolean not null default true;
