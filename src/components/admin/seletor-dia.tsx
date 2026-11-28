'use client'

import { useRouter } from 'next/navigation'
import { CalendarDays } from 'lucide-react'

/**
 * Escolhe o dia dos pedidos. Hoje = painel ao vivo; outro dia = lista daquele
 * dia, pra achar um pedido antigo e emitir/reimprimir a nota fiscal.
 *
 * Só o calendário solto não se explicava (feedback do dono, 28/11/26): agora
 * tem rótulo e atalhos de Hoje / Ontem, e o calendário diz o que faz.
 */
function diaAntes(iso: string) {
  const [a, m, d] = iso.split('-').map(Number)
  const data = new Date(Date.UTC(a, m - 1, d - 1))
  return data.toISOString().slice(0, 10)
}

export function SeletorDia({ dia, hoje }: { dia: string; hoje: string }) {
  const router = useRouter()
  const ontem = diaAntes(hoje)
  const ir = (valor: string) => router.push(valor === hoje ? '/admin' : `/admin?data=${valor}`)

  const atalho = (valor: string, rotulo: string) => (
    <button
      type="button"
      onClick={() => ir(valor)}
      className={`rounded-lg px-3 py-1.5 font-semibold transition ${
        dia === valor ? 'bg-tinta-900 text-white' : 'text-tinta-600 hover:bg-tinta-100'
      }`}
    >
      {rotulo}
    </button>
  )

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium text-tinta-500">Ver pedidos de:</span>
      <div className="flex items-center gap-1 rounded-xl border border-tinta-200 bg-white p-1">
        {atalho(hoje, 'Hoje')}
        {atalho(ontem, 'Ontem')}
        <label
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
            dia !== hoje && dia !== ontem ? 'bg-tinta-900 text-white' : 'text-tinta-600 hover:bg-tinta-100'
          }`}
          title="Escolha um dia no calendário"
        >
          <CalendarDays className="h-4 w-4" />
          <span>Outro dia</span>
          <input
            type="date"
            value={dia}
            max={hoje}
            onChange={(e) => e.target.value && ir(e.target.value)}
            className="w-[8.5rem] bg-transparent outline-none [color-scheme:light]"
            aria-label="Escolher o dia dos pedidos"
          />
        </label>
      </div>
    </div>
  )
}
