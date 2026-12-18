'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { codigoComanda, lerTicketBalanca, marcaDoTicket, rotuloDoTicket, type TicketBalanca } from '@/lib/balanca'
import { conferirItens, type LinhaConferida } from '@/lib/montar-pedido'
import { inicioDoDiaAtras } from '@/lib/tempo'
import { criarClienteAdmin, exigirAdmin } from '@/lib/supabase/server'

type Resposta = { ok: true; numero: number; pedidoId: string } | { ok: false; erro: string }

const esquemaLancamento = z.object({
  // valor da balança, em centavos; 0 quando o lançamento é só de itens do cardápio
  quiloCentavos: z.coerce.number().int().min(0).max(5_000_00),
  itens: z
    .array(
      z.object({
        produtoId: z.string().uuid(),
        quantidade: z.number().int().min(1).max(99),
        opcaoIds: z.array(z.string().uuid()).max(30),
      })
    )
    .max(40),
  // tickets da balança lidos no leitor: o valor sai do CÓDIGO, conferido aqui
  tickets: z.array(z.string().regex(/^\d{13}$/)).max(20).optional(),
  clienteNome: z.string().trim().max(80).optional(),
  metodo: z.enum(['pix', 'cartao', 'dinheiro']),
  observacoes: z.string().trim().max(300).optional(),
})

/**
 * Lançamento pelo balcão: a atendente digita o valor da balança (quilo) e,
 * se houver, itens do cardápio. O pedido nasce PAGO e RECEBIDO — o dinheiro
 * já passou pela maquininha/caixa antes de alguém tocar nesta tela.
 *
 * Itens do cardápio passam por conferirItens() como qualquer pedido: preço
 * do banco, regras dos grupos. Só o quilo é valor livre, e ele entra como
 * um item avulso do produto interno "Refeição no quilo".
 */
export async function lancarPedidoBalcaoAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirAdmin()
  } catch {
    return { ok: false, erro: 'Sessão expirada. Entre de novo.' }
  }

  const analise = esquemaLancamento.safeParse(entrada)
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? 'Dados inválidos.' }
  }
  const dados = analise.data

  // ------------------------------------------ tickets da balança
  const tickets: TicketBalanca[] = []
  for (const codigo of dados.tickets ?? []) {
    const leitura = lerTicketBalanca(codigo)
    if (!leitura.ok) return { ok: false, erro: leitura.erro }
    // prefixo + sequencial identifica: ticket 00028 da balança ≠ comanda 00028 do sistema
    if (tickets.some((t) => t.codigo.slice(0, 7) === leitura.ticket.codigo.slice(0, 7))) {
      return { ok: false, erro: `${rotuloDoTicket(leitura.ticket)} foi lido duas vezes.` }
    }
    tickets.push(leitura.ticket)
  }

  if (dados.quiloCentavos === 0 && dados.itens.length === 0 && tickets.length === 0) {
    return { ok: false, erro: 'Digite o valor do quilo ou adicione um item.' }
  }

  const supabase = criarClienteAdmin()

  // Comanda do sistema: tem que existir, estar aberta e valer o que o código diz.
  const comandasUsadas: {
    id: string
    produto_id: string | null
    descricao: string
    itens: LinhaConferida[]
    clienteNome: string | null
    t: TicketBalanca
  }[] = []
  const deComanda = tickets.filter((t) => t.tipo === 'comanda')
  if (deComanda.length) {
    const { data: abertas } = await supabase
      .from('comandas')
      .select('id, numero, produto_id, descricao, valor_centavos, itens, cliente_nome')
      .eq('status', 'aberta')
      .order('criado_em', { ascending: false })
      .limit(1000)
    for (const t of deComanda) {
      const comanda = (abertas ?? []).find(
        (c) => String(Number(c.numero) % 100000).padStart(5, '0') === t.sequencial && c.valor_centavos === t.centavos
      )
      if (!comanda) {
        return { ok: false, erro: `A comanda ${t.sequencial} já foi usada ou não existe. Confira com o cliente.` }
      }
      comandasUsadas.push({
        id: comanda.id,
        produto_id: comanda.produto_id,
        descricao: comanda.descricao,
        itens: (comanda.itens ?? []) as LinhaConferida[],
        clienteNome: comanda.cliente_nome,
        t,
      })
    }
  }

  // Ticket da balança já lançado hoje não entra de novo: evita cobrar o mesmo prato duas vezes.
  const daBalanca = tickets.filter((t) => t.tipo === 'balanca')
  if (daBalanca.length) {
    const { data: deHoje } = await supabase
      .from('pedidos')
      .select('numero, itens:pedido_itens(observacao)')
      .eq('origem', 'balcao')
      .neq('status', 'cancelado')
      .gte('criado_em', inicioDoDiaAtras(0).toISOString())
    for (const t of daBalanca) {
      const repetido = (deHoje ?? []).find((p) =>
        ((p.itens ?? []) as { observacao: string | null }[]).some((i) => i.observacao === marcaDoTicket(t.sequencial))
      )
      if (repetido) {
        return {
          ok: false,
          erro: `O ticket ${t.sequencial} já foi lançado hoje no pedido #${String(repetido.numero).padStart(3, '0')}.`,
        }
      }
    }
  }

  // ------------------------------------------ itens do cardápio (preço do banco)
  let linhas: LinhaConferida[] = []
  if (dados.itens.length) {
    const conferencia = await conferirItens(dados.itens, { dispensarMinimo: true })
    if (!conferencia.ok) return { ok: false, erro: conferencia.erro }
    linhas = conferencia.linhas
  }

  // ------------------------------------------ o quilo (valor livre ou do ticket)
  const { data: quilo } =
    dados.quiloCentavos > 0 || daBalanca.length
      ? await supabase
          .from('produtos')
          .select('id, nome')
          .eq('modo_consumo', 'interno')
          .eq('nome', 'Refeição no quilo')
          .maybeSingle()
      : { data: null }

  for (const c of comandasUsadas) {
    // comanda com itens gravados (refeição + bebidas escolhidas na impressão)
    if (c.itens.length) {
      c.itens.forEach((item, i) =>
        linhas.push({ ...item, observacao: i === 0 ? `Comanda ${c.t.sequencial}` : item.observacao })
      )
      continue
    }
    linhas.push({
      // produto apagado depois da impressão: a linha segue só com o nome (como o quilo)
      produto_id: c.produto_id as string,
      produto_nome: c.descricao,
      quantidade: 1,
      preco_unit_centavos: c.t.centavos,
      opcoes: [],
      observacao: `Comanda ${c.t.sequencial}`,
      total_centavos: c.t.centavos,
    })
  }

  for (const t of daBalanca) {
    linhas.push({
      produto_id: quilo?.id ?? null,
      produto_nome: quilo?.nome ?? 'Refeição no quilo',
      quantidade: 1,
      preco_unit_centavos: t.centavos,
      opcoes: [],
      observacao: marcaDoTicket(t.sequencial),
      total_centavos: t.centavos,
    })
  }

  if (dados.quiloCentavos > 0) {
    linhas.push({
      produto_id: quilo?.id ?? null,
      produto_nome: quilo?.nome ?? 'Refeição no quilo',
      quantidade: 1,
      preco_unit_centavos: dados.quiloCentavos,
      opcoes: [],
      observacao: null,
      total_centavos: dados.quiloCentavos,
    })
  }

  const subtotal = linhas.reduce((s, l) => s + l.total_centavos, 0)

  // ------------------------------------------ grava: já pago, já recebido
  const { data: pedido, error: erroPedido } = await supabase
    .from('pedidos')
    .insert({
      // sem nome digitado no caixa, vale o nome que foi pra comanda
      cliente_nome: dados.clienteNome || comandasUsadas.find((c) => c.clienteNome)?.clienteNome || 'Cliente do balcão',
      // telefone é obrigatório no esquema; o balcão não tem — vai um marcador
      cliente_telefone: '00000000000',
      observacoes: dados.observacoes || null,
      subtotal_centavos: subtotal,
      desconto_centavos: 0,
      entrega_taxa_centavos: 0,
      total_centavos: subtotal,
      forma_pagamento: 'local',
      status_pagamento: 'pago',
      metodo_pagamento: dados.metodo,
      status: 'recebido',
      tipo_entrega: 'local',
      origem: 'balcao',
    })
    .select('id, numero')
    .single()

  if (erroPedido || !pedido) {
    console.error('[balcao] falha ao gravar o pedido', erroPedido)
    return { ok: false, erro: 'Não consegui registrar o lançamento. Tente de novo.' }
  }

  const { error: erroItens } = await supabase
    .from('pedido_itens')
    .insert(linhas.map((linha) => ({ ...linha, pedido_id: pedido.id })))

  if (erroItens) {
    await supabase.from('pedidos').delete().eq('id', pedido.id)
    return { ok: false, erro: 'Não consegui registrar os itens. Tente de novo.' }
  }

  // a comanda vale uma vez só
  if (comandasUsadas.length) {
    await supabase
      .from('comandas')
      .update({ status: 'lancada', pedido_id: pedido.id, lancada_em: new Date().toISOString() })
      .in(
        'id',
        comandasUsadas.map((c) => c.id)
      )
  }

  await supabase.from('pedido_eventos').insert({
    pedido_id: pedido.id,
    para: 'recebido',
    origem: 'admin',
  })

  // Imprime tudo, como o dono pediu: a comanda já entrou na fila pelo
  // gatilho do banco (status recebido); o recibo do cliente vai junto.
  await supabase.from('impressoes').insert({ pedido_id: pedido.id, via: 'recibo' })

  revalidatePath('/admin')
  return { ok: true, numero: pedido.numero, pedidoId: pedido.id }
}

