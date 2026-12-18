import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { buscarConfiguracoes } from '@/lib/dados'
import { codigoComanda } from '@/lib/balanca'
import { comandaEscpos, comandaRefeicaoEscpos, danfeNfceEscpos, reciboEscpos } from '@/lib/escpos'
import { LOGO_COMANDA } from '@/lib/logo-comanda'
import { criarClienteAdmin } from '@/lib/supabase/server'
import type { Pedido } from '@/lib/types'

/**
 * Fila de impressão, consumida pelo agente que roda num PC do restaurante.
 *
 * GET  -> devolve as comandas pendentes, já em ESC/POS (base64)
 * POST -> o agente avisa o que imprimiu e o que falhou
 *
 * A comanda é montada AQUI, não no agente: assim mudar o layout do cupom
 * é mexer no servidor, sem ninguém ter que atualizar o programa da loja.
 */

const MAX_TENTATIVAS = 5

function autorizado(request: NextRequest) {
  const esperado = process.env.TOKEN_IMPRESSAO
  if (!esperado) return false

  const cabecalho = request.headers.get('authorization') ?? ''
  const token = cabecalho.replace(/^Bearer\s+/i, '').trim()

  // comparação de tamanho fixo evita vazar o token por tempo de resposta
  if (token.length !== esperado.length) return false
  let diferenca = 0
  for (let i = 0; i < token.length; i++) {
    diferenca |= token.charCodeAt(i) ^ esperado.charCodeAt(i)
  }
  return diferenca === 0
}

export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return Response.json({ erro: 'não autorizado' }, { status: 401 })
  }

  const supabase = criarClienteAdmin()

  const { data: pendentes, error } = await supabase
    .from('impressoes')
    .select('id, pedido_id, comanda_id, via, tentativas')
    .eq('status', 'pendente')
    .lt('tentativas', MAX_TENTATIVAS)
    .order('criado_em', { ascending: true })
    .limit(10)

  if (error) {
    return Response.json({ erro: 'falha ao ler a fila' }, { status: 500 })
  }
  if (!pendentes?.length) {
    return Response.json({ comandas: [] })
  }

  const config = await buscarConfiguracoes()

  const comandas = []
  for (const trabalho of pendentes) {
    // comanda de refeição: ainda não tem pedido, nasce no caixa
    if (trabalho.comanda_id) {
      const { data: comanda } = await supabase
        .from('comandas')
        .select('numero, descricao, valor_centavos, criado_em, itens, cliente_nome')
        .eq('id', trabalho.comanda_id)
        .maybeSingle()
      if (!comanda) {
        await supabase.from('impressoes').update({ status: 'erro', erro: 'comanda não encontrada' }).eq('id', trabalho.id)
        continue
      }
      const bytes = comandaRefeicaoEscpos({
        numero: comanda.numero,
        descricao: comanda.descricao,
        centavos: comanda.valor_centavos,
        criadoEm: comanda.criado_em,
        codigoBarras: codigoComanda(comanda.numero, comanda.valor_centavos),
        clienteNome: comanda.cliente_nome,
        cabecalho: config.comanda_cabecalho ?? config.nome,
        rodape: config.comanda_rodape,
        linhas: config.comanda_linhas,
        itens: ((comanda.itens ?? []) as { produto_nome: string; quantidade: number; total_centavos: number }[]).map(
          (i) => ({ nome: i.produto_nome, quantidade: i.quantidade, total: i.total_centavos })
        ),
        logo:
          config.comanda_logo === false
            ? null
            : { largura: LOGO_COMANDA.largura, altura: LOGO_COMANDA.altura, dados: Buffer.from(LOGO_COMANDA.base64, 'base64') },
      })
      comandas.push({
        id: trabalho.id,
        pedido: `C${String(comanda.numero % 100000).padStart(5, '0')}`,
        via: trabalho.via,
        escpos: Buffer.from(bytes).toString('base64'),
      })
      await supabase.from('impressoes').update({ tentativas: trabalho.tentativas + 1 }).eq('id', trabalho.id)
      continue
    }

    const { data } = await supabase
      .from('pedidos')
      .select('*, itens:pedido_itens(*)')
      .eq('id', trabalho.pedido_id)
      .maybeSingle()

    if (!data) {
      // pedido sumiu: não adianta insistir
      await supabase
        .from('impressoes')
        .update({ status: 'erro', erro: 'pedido não encontrado' })
        .eq('id', trabalho.id)
      continue
    }

    const pedido = data as Pedido

    // 'nfce' = DANFE da nota fiscal, impresso a partir do XML autorizado
    let danfe: Uint8Array | null = null
    if (trabalho.via === 'nfce') {
      const { data: nota } = await supabase
        .from('notas_fiscais')
        .select('xml')
        .eq('pedido_id', pedido.id)
        .eq('status', 'autorizada')
        .order('autorizada_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!nota?.xml) {
        await supabase
          .from('impressoes')
          .update({ status: 'erro', erro: 'nota autorizada não encontrada' })
          .eq('id', trabalho.id)
        continue
      }
      danfe = danfeNfceEscpos(nota.xml)
    }

    // 'recibo' é a via do cliente (comprovante de consumo); o resto é cozinha
    const bytes = danfe
      ? danfe
      : trabalho.via === 'recibo'
        ? reciboEscpos(pedido, {
            nome: config.nome,
            cnpj: config.cnpj,
            endereco: config.endereco,
            telefone: config.telefone,
          })
        : comandaEscpos(pedido, config.nome, config.cnpj)

    comandas.push({
      id: trabalho.id,
      pedido: String(pedido.numero).padStart(3, '0'),
      via: trabalho.via,
      // ESC/POS pronto: o agente só despeja na impressora
      escpos: Buffer.from(bytes).toString('base64'),
    })

    await supabase
      .from('impressoes')
      .update({ tentativas: trabalho.tentativas + 1 })
      .eq('id', trabalho.id)
  }

  return Response.json({ comandas })
}

const esquemaConfirmacao = z.object({
  resultados: z
    .array(
      z.object({
        id: z.string().uuid(),
        ok: z.boolean(),
        erro: z.string().max(300).optional(),
      })
    )
    .min(1)
    .max(20),
})

export async function POST(request: NextRequest) {
  if (!autorizado(request)) {
    return Response.json({ erro: 'não autorizado' }, { status: 401 })
  }

  const analise = esquemaConfirmacao.safeParse(await request.json().catch(() => null))
  if (!analise.success) {
    return Response.json({ erro: 'corpo inválido' }, { status: 400 })
  }

  const supabase = criarClienteAdmin()

  for (const resultado of analise.data.resultados) {
    await supabase
      .from('impressoes')
      .update(
        resultado.ok
          ? { status: 'impresso', impresso_em: new Date().toISOString(), erro: null }
          : { erro: resultado.erro ?? 'falha na impressora' }
      )
      .eq('id', resultado.id)
  }

  return Response.json({ ok: true })
}
