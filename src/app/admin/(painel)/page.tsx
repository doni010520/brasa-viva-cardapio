import { AtualizacaoAutomatica } from '@/components/loja/atualizacao-automatica'
import { PainelPedidos, PedidosDoDia } from '@/components/admin/painel-pedidos'
import { SeletorDia } from '@/components/admin/seletor-dia'
import { ChaveDaLoja } from '@/components/admin/chave-da-loja'
import { buscarConfiguracoes, buscarHorarios, buscarPedidosDoPainel } from '@/lib/dados'
import { doFusoParaInstante, estadoDaLoja, hojeIso, inicioDoDiaAtras } from '@/lib/tempo'
import { moeda } from '@/lib/format'
import { criarClienteAdmin, usuarioAdminAtual } from '@/lib/supabase/server'
import { Cartao } from '@/components/ui'

import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

async function resumoDeHoje() {
  const supabase = criarClienteAdmin()
  const desde = inicioDoDiaAtras(0).toISOString()

  const { data } = await supabase
    .from('pedidos')
    .select('total_centavos, status')
    .gte('criado_em', desde)
    .neq('status', 'cancelado')
    .neq('status', 'aguardando_pagamento')

  const pedidos = data ?? []
  return {
    quantidade: pedidos.length,
    faturamento: pedidos.reduce((s, p) => s + (p.total_centavos as number), 0),
  }
}

/** 'YYYY-MM-DD' válido e que não está no futuro; senão, nada. */
function diaEscolhido(bruto: string | undefined, hoje: string) {
  if (!bruto || !/^\d{4}-\d{2}-\d{2}$/.test(bruto) || bruto > hoje) return null
  const [ano, mes, dia] = bruto.split('-').map(Number)
  const inicio = doFusoParaInstante(ano, mes, dia, 0, 0)
  if (Number.isNaN(inicio.getTime())) return null
  return { iso: bruto, inicio, fim: new Date(inicio.getTime() + 86400000) }
}

export default async function PaginaPedidos({
  searchParams,
}: {
  searchParams: Promise<{ data?: string }>
}) {
  const admin = await usuarioAdminAtual()
  if (!admin) redirect('/admin/login')

  const hojeDia = hojeIso()
  const escolhido = diaEscolhido((await searchParams).data, hojeDia)

  // outro dia: só a lista daquele dia, sem painel ao vivo
  if (escolhido && escolhido.iso !== hojeDia) {
    const [doDia, config] = await Promise.all([
      buscarPedidosDoPainel(undefined, escolhido.inicio.toISOString(), escolhido.fim.toISOString()),
      buscarConfiguracoes(),
    ])
    const [ano, mes, dia] = escolhido.iso.split('-')
    const validos = doDia.filter((p) => !['cancelado', 'aguardando_pagamento'].includes(p.status))
    return (
      <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-tinta-900">
              Pedidos de {dia}/{mes}/{ano}
            </h1>
            <p className="text-sm text-tinta-500">
              {validos.length} {validos.length === 1 ? 'pedido' : 'pedidos'}
              {admin.ehDono && ` · ${moeda(validos.reduce((s, p) => s + p.total_centavos, 0))}`}
              {' · '}toque no pedido para ver a nota fiscal e reimprimir.
            </p>
          </div>
          <SeletorDia dia={escolhido.iso} hoje={hojeDia} />
        </div>
        <PedidosDoDia pedidos={doDia} nfceAtiva={config.nfce_ativa} />
      </>
    )
  }

  const [pedidos, finalizados, config, horarios, hoje] = await Promise.all([
    buscarPedidosDoPainel([
      'aguardando_pagamento',
      'recebido',
      'em_preparo',
      'pronto',
      'saiu_para_entrega',
    ]),
    // pedidos de hoje que já saíram: continuam acessíveis pra nota fiscal e reimpressão
    buscarPedidosDoPainel(['retirado'], inicioDoDiaAtras(0).toISOString()),
    buscarConfiguracoes(),
    buscarHorarios(),
    resumoDeHoje(),
  ])

  const loja = estadoDaLoja(config, horarios)

  return (
    <>
      <AtualizacaoAutomatica segundos={15} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-tinta-900">Pedidos de hoje</h1>
          <p className="text-sm text-tinta-500">
            A tela se atualiza sozinha a cada 15 segundos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SeletorDia dia={hojeDia} hoje={hojeDia} />
          <ChaveDaLoja
            abertaManual={config.aberto_manual}
            abertaAgora={loja.aberta}
            motivo={loja.motivo}
          />
        </div>
      </div>

      <div
        className={`mb-5 grid gap-3 ${admin.ehDono ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}
      >
        <Indicador rotulo="Pedidos hoje" valor={String(hoje.quantidade)} />

        {/* dinheiro é assunto do dono; o atendente opera sem ver o caixa */}
        {admin.ehDono && (
          <Indicador rotulo="Faturamento hoje" valor={moeda(hoje.faturamento)} />
        )}

        <Indicador
          rotulo="Na cozinha"
          valor={String(pedidos.filter((p) => p.status === 'em_preparo').length)}
        />
        <Indicador
          rotulo="Prontos / em rota"
          valor={String(
            pedidos.filter((p) => ['pronto', 'saiu_para_entrega'].includes(p.status)).length
          )}
        />
      </div>

      <PainelPedidos pedidos={pedidos} finalizados={finalizados} nfceAtiva={config.nfce_ativa} />
    </>
  )
}

function Indicador({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Cartao className="p-3.5">
      <p className="text-xs font-medium text-tinta-500">{rotulo}</p>
      <p className="mt-0.5 text-xl font-black text-tinta-900 tabular-nums">{valor}</p>
    </Cartao>
  )
}
