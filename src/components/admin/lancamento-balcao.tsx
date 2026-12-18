'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Banknote, Check, CreditCard, Loader2, Minus, Plus, Printer, QrCode, Scale, ScanBarcode, Search, Trash2 } from 'lucide-react'
import { comandasAbertasAction, imprimirComandaAction, lancarPedidoBalcaoAction } from '@/app/admin/(painel)/balcao/acoes'
import { lerTicketBalanca, pareceTicket, rotuloDoTicket, type TicketBalanca } from '@/lib/balanca'
import { precoDaLinha, ProvedorCarrinho, type EntradaCarrinho } from '@/components/carrinho-contexto'
import { ModalProduto } from '@/components/loja/modal-produto'
import { Botao, Campo, Cartao, Rotulo } from '@/components/ui'
import { moeda, paraCentavos } from '@/lib/format'
import { horaCurta } from '@/lib/tempo'
import { rotuloOpcao } from '@/lib/types'
import type { CategoriaComProdutos, Produto } from '@/lib/types'

type Metodo = 'pix' | 'cartao' | 'dinheiro'

const METODOS: { valor: Metodo; rotulo: string; icone: typeof QrCode }[] = [
  { valor: 'pix', rotulo: 'Pix', icone: QrCode },
  { valor: 'cartao', rotulo: 'Cartão', icone: CreditCard },
  { valor: 'dinheiro', rotulo: 'Dinheiro', icone: Banknote },
]

/**
 * A caixa registradora do balcão.
 *
 * Duas entradas: o valor da balança (quilo, digitado) e itens do cardápio
 * (montados no MESMO modal que o cliente usa no site — as regras de opções
 * valem igual). Tudo isso vira UM pedido, que nasce pago e recebido.
 *
 * O ProvedorCarrinho aqui existe só para o modal não quebrar: o item não vai
 * para o carrinho do site, vai para o lançamento (via aoConfirmar).
 */
export function LancamentoBalcao({
  categorias,
  categoriasRefeicao = [],
}: {
  categorias: CategoriaComProdutos[]
  categoriasRefeicao?: string[]
}) {
  const [modo, setModo] = useState<'comanda' | 'caixa'>('caixa')
  const aba = (valor: typeof modo, icone: React.ReactNode, titulo: string, texto: string) => (
    <button
      type="button"
      onClick={() => setModo(valor)}
      className={`flex flex-1 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
        modo === valor
          ? 'border-tinta-900 bg-tinta-900 text-white'
          : 'border-tinta-200 bg-white text-tinta-700 hover:border-tinta-400'
      }`}
    >
      {icone}
      <span>
        <span className="block text-sm font-bold">{titulo}</span>
        <span className={`block text-xs ${modo === valor ? 'text-white/75' : 'text-tinta-500'}`}>{texto}</span>
      </span>
    </button>
  )
  return (
    <ProvedorCarrinho>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        {aba('comanda', <Printer className="h-5 w-5 shrink-0" />, 'Imprimir comanda', 'Cliente chegando: buffet, almoço')}
        {aba('caixa', <ScanBarcode className="h-5 w-5 shrink-0" />, 'Cobrar no caixa', 'Passar comanda ou ticket e receber')}
      </div>
      {modo === 'comanda' ? (
        <ComandaRefeicao categorias={categorias} categoriasRefeicao={categoriasRefeicao} />
      ) : (
        <Caixa categorias={categorias} />
      )}
    </ProvedorCarrinho>
  )
}

