'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarDays } from 'lucide-react'

/**
 * Escolhe o dia dos pedidos. Hoje = painel ao vivo; outro dia = lista daquele
 * dia, pra achar um pedido antigo e emitir/reimprimir a nota fiscal.
 */
export function SeletorDia({ dia, hoje }: { dia: string; hoje: string }) {
  const router = useRouter()
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="flex items-center gap-1.5 rounded-xl border border-tinta-200 bg-white px-3 py-2 font-medium text-tinta-700">
        <CalendarDays className="h-4 w-4 text-tinta-500" />
        <input
          type="date"
          value={dia}
          max={hoje}
          onChange={(e) => {
            const valor = e.target.value
            if (!valor) return
            router.push(valor === hoje ? '/admin' : `/admin?data=${valor}`)
          }}
          className="bg-transparent outline-none"
          aria-label="Ver pedidos do dia"
        />
      </label>
      {dia !== hoje && (
        <Link href="/admin" className="font-medium text-marca-600 hover:underline">
          Voltar para hoje
        </Link>
      )}
    </div>
  )
}