const esquemaComanda = z.object({
  produtoId: z.string().uuid(),
  quantidade: z.number().int().min(1).max(20),
  // bebidas/sobremesa já escolhidas: saem preenchidas na comanda
  itens: z
    .array(
      z.object({
        produtoId: z.string().uuid(),
        quantidade: z.number().int().min(1).max(99),
        opcaoIds: z.array(z.string().uuid()).max(30),
      })
    )
    .max(30)
    .default([]),
  clienteNome: z.string().trim().max(60).optional(),
})

/**
 * Imprime comanda de refeição (buffet livre, almoço em família...): uma por
 * pessoa/mesa, com o preço do cardápio no código de barras. Não cria pedido:
 * o pedido nasce no caixa, quando a comanda é lida junto com as bebidas.
 */
export async function imprimirComandaAction(
  entrada: unknown
): Promise<{ ok: true; numeros: number[] } | { ok: false; erro: string }> {
  try {
    await exigirAdmin()
  } catch {
    return { ok: false, erro: 'Sessão expirada. Entre de novo.' }
  }
  const analise = esquemaComanda.safeParse(entrada)
  if (!analise.success) return { ok: false, erro: 'Dados inválidos.' }
  const { produtoId, quantidade, itens, clienteNome } = analise.data
  if (itens.length && quantidade > 1) {
    return { ok: false, erro: 'Com bebidas escolhidas, imprima uma comanda de cada vez.' }
  }

  const supabase = criarClienteAdmin()
  const { data: produto } = await supabase
    .from('produtos')
    .select('id, nome, preco_centavos, preco_promo_centavos, disponivel')
    .eq('id', produtoId)
    .maybeSingle()
  if (!produto || !produto.disponivel) return { ok: false, erro: 'Essa refeição não está disponível.' }
  const valorRefeicao = produto.preco_promo_centavos ?? produto.preco_centavos
  if (!valorRefeicao) return { ok: false, erro: 'Essa refeição está sem preço no cardápio.' }

  // bebidas: preço do banco, como qualquer pedido
  let extras: LinhaConferida[] = []
  if (itens.length) {
    const conferencia = await conferirItens(itens, { dispensarMinimo: true })
    if (!conferencia.ok) return { ok: false, erro: conferencia.erro }
    extras = conferencia.linhas
  }
  const refeicao: LinhaConferida = {
    produto_id: produto.id,
    produto_nome: produto.nome,
    quantidade: 1,
    preco_unit_centavos: valorRefeicao,
    opcoes: [],
    observacao: null,
    total_centavos: valorRefeicao,
  }
  const linhasComanda = [refeicao, ...extras]
  const valor = linhasComanda.reduce((s, l) => s + l.total_centavos, 0)
  if (valor > 99999) return { ok: false, erro: 'A comanda passou de R$ 999,99. Lance o resto direto no caixa.' }

  const { data: criadas, error } = await supabase
    .from('comandas')
    .insert(
      Array.from({ length: quantidade }, () => ({
        produto_id: produto.id,
        descricao: produto.nome,
        valor_centavos: valor,
        itens: linhasComanda,
        cliente_nome: clienteNome || null,
      }))
    )
    .select('id, numero')
  if (error || !criadas?.length) {
    console.error('[comanda] falha ao criar', error)
    return { ok: false, erro: 'Não consegui criar a comanda. Tente de novo.' }
  }

  const { error: erroFila } = await supabase
    .from('impressoes')
    .insert(criadas.map((c) => ({ comanda_id: c.id, via: 'comanda' })))
  if (erroFila) return { ok: false, erro: 'Comanda criada, mas não consegui mandar pra impressora.' }

  return { ok: true, numeros: criadas.map((c) => Number(c.numero)) }
}

/**
 * Comandas abertas de hoje, pro caixa achar pelo nome quando o cliente perde
 * o papel. Devolve o código de barras: o caixa lança como se tivesse bipado.
 */
export async function comandasAbertasAction(): Promise<
  | { ok: true; comandas: { codigo: string; numero: string; clienteNome: string | null; descricao: string; valor: number; hora: string }[] }
  | { ok: false; erro: string }
> {
  try {
    await exigirAdmin()
  } catch {
    return { ok: false, erro: 'Sessão expirada. Entre de novo.' }
  }
  const supabase = criarClienteAdmin()
  const { data, error } = await supabase
    .from('comandas')
    .select('numero, cliente_nome, descricao, valor_centavos, criado_em')
    .eq('status', 'aberta')
    .gte('criado_em', inicioDoDiaAtras(0).toISOString())
    .order('criado_em', { ascending: false })
    .limit(200)
  if (error) return { ok: false, erro: 'Não consegui buscar as comandas.' }
  return {
    ok: true,
    comandas: (data ?? []).map((c) => ({
      codigo: codigoComanda(Number(c.numero), c.valor_centavos),
      numero: String(Number(c.numero) % 100000).padStart(5, '0'),
      clienteNome: c.cliente_nome,
      descricao: c.descricao,
      valor: c.valor_centavos,
      hora: c.criado_em,
    })),
  }
}