function Caixa({ categorias }: { categorias: CategoriaComProdutos[] }) {
  const router = useRouter()
  const [lancando, lancar] = useTransition()

  const [quilo, setQuilo] = useState('')
  const [itens, setItens] = useState<EntradaCarrinho[]>([])
  const [clienteNome, setClienteNome] = useState('')
  const [metodo, setMetodo] = useState<Metodo>('pix')
  const [produtoAberto, setProdutoAberto] = useState<Produto | null>(null)
  const [erro, setErro] = useState('')
  const [ultimo, setUltimo] = useState<number | null>(null)
  const [tickets, setTickets] = useState<TicketBalanca[]>([])
  const [avisoTicket, setAvisoTicket] = useState('')

  const quiloCentavos = quilo ? paraCentavos(quilo) : 0
  const totalTickets = tickets.reduce((s, t) => s + t.centavos, 0)
  const totalItens = itens.reduce((s, i) => s + precoDaLinha(i) * i.quantidade, 0)
  const total = quiloCentavos + totalTickets + totalItens

  /** Ticket da balança lido no leitor de código de barras (vem como 13 números + Enter). */
  function lerTicket(codigo: string) {
    const leitura = lerTicketBalanca(codigo)
    if (!leitura.ok) {
      setAvisoTicket(leitura.erro)
      return
    }
    const t = leitura.ticket
    setTickets((atuais) => {
      if (atuais.some((a) => a.codigo.slice(0, 7) === t.codigo.slice(0, 7))) {
        setAvisoTicket(`${rotuloDoTicket(t)} já está neste lançamento.`)
        return atuais
      }
      setAvisoTicket('')
      return [...atuais, t]
    })
  }
  const lerTicketRef = useRef(lerTicket)
  useEffect(() => {
    lerTicketRef.current = lerTicket
  })

  // Leitor bipado com o cursor fora de um campo: o leitor "digita" muito
  // rápido (poucos ms entre teclas), então junta a rajada e lê no Enter.
  useEffect(() => {
    let buffer = ''
    let ultimaTecla = 0
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null
      if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) return
      const agora = Date.now()
      if (agora - ultimaTecla > 80) buffer = ''
      ultimaTecla = agora
      if (/^\d$/.test(e.key)) buffer += e.key
      else if (e.key === 'Enter' && pareceTicket(buffer)) {
        e.preventDefault()
        lerTicketRef.current(buffer)
        buffer = ''
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])
  const podeLancar = total > 0 && !lancando

  const produtos = useMemo(() => categorias.flatMap((c) => c.produtos), [categorias])

  function adicionarItem(item: EntradaCarrinho) {
    setItens((atuais) => [...atuais, item])
  }

  function mudarQuantidade(indice: number, delta: number) {
    setItens((atuais) =>
      atuais
        .map((i, n) => (n === indice ? { ...i, quantidade: i.quantidade + delta } : i))
        .filter((i) => i.quantidade > 0)
    )
  }

  function limpar() {
    setQuilo('')
    setTickets([])
    setAvisoTicket('')
    setItens([])
    setClienteNome('')
    setMetodo('pix')
    setErro('')
  }

  function confirmar() {
    if (!podeLancar) return
    setErro('')
    lancar(async () => {
      const resposta = await lancarPedidoBalcaoAction({
        quiloCentavos,
        tickets: tickets.map((t) => t.codigo),
        itens: itens.map((i) => ({
          produtoId: i.produtoId,
          quantidade: i.quantidade,
          // id repetido = quantidade da opção, mesmo contrato do checkout
          opcaoIds: i.opcoes.flatMap((o) => Array<string>(o.quantidade ?? 1).fill(o.id)),
        })),
        clienteNome,
        metodo,
      })
      if (!resposta.ok) {
        setErro(resposta.erro)
        return
      }
      setUltimo(resposta.numero)
      limpar()
      router.refresh()
    })
  }

  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-5">
      {/* ------------------------------------------------ o lançamento */}
      <div className="space-y-4 lg:col-span-3">

        <Cartao className="p-4">
          <Rotulo htmlFor="quilo">
            <span className="flex items-center gap-1.5">
              <Scale className="h-4 w-4" />
              Refeição no quilo: passe o ticket da balança no leitor ou digite o valor
            </span>
          </Rotulo>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-2xl font-bold text-tinta-400">R$</span>
            <Campo
              id="quilo"
              inputMode="decimal"
              autoFocus
              value={quilo}
              onChange={(e) => {
                const valor = e.target.value
                // o leitor cai aqui quando o cursor está no campo: 13 números = ticket
                if (pareceTicket(valor)) {
                  lerTicket(valor)
                  setQuilo('')
                } else setQuilo(valor)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
              placeholder="0,00"
              className="h-16 text-3xl font-black tabular-nums"
            />
          </div>
          <p className="mt-1.5 text-xs text-tinta-400">
            Com o leitor, o valor entra sozinho. Pode passar mais de um ticket (uma mesa com vários pratos).
            Deixe em branco se a pessoa não pegou quilo.
          </p>
          {avisoTicket && <p className="mt-2 text-sm font-medium text-marca-600">{avisoTicket}</p>}
          <ComandaPerdida aoEscolher={lerTicket} />
          {tickets.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {tickets.map((t) => (
                <li
                  key={t.codigo}
                  className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
                >
                  <span className="flex items-center gap-1.5">
                    <ScanBarcode className="h-4 w-4" />
                    {rotuloDoTicket(t)}
                  </span>
                  <span className="flex items-center gap-2">
                    <strong className="tabular-nums">{moeda(t.centavos)}</strong>
                    <button
                      type="button"
                      onClick={() => setTickets((a) => a.filter((x) => x.codigo !== t.codigo))}
                      className="rounded-md p-1 text-emerald-700 hover:text-marca-600"
                      aria-label={`Tirar ${rotuloDoTicket(t)}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>

        <Cartao className="p-4">
          <p className="font-semibold text-tinta-900">Mais alguma coisa do cardápio?</p>
          <p className="text-xs text-tinta-500">Toque no produto; opções e adicionais abrem como no site.</p>

          <div className="mt-3 space-y-3">
            {categorias.map((categoria) => (
              <div key={categoria.id}>
                <p className="mb-1.5 text-xs font-bold tracking-wide text-tinta-500 uppercase">
                  {categoria.nome}
                </p>
                <div className="flex flex-wrap gap-2">
                  {categoria.produtos.map((produto) => (
                    <button
                      key={produto.id}
                      type="button"
                      onClick={() => setProdutoAberto(produto)}
                      className="rounded-xl border border-tinta-200 bg-white px-3 py-2 text-left text-sm transition hover:border-tinta-400 hover:bg-tinta-50"
                    >
                      <span className="block font-semibold text-tinta-900">{produto.nome}</span>
                      <span className="block text-xs text-tinta-500">
                        {moeda(produto.preco_promo_centavos ?? produto.preco_centavos)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {produtos.length === 0 && (
              <p className="text-sm text-tinta-400">Nenhum produto disponível no cardápio agora.</p>
            )}
          </div>
        </Cartao>
      </div>

      {/* ------------------------------------------------ o resumo e o fechamento */}
      <div className="lg:col-span-2">
        <Cartao className="sticky top-28 p-4">
          <p className="font-bold text-tinta-900">Resumo</p>

          <ul className="mt-3 space-y-2 text-sm">
            {tickets.map((t) => (
              <li key={t.codigo} className="flex justify-between gap-2">
                <span className="text-tinta-700">
                  {t.tipo === 'comanda' ? `Refeição (${rotuloDoTicket(t)})` : `Refeição no quilo (${rotuloDoTicket(t)})`}
                </span>
                <span className="font-semibold tabular-nums">{moeda(t.centavos)}</span>
              </li>
            ))}
            {quiloCentavos > 0 && (
              <li className="flex justify-between gap-2">
                <span className="text-tinta-700">Refeição no quilo</span>
                <span className="font-semibold tabular-nums">{moeda(quiloCentavos)}</span>
              </li>
            )}
            {itens.map((item, indice) => (
              <li key={indice} className="rounded-lg bg-tinta-50 px-2.5 py-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-tinta-900">
                    {item.nome}
                    {item.opcoes.length > 0 && (
                      <span className="block text-xs text-tinta-500">
                        {item.opcoes.map((o) => rotuloOpcao(o)).join(', ')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {moeda(precoDaLinha(item) * item.quantidade)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => mudarQuantidade(indice, -1)}
                    className="rounded-md border border-tinta-200 bg-white p-1 text-tinta-600"
                    aria-label="Diminuir"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold tabular-nums">
                    {item.quantidade}
                  </span>
                  <button
                    type="button"
                    onClick={() => mudarQuantidade(indice, 1)}
                    className="rounded-md border border-tinta-200 bg-white p-1 text-tinta-600"
                    aria-label="Aumentar"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => mudarQuantidade(indice, -item.quantidade)}
                    className="ml-auto rounded-md p-1 text-tinta-400 hover:text-marca-600"
                    aria-label="Remover"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
            {total === 0 && (
              <li className="text-tinta-400">Nada lançado ainda.</li>
            )}
          </ul>

          <div className="mt-3 flex items-baseline justify-between border-t border-tinta-200 pt-3">
            <span className="font-bold text-tinta-900">Total</span>
            <span className="text-2xl font-black tabular-nums text-tinta-900">{moeda(total)}</span>
          </div>

          <div className="mt-4">
            <Rotulo htmlFor="cliente">Nome do cliente (opcional, sai no recibo e ajuda a achar o pedido depois)</Rotulo>
            <Campo
              id="cliente"
              value={clienteNome}
              onChange={(e) => setClienteNome(e.target.value)}
              placeholder="Ex.: Maria"
            />
          </div>

          <div className="mt-4">
            <Rotulo>Como pagou</Rotulo>
            <div className="mt-1 grid grid-cols-3 gap-2">
              {METODOS.map(({ valor, rotulo, icone: Icone }) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setMetodo(valor)}
                  className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition ${
                    metodo === valor
                      ? 'border-tinta-900 bg-tinta-900 text-white'
                      : 'border-tinta-200 bg-white text-tinta-700 hover:border-tinta-400'
                  }`}
                >
                  <Icone className="h-4 w-4" />
                  {rotulo}
                </button>
              ))}
            </div>
          </div>

          {erro && <p className="mt-3 text-sm font-medium text-marca-600">{erro}</p>}
          {ultimo !== null && !erro && (
            <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              Pedido #{String(ultimo).padStart(3, '0')} lançado — comanda e recibo foram para a
              impressora.
            </p>
          )}

          <Botao onClick={confirmar} disabled={!podeLancar} className="mt-4 h-12 w-full text-base">
            {lancando && <Loader2 className="h-4 w-4 animate-spin" />}
            Lançar {total > 0 && moeda(total)}
          </Botao>
          {(quiloCentavos > 0 || tickets.length > 0 || itens.length > 0) && (
            <Botao variante="fantasma" onClick={limpar} disabled={lancando} className="mt-2 w-full">
              Limpar
            </Botao>
          )}
        </Cartao>
      </div>

      {produtoAberto && (
        <ModalProduto
          produto={produtoAberto}
          lojaAberta
          onFechar={() => setProdutoAberto(null)}
          aoConfirmar={adicionarItem}
        />
      )}
    </div>
  )
}


/** Produto sem nenhuma escolha obrigatória/opcional entra com um toque. */
function semOpcoes(p: Produto) {
  return !(p.grupos_opcoes ?? []).some((g) => (g.opcoes ?? []).length > 0)
}

function Passo({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 font-bold text-tinta-900">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-tinta-900 text-xs text-white">
          {numero}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  )
}

/**
 * Imprimir comanda, em 3 passos com botões grandes (feito pra atendente com
 * fila na porta): 1) a refeição, 2) bebidas que o cliente já pediu (opcional),
 * 3) imprimir. O que for pedido depois o garçom marca à caneta e o caixa lança
 * ao passar a comanda no leitor.
 */
function ComandaRefeicao({
  categorias,
  categoriasRefeicao,
}: {
  categorias: CategoriaComProdutos[]
  categoriasRefeicao: string[]
}) {
  // Refeição = categoria em que tudo é servido só no salão (Buffet livre,
  // Almoço em família). Bebida "só no local" (ex.: refri de vidro) fica no
  // passo 2: por isso a regra é pela categoria inteira, não pelo produto.
  // O dono marca em Configurações quais categorias são refeição (buffet,
  // marmitex, grelha...). Sem nada marcado, vale a regra antiga: categoria
  // toda "só no local".
  const deRefeicao = useMemo(
    () =>
      categoriasRefeicao.length
        ? categorias.filter((c) => categoriasRefeicao.includes(c.id))
        : categorias.filter((c) => c.produtos.length > 0 && c.produtos.every((p) => p.modo_consumo === 'so_local')),
    [categorias, categoriasRefeicao]
  )
  const refeicoes = useMemo(() => deRefeicao.flatMap((c) => c.produtos), [deRefeicao])
  const nomeCategoria = useMemo(() => new Map(categorias.map((c) => [c.id, c.nome])), [categorias])
  // o resto do que se consome no salão: bebidas, sobremesas, porções
  const outras = useMemo(
    () =>
      categorias
        .filter((c) => !deRefeicao.includes(c))
        .filter((c) => c.produtos.length > 0),
    [categorias, deRefeicao]
  )

  const [refeicao, setRefeicao] = useState<Produto | null>(null)
  const [extras, setExtras] = useState<EntradaCarrinho[]>([])
  const [quantidade, setQuantidade] = useState(1)
  const [produtoAberto, setProdutoAberto] = useState<Produto | null>(null)
  const [categoriaAberta, setCategoriaAberta] = useState<string | null>(null)
  const [clienteNome, setClienteNome] = useState('')
  const [imprimindo, imprimir] = useTransition()
  const [feito, setFeito] = useState('')
  const [erro, setErro] = useState('')

  const precoRefeicao = refeicao ? (refeicao.preco_promo_centavos ?? refeicao.preco_centavos) : 0
  const totalExtras = extras.reduce((s, i) => s + precoDaLinha(i) * i.quantidade, 0)
  const total = precoRefeicao + totalExtras
  const qtdDe = (id: string) => extras.filter((e) => e.produtoId === id).reduce((s, e) => s + e.quantidade, 0)

  function tocarExtra(p: Produto) {
    setFeito('')
    if (!semOpcoes(p)) {
      setProdutoAberto(p)
      return
    }
    setExtras((atuais) => {
      const i = atuais.findIndex((e) => e.produtoId === p.id && e.opcoes.length === 0)
      if (i >= 0) return atuais.map((e, n) => (n === i ? { ...e, quantidade: e.quantidade + 1 } : e))
      return [
        ...atuais,
        {
          produtoId: p.id,
          nome: p.nome,
          imagemUrl: p.imagem_url,
          precoBaseCentavos: p.preco_promo_centavos ?? p.preco_centavos,
          opcoes: [],
          observacao: '',
          quantidade: 1,
        },
      ]
    })
    setQuantidade(1)
  }

  function tirarUm(id: string) {
    setExtras((atuais) => {
      const i = atuais.map((e) => e.produtoId).lastIndexOf(id)
      if (i < 0) return atuais
      return atuais
        .map((e, n) => (n === i ? { ...e, quantidade: e.quantidade - 1 } : e))
        .filter((e) => e.quantidade > 0)
    })
  }

  function recomecar() {
    setRefeicao(null)
    setCategoriaAberta(null)
    setClienteNome('')
    setExtras([])
    setQuantidade(1)
    setErro('')
  }

  function confirmar() {
    if (!refeicao) return
    setErro('')
    setFeito('')
    imprimir(async () => {
      const r = await imprimirComandaAction({
        produtoId: refeicao.id,
        quantidade,
        clienteNome,
        itens: extras.map((i) => ({
          produtoId: i.produtoId,
          quantidade: i.quantidade,
          opcaoIds: i.opcoes.flatMap((o) => Array<string>(o.quantidade ?? 1).fill(o.id)),
        })),
      })
      if (!r.ok) {
        setErro(r.erro)
        return
      }
      const nums = r.numeros.map((n) => String(n % 100000).padStart(5, '0'))
      setFeito(
        nums.length === 1
          ? `Comanda ${nums[0]} impressa. Pode entregar ao cliente.`
          : `Comandas ${nums.join(', ')} impressas. Pode entregar aos clientes.`
      )
      recomecar()
    })
  }

  if (refeicoes.length === 0) {
    return (
      <Cartao className="mt-5 p-6 text-tinta-600">
        Nenhuma refeição de salão cadastrada. No Cardápio, marque a refeição (ex.: Buffet livre) como “só no local”.
      </Cartao>
    )
  }

  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {feito && (
          <p className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">
            <Check className="h-5 w-5 shrink-0" />
            {feito}
          </p>
        )}

        <Passo numero={1} titulo="Qual a refeição?">
          <div className="flex flex-wrap gap-2">
            {refeicoes.map((r) => {
              const ativo = refeicao?.id === r.id
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    // tocar de novo na mesma desmarca
                    setRefeicao(ativo ? null : r)
                    setFeito('')
                  }}
                  aria-pressed={ativo}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                    ativo
                      ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-200'
                      : 'border-tinta-200 bg-white hover:border-tinta-400'
                  }`}
                >
                  {/* "2 PESSOAS" sozinho não diz nada: a categoria vai junto */}
                  <span className="block text-[10px] font-bold tracking-wide text-tinta-400 uppercase">
                    {nomeCategoria.get(r.categoria_id ?? '') ?? ''}
                  </span>
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-tinta-900">{r.nome}</span>
                    {ativo && <Check className="h-4 w-4 shrink-0 text-emerald-600" />}
                  </span>
                  <span className="block text-xs text-tinta-500 tabular-nums">
                    {moeda(r.preco_promo_centavos ?? r.preco_centavos)}
                  </span>
                </button>
              )
            })}
          </div>
        </Passo>

        <Passo numero={2} titulo="Pediu mais alguma coisa? (opcional)">
          <p className="-mt-1 mb-3 text-sm text-tinta-500">
            Toque na categoria e depois no produto para somar. Se não pediu nada agora, pule: o garçom marca depois.
          </p>
          {/* categorias primeiro: poucos botões grandes; a escolhida abre os produtos */}
          <div className="flex flex-wrap gap-2">
            {outras.map((cat) => {
              const ativa = categoriaAberta === cat.id
              const qtd = cat.produtos.reduce((s, p) => s + qtdDe(p.id), 0)
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoriaAberta(ativa ? null : cat.id)}
                  className={`relative rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${
                    ativa
                      ? 'border-tinta-900 bg-tinta-900 text-white'
                      : 'border-tinta-200 bg-white text-tinta-900 hover:border-tinta-400'
                  }`}
                >
                  {cat.nome}
                  {qtd > 0 && (
                    <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-xs font-bold text-white tabular-nums">
                      {qtd}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <div className="mt-3">
            {outras
              .filter((cat) => cat.id === categoriaAberta)
              .map((cat) => (
              <div key={cat.id} className="rounded-xl bg-tinta-50 p-3">
                <p className="mb-1.5 text-xs font-bold tracking-wide text-tinta-500 uppercase">{cat.nome}</p>
                <div className="flex flex-wrap gap-2">
                  {cat.produtos.map((p) => {
                    const qtd = qtdDe(p.id)
                    return (
                      <div
                        key={p.id}
                        className={`relative flex overflow-hidden rounded-xl border text-sm transition ${
                          qtd ? 'border-emerald-600 bg-emerald-50' : 'border-tinta-200 bg-white hover:border-tinta-400'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => tocarExtra(p)}
                          className="flex-1 px-3 py-2 text-left"
                        >
                          <span className="block font-semibold text-tinta-900">{p.nome}</span>
                          <span className="block text-xs text-tinta-500 tabular-nums">
                            {moeda(p.preco_promo_centavos ?? p.preco_centavos)}
                          </span>
                        </button>
                        {qtd > 0 && (
                          <div className="flex items-center border-l border-emerald-200 bg-white">
                            <span className="flex h-full w-8 items-center justify-center font-bold text-emerald-700 tabular-nums">
                              {qtd}
                            </span>
                            <button
                              type="button"
                              onClick={() => tirarUm(p.id)}
                              className="flex h-full w-8 items-center justify-center text-tinta-500 hover:bg-marca-50 hover:text-marca-600"
                              aria-label={`Tirar um ${p.nome}`}
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </Passo>
      </div>

      {/* ---------------------------------------------- passo 3: conferir e imprimir */}
      <div>
        <Cartao className="sticky top-28 space-y-3 p-4">
          <h2 className="flex items-center gap-2 font-bold text-tinta-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-tinta-900 text-xs text-white">
              3
            </span>
            Imprimir
          </h2>

          {!refeicao ? (
            <p className="rounded-lg bg-tinta-50 p-3 text-sm text-tinta-500">
              Escolha a refeição no passo 1. Para desmarcar, toque nela de novo.
            </p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              <li className="flex justify-between gap-2 font-semibold">
                <span>{refeicao.nome}</span>
                <span className="tabular-nums">{moeda(precoRefeicao)}</span>
              </li>
              {extras.map((e, i) => (
                <li key={i} className="flex justify-between gap-2 text-tinta-700">
                  <span>
                    {e.quantidade}x {e.nome}
                  </span>
                  <span className="tabular-nums">{moeda(precoDaLinha(e) * e.quantidade)}</span>
                </li>
              ))}
            </ul>
          )}

          {refeicao && extras.length === 0 && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-tinta-50 p-2.5">
              <span className="text-sm font-semibold text-tinta-700">Quantas pessoas?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQuantidade((q) => Math.max(1, q - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-tinta-200 bg-white text-tinta-700"
                  aria-label="Menos uma"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center font-bold tabular-nums">{quantidade}</span>
                <button
                  type="button"
                  onClick={() => setQuantidade((q) => Math.min(20, q + 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-tinta-200 bg-white text-tinta-700"
                  aria-label="Mais uma"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          {refeicao && extras.length === 0 && quantidade > 1 && (
            <p className="-mt-1 text-xs text-tinta-500">Sai uma comanda para cada pessoa.</p>
          )}

          {refeicao && (
            <div>
              <label htmlFor="comanda-cliente" className="mb-1 block text-sm font-semibold text-tinta-700">
                Nome do cliente
              </label>
              <input
                id="comanda-cliente"
                value={clienteNome}
                onChange={(e) => setClienteNome(e.target.value)}
                placeholder="Ex.: Maria"
                maxLength={60}
                autoComplete="off"
                className="h-10 w-full rounded-xl border border-tinta-200 bg-white px-3 text-sm outline-none focus:border-tinta-900"
              />
              <p className="mt-1 text-xs text-tinta-500">Sai na comanda. Se o cliente perder o papel, o caixa acha pelo nome.</p>
            </div>
          )}

          {refeicao && (
            <div className="space-y-1 border-t border-tinta-200 pt-3">
              {quantidade > 1 && extras.length === 0 ? (
                <>
                  <div className="flex justify-between text-sm text-tinta-600">
                    <span>Cada comanda</span>
                    <span className="tabular-nums">{moeda(total)}</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="font-bold">Total ({quantidade} comandas)</span>
                    <span className="text-xl font-black tabular-nums">{moeda(total * quantidade)}</span>
                  </div>
                </>
              ) : (
                <div className="flex items-baseline justify-between">
                  <span className="font-bold">Total da comanda</span>
                  <span className="text-xl font-black tabular-nums">{moeda(total)}</span>
                </div>
              )}
            </div>
          )}

          {erro && <p className="rounded-lg bg-marca-50 p-2.5 text-sm font-medium text-marca-600">{erro}</p>}

          <Botao onClick={confirmar} disabled={!refeicao || imprimindo} className="h-11 w-full">
            {imprimindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            {quantidade > 1 && extras.length === 0 ? `Imprimir ${quantidade} comandas` : 'Imprimir comanda'}
          </Botao>
          {(refeicao || extras.length > 0) && (
            <Botao variante="fantasma" onClick={recomecar} disabled={imprimindo} className="w-full">
              Começar de novo
            </Botao>
          )}
        </Cartao>
      </div>

      {produtoAberto && (
        <ModalProduto
          produto={produtoAberto}
          lojaAberta
          onFechar={() => setProdutoAberto(null)}
          aoConfirmar={(item) => {
            setExtras((a) => [...a, item])
            setQuantidade(1)
          }}
        />
      )}
    </div>
  )
}

type ComandaAberta = { codigo: string; numero: string; clienteNome: string | null; descricao: string; valor: number; hora: string }

/** Cliente perdeu o papel: acha a comanda aberta de hoje pelo nome e lança como se tivesse bipado. */
function ComandaPerdida({ aoEscolher }: { aoEscolher: (codigo: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const [carregando, carregar] = useTransition()
  const [lista, setLista] = useState<ComandaAberta[]>([])
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  function abrir() {
    setAberto(true)
    setErro('')
    setBusca('')
    carregar(async () => {
      const r = await comandasAbertasAction()
      if (r.ok) setLista(r.comandas)
      else setErro(r.erro)
    })
  }

  const termo = busca.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const achadas = termo
    ? lista.filter((c) =>
        `${c.clienteNome ?? ''} ${c.numero}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(termo)
      )
    : lista

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={abrir}
        className="mt-3 flex items-center gap-1.5 rounded-xl border border-dashed border-tinta-300 px-3 py-2 text-sm font-medium text-tinta-700 hover:border-tinta-500"
      >
        <Search className="h-4 w-4" />
        Comanda perdida? Procurar pelo nome
      </button>
    )
  }

  return (
    <div className="mt-3 rounded-xl border border-tinta-200 bg-tinta-50 p-3">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Digite o nome do cliente"
          className="h-10 flex-1 rounded-xl border border-tinta-200 bg-white px-3 text-sm outline-none focus:border-tinta-900"
        />
        <Botao variante="fantasma" onClick={() => setAberto(false)}>
          Fechar
        </Botao>
      </div>
      {carregando && <Loader2 className="mt-3 h-5 w-5 animate-spin text-tinta-500" />}
      {erro && <p className="mt-2 text-sm text-marca-600">{erro}</p>}
      {!carregando && !erro && (
        <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {achadas.length === 0 && <li className="text-sm text-tinta-500">Nenhuma comanda aberta hoje com esse nome.</li>}
          {achadas.map((c) => (
            <li key={c.codigo}>
              <button
                type="button"
                onClick={() => {
                  aoEscolher(c.codigo)
                  setAberto(false)
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-tinta-200 bg-white px-3 py-2 text-left text-sm hover:border-emerald-600"
              >
                <span>
                  <span className="block font-semibold text-tinta-900">{c.clienteNome || 'Sem nome'}</span>
                  <span className="block text-xs text-tinta-500">
                    Comanda {c.numero} · {c.descricao} · {horaCurta(c.hora)}
                  </span>
                </span>
                <span className="font-bold tabular-nums">{moeda(c.valor)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
