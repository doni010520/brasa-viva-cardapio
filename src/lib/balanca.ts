/**
 * Ticket da balança de self-service (UPX Restaurante).
 *
 * A balança imprime um EAN-13 de "preço variável" no formato configurado no
 * programa da UPX como "Prefixos + Sequencial + Total a pagar":
 *
 *   2 0 SSSSS TTTTT D
 *   │ │   │     │   └ dígito verificador do EAN-13
 *   │ │   │     └ total a pagar em centavos (01800 = R$ 18,00)
 *   │ │   └ número sequencial da comanda na balança
 *   └─┴ prefixo 1 (sempre 2: faixa de uso interno da loja) e prefixo 2
 *
 * Exemplo real do configurador: 2000028018009 = comanda 00028, R$ 18,00.
 *
 * O leitor USB "digita" os 13 números e um Enter, então basta reconhecer o
 * padrão no texto que chegou.
 */

export type TicketBalanca = {
  codigo: string
  sequencial: string
  centavos: number
  /** 'balanca' = ticket da UPX (prefixo 20); 'comanda' = comanda impressa pelo sistema (prefixo 21) */
  tipo: 'balanca' | 'comanda'
}

/** Prefixo das comandas do sistema; a balança UPX usa 20. */
export const PREFIXO_COMANDA = '21'

/** Código de barras da comanda do sistema: 2 1 NNNNN TTTTT D. */
export function codigoComanda(numero: number, centavos: number) {
  const doze = `${PREFIXO_COMANDA}${String(numero % 100000).padStart(5, '0')}${String(centavos).padStart(5, '0')}`
  return doze + digitoEan13(doze)
}

export type LeituraTicket = { ok: true; ticket: TicketBalanca } | { ok: false; erro: string }

/** Dígito verificador do EAN-13 a partir dos 12 primeiros dígitos. */
export function digitoEan13(doze: string) {
  const soma = [...doze].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return (10 - (soma % 10)) % 10
}

/** Parece um ticket? (13 dígitos começando com 2) — usado para decidir se trata como leitura. */
export function pareceTicket(texto: string) {
  return /^2\d{12}$/.test(texto.trim())
}

export function lerTicketBalanca(texto: string): LeituraTicket {
  const codigo = texto.trim()
  if (!pareceTicket(codigo)) {
    return { ok: false, erro: 'Isso não é um ticket da balança (o código tem 13 números e começa com 2).' }
  }
  if (digitoEan13(codigo.slice(0, 12)) !== Number(codigo[12])) {
    return { ok: false, erro: 'Leitura falhou (dígito verificador não confere). Passe o ticket de novo.' }
  }
  const sequencial = codigo.slice(2, 7)
  const centavos = Number(codigo.slice(7, 12))
  if (centavos <= 0) {
    return {
      ok: false,
      erro:
        'O ticket veio sem valor. No programa da balança, o código de barras tem que estar em "Prefixos + Sequencial + Total a pagar".',
    }
  }
  const tipo = codigo.slice(0, 2) === PREFIXO_COMANDA ? 'comanda' : 'balanca'
  return { ok: true, ticket: { codigo, sequencial, centavos, tipo } }
}

/** Texto gravado na linha do pedido: é por ele que o sistema percebe ticket repetido. */
export function marcaDoTicket(sequencial: string) {
  return `Ticket da balança ${sequencial}`
}

/** Como o ticket aparece pra atendente. */
export function rotuloDoTicket(t: TicketBalanca) {
  return t.tipo === 'comanda' ? `Comanda ${t.sequencial}` : `Ticket ${t.sequencial}`
}
