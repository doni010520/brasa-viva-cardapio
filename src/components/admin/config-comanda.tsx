'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Loader2, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { salvarComandaConfigAction } from '@/app/admin/(painel)/config/acoes'
import { Botao, Campo, Cartao, Rotulo } from '@/components/ui'
import type { Configuracoes } from '@/lib/types'

const MAX_ITENS = 20
const MAX_LETRAS = 22

/**
 * Configura a comanda de refeição impressa pelo sistema: os itens que o
 * garçom marca à caneta (bebidas, sobremesa), cabeçalho, rodapé e logo.
 * Substitui o configurador da balança UPX, que travava em 10 itens.
 */
export function ConfigComanda({
  config,
  categorias,
}: {
  config: Configuracoes
  categorias: { id: string; nome: string }[]
}) {
  const router = useRouter()
  const [salvando, salvar] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)

  const [linhas, setLinhas] = useState<string[]>(config.comanda_linhas?.length ? config.comanda_linhas : [''])
  const [cabecalho, setCabecalho] = useState(config.comanda_cabecalho ?? config.nome)
  const [rodape, setRodape] = useState(config.comanda_rodape ?? '')
  const [logo, setLogo] = useState(config.comanda_logo ?? true)
  const [deRefeicao, setDeRefeicao] = useState<string[]>(config.comanda_categorias_refeicao ?? [])

  function mudarLinha(i: number, valor: string) {
    setLinhas((l) => l.map((x, n) => (n === i ? valor.toUpperCase().slice(0, MAX_LETRAS) : x)))
  }
  function mover(i: number, delta: number) {
    setLinhas((l) => {
      const j = i + delta
      if (j < 0 || j >= l.length) return l
      const nova = [...l]
      ;[nova[i], nova[j]] = [nova[j], nova[i]]
      return nova
    })
  }

  function enviar() {
    setMsg(null)
    salvar(async () => {
      const r = await salvarComandaConfigAction({ linhas, cabecalho, rodape, logo, categoriasRefeicao: deRefeicao })
      setMsg(r.ok ? { ok: true, texto: 'Comanda salva. As próximas já saem assim.' } : { ok: false, texto: r.erro })
      router.refresh()
    })
  }

  const preenchidas = linhas.filter((l) => l.trim())

  return (
    <Cartao className="mt-6 space-y-4 p-4">
      <h2 className="flex items-center gap-2 font-bold text-tinta-900">
        <ReceiptText className="h-5 w-5" />
        Comanda de refeição
      </h2>
      <p className="text-sm text-tinta-500">
        A comanda que sai no Balcão para buffet livre e almoço em família. Os itens abaixo viram as linhas que o garçom
        marca à caneta (quantidade e valor). No fim sempre saem 3 linhas em branco para escrever o que não estiver na
        lista. Vale para as próximas comandas impressas.
      </p>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* ---------------------------------------------- edição */}
        <div className="space-y-4">
          <div>
            <Rotulo>Quais categorias são refeição?</Rotulo>
            <p className="text-xs text-tinta-500">
              Aparecem no passo 1 da comanda (a refeição). As outras (bebidas, doces, porções) ficam no passo 2.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {categorias.map((c) => {
                const marcada = deRefeicao.includes(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      setDeRefeicao((atual) => (marcada ? atual.filter((x) => x !== c.id) : [...atual, c.id]))
                    }
                    className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${
                      marcada
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-tinta-200 bg-white text-tinta-600 hover:border-tinta-400'
                    }`}
                  >
                    {marcada ? '✓ ' : ''}
                    {c.nome}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <Rotulo>Itens da comanda ({preenchidas.length} de {MAX_ITENS})</Rotulo>
            <ul className="mt-1 space-y-1.5">
              {linhas.map((linha, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="w-6 text-right text-xs text-tinta-400 tabular-nums">{i + 1}</span>
                  <Campo
                    value={linha}
                    onChange={(e) => mudarLinha(i, e.target.value)}
                    placeholder="Ex.: CERVEJA LATA"
                    maxLength={MAX_LETRAS}
                    className="py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => mover(i, -1)}
                    disabled={i === 0}
                    className="rounded-md p-1 text-tinta-400 hover:text-tinta-800 disabled:opacity-30"
                    aria-label="Subir item"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => mover(i, 1)}
                    disabled={i === linhas.length - 1}
                    className="rounded-md p-1 text-tinta-400 hover:text-tinta-800 disabled:opacity-30"
                    aria-label="Descer item"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinhas((l) => (l.length > 1 ? l.filter((_, n) => n !== i) : ['']))}
                    className="rounded-md p-1 text-tinta-400 hover:text-marca-600"
                    aria-label="Tirar item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            {linhas.length < MAX_ITENS && (
              <button
                type="button"
                onClick={() => setLinhas((l) => [...l, ''])}
                className="mt-2 flex items-center gap-1 text-sm font-medium text-tinta-600 hover:underline"
              >
                <Plus className="h-4 w-4" />
                Adicionar item
              </button>
            )}
            <p className="mt-1 text-xs text-tinta-400">Até {MAX_LETRAS} letras por item, sem acento no papel.</p>
          </div>

          <div>
            <Rotulo htmlFor="comanda-cabecalho">Cabeçalho (embaixo do logo)</Rotulo>
            <Campo
              id="comanda-cabecalho"
              value={cabecalho}
              onChange={(e) => setCabecalho(e.target.value)}
              placeholder="Ex.: Churrascaria Brasa Viva"
              maxLength={96}
            />
          </div>
          <div>
            <Rotulo htmlFor="comanda-rodape">Rodapé</Rotulo>
            <Campo
              id="comanda-rodape"
              value={rodape}
              onChange={(e) => setRodape(e.target.value)}
              placeholder="Ex.: Volte sempre!"
              maxLength={96}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-tinta-700">
            <input type="checkbox" checked={logo} onChange={(e) => setLogo(e.target.checked)} />
            Imprimir o logo do Brasa Viva no topo
          </label>
        </div>

        {/* ---------------------------------------------- prévia */}
        <div>
          <Rotulo>Prévia</Rotulo>
          <div className="mt-1 overflow-x-auto rounded-xl border border-tinta-200 bg-white p-4 font-mono text-[11px] leading-snug text-tinta-900">
            <div className="text-center">
              {logo && <p className="mb-1 font-sans font-black">[ logo Brasa Viva ]</p>}
              {cabecalho.trim() && <p className="font-bold">{cabecalho.toUpperCase()}</p>}
            </div>
            <p className="mt-2">SEQ.: 00012 DATA: 18.12.26 HORA: 12:07</p>
            <p className="font-bold">BUFFET LIVRE</p>
            <p className="my-1 text-center text-base font-black">TOTAL R$: 39.99</p>
            <p className="text-center tracking-[-0.15em]">▌▌█▌▌▌█▌█▌▌█▌▌▌█▌█▌▌▌</p>
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr>
                  <th className="border border-tinta-400 px-1 text-left">DESCRICAO</th>
                  <th className="w-14 border border-tinta-400 px-1">QUANT.</th>
                  <th className="w-14 border border-tinta-400 px-1">VALOR</th>
                </tr>
              </thead>
              <tbody>
                {preenchidas.map((l, i) => (
                  <tr key={i}>
                    <td className="border border-tinta-400 px-1">{l}</td>
                    <td className="border border-tinta-400" />
                    <td className="border border-tinta-400" />
                  </tr>
                ))}
                {[0, 1, 2].map((i) => (
                  <tr key={`vazia-${i}`}>
                    <td className="border border-tinta-400 px-1">&nbsp;</td>
                    <td className="border border-tinta-400" />
                    <td className="border border-tinta-400" />
                  </tr>
                ))}
                <tr>
                  <td className="border border-tinta-400 px-1 text-right font-bold" colSpan={2}>
                    TOTAL
                  </td>
                  <td className="border border-tinta-400" />
                </tr>
              </tbody>
            </table>
            {rodape.trim() && <p className="mt-2 text-center">{rodape.toUpperCase()}</p>}
          </div>
        </div>
      </div>

      {msg && <p className={`text-sm font-medium ${msg.ok ? 'text-emerald-700' : 'text-marca-600'}`}>{msg.texto}</p>}
      <Botao onClick={enviar} disabled={salvando}>
        {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
        Salvar comanda
      </Botao>
    </Cartao>
  )
}
