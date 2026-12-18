'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { criarClienteAdmin, exigirDono } from '@/lib/supabase/server'

type Resposta = { ok: true } | { ok: false; erro: string }

const esquemaConfig = z.object({
  nome: z.string().trim().min(2, 'Dê um nome à loja.').max(60),
  descricao: z.string().trim().max(200).optional(),
  logo_url: z.string().trim().max(500).optional(),
  cor_primaria: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida. Use o formato #RRGGBB.'),
  telefone: z.string().trim().max(20).optional(),
  whatsapp: z.string().trim().max(20).optional(),
  endereco: z.string().trim().max(200).optional(),
  cnpj: z.string().trim().max(20).optional(),
  // links do Google Maps vêm compridos, com dezenas de parâmetros — o teto é largo
  endereco_url: z
    .string()
    .trim()
    .max(600)
    .optional()
    .refine((v) => !v || /^https?:\/\//i.test(v), 'O link do endereço precisa começar com https://'),
  tempo_preparo_min: z.coerce.number().int().min(0).max(480),
  antecedencia_min: z.coerce.number().int().min(0).max(480),
  pedido_minimo_centavos: z.coerce.number().int().min(0).max(100_000_00),
  aceita_pagamento_online: z.boolean(),
  aceita_pagamento_local: z.boolean(),
  chave_pix: z.string().trim().max(120).optional(),
  aceita_pix: z.boolean(),
  aceita_cartao: z.boolean(),
  pix_expira_min: z.coerce.number().int().min(5).max(1440),
  aceita_consumo_local: z.boolean(),
  aceita_retirada: z.boolean(),
  aceita_entrega: z.boolean(),
  // campanha pós-pagamento
  instagram_url: z
    .string()
    .trim()
    .max(200)
    .optional()
    .refine((v) => !v || /^https?:\/\//i.test(v), 'O link do Instagram precisa começar com https://'),
  campanha_ativa: z.boolean(),
  campanha_titulo: z.string().trim().max(60).optional(),
  campanha_texto: z.string().trim().max(280).optional(),
  campanha_botao: z.string().trim().max(40).optional(),
  campanha_emoji: z.string().trim().max(8).optional(),
  tempo_entrega_min: z.coerce.number().int().min(0).max(480),
  entrega_gratis_acima_centavos: z.coerce.number().int().min(0).max(100_000_00).nullable(),
})

export async function salvarConfiguracoesAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }

  const analise = esquemaConfig.safeParse(entrada)
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? 'Dados inválidos.' }
  }
  const dados = analise.data

  if (!dados.aceita_pagamento_online && !dados.aceita_pagamento_local) {
    return { ok: false, erro: 'Deixe pelo menos uma forma de pagamento ligada.' }
  }
  if (!dados.aceita_consumo_local && !dados.aceita_retirada && !dados.aceita_entrega) {
    return { ok: false, erro: 'Deixe pelo menos uma forma de atender ligada.' }
  }
  if (dados.campanha_ativa && !dados.instagram_url) {
    return { ok: false, erro: 'Para ligar a campanha, informe o link do Instagram.' }
  }
  if (dados.aceita_pagamento_online && !dados.aceita_pix && !dados.aceita_cartao) {
    return {
      ok: false,
      erro: 'Com pagamento online ligado, deixe ao menos Pix ou cartão marcado.',
    }
  }

  const supabase = criarClienteAdmin()
  const { error } = await supabase
    .from('configuracoes')
    .update({
      ...dados,
      descricao: dados.descricao || null,
      logo_url: dados.logo_url || null,
      telefone: dados.telefone || null,
      whatsapp: dados.whatsapp || null,
      endereco: dados.endereco || null,
      endereco_url: dados.endereco_url || null,
      cnpj: dados.cnpj || null,
      chave_pix: dados.chave_pix || null,
      entrega_gratis_acima_centavos: dados.entrega_gratis_acima_centavos || null,
      instagram_url: dados.instagram_url || null,
      campanha_titulo: dados.campanha_titulo || null,
      campanha_texto: dados.campanha_texto || null,
      campanha_botao: dados.campanha_botao || null,
      campanha_emoji: dados.campanha_emoji || null,
    })
    .eq('id', 1)

  if (error) return { ok: false, erro: 'Não consegui salvar as configurações.' }

  revalidatePath('/', 'layout')
  revalidatePath('/admin', 'layout')
  return { ok: true }
}

// ------------------------------------------------------- bairros de entrega

const esquemaBairro = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, 'Informe o nome do bairro.').max(60),
  taxa_centavos: z.coerce.number().int().min(0).max(100_00),
  tempo_min: z.coerce.number().int().min(0).max(480),
  ativo: z.boolean(),
  ordem: z.coerce.number().int().min(0).max(999),
})

export async function salvarBairroAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }

  const analise = esquemaBairro.safeParse(entrada)
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? 'Dados inválidos.' }
  }
  const { id, ...campos } = analise.data

  const supabase = criarClienteAdmin()
  const { error } = id
    ? await supabase.from('bairros_entrega').update(campos).eq('id', id)
    : await supabase.from('bairros_entrega').insert(campos)

  if (error) {
    if (error.code === '23505') return { ok: false, erro: 'Esse bairro já está cadastrado.' }
    return { ok: false, erro: 'Não consegui salvar o bairro.' }
  }

  revalidatePath('/admin/config')
  revalidatePath('/checkout')
  return { ok: true }
}

export async function excluirBairroAction(id: string): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }

  const supabase = criarClienteAdmin()
  const { error } = await supabase.from('bairros_entrega').delete().eq('id', id)
  if (error) return { ok: false, erro: 'Não consegui apagar o bairro.' }

  revalidatePath('/admin/config')
  revalidatePath('/checkout')
  return { ok: true }
}

const esquemaHorarios = z.array(
  z.object({
    dia_semana: z.coerce.number().int().min(0).max(6),
    fechado: z.boolean(),
    abre: z.string().regex(/^\d{2}:\d{2}$/, 'Horário inválido.'),
    fecha: z.string().regex(/^\d{2}:\d{2}$/, 'Horário inválido.'),
  })
)

export async function salvarHorariosAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }

  const analise = esquemaHorarios.safeParse(entrada)
  if (!analise.success) {
    return { ok: false, erro: analise.error.issues[0]?.message ?? 'Horários inválidos.' }
  }

  const supabase = criarClienteAdmin()
  const { error } = await supabase
    .from('horarios')
    .upsert(analise.data, { onConflict: 'dia_semana' })

  if (error) return { ok: false, erro: 'Não consegui salvar os horários.' }

  revalidatePath('/', 'layout')
  revalidatePath('/admin', 'layout')
  return { ok: true }
}

// ------------------------------------------------------------------ nota fiscal

const so = (v: string) => v.replace(/\D/g, '')

const esquemaFiscal = z
  .object({
    razao_social: z.string().trim().max(60),
    inscricao_estadual: z.string().trim().max(20),
    crt: z.coerce.number().int().min(1).max(4),
    fiscal_logradouro: z.string().trim().max(60),
    fiscal_numero: z.string().trim().max(60),
    fiscal_complemento: z.string().trim().max(60).optional(),
    fiscal_bairro: z.string().trim().max(60),
    fiscal_cep: z.string().trim().max(10),
    fiscal_municipio_ibge: z.string().trim().refine((v) => so(v).length === 7, 'Código IBGE do município tem 7 dígitos.'),
    fiscal_municipio: z.string().trim().min(2).max(60),
    nfce_ativa: z.boolean(),
    nfce_ambiente: z.coerce.number().int().refine((v) => v === 1 || v === 2),
    nfce_serie: z.coerce.number().int().min(1).max(889),
    nfce_ncm_padrao: z.string().trim().refine((v) => so(v).length === 8, 'NCM padrão tem 8 dígitos.'),
    nfce_cfop_padrao: z.string().trim().regex(/^5\d{3}$/, 'CFOP padrão de venda no estado começa com 5 (ex.: 5102).'),
    nfce_csosn_padrao: z.enum(['102', '103', '300', '400', '500']),
  })
  .refine((d) => !d.fiscal_cep || so(d.fiscal_cep).length === 8, { message: 'CEP com 8 dígitos.' })

export async function salvarFiscalAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }
  const analise = esquemaFiscal.safeParse(entrada)
  if (!analise.success) return { ok: false, erro: analise.error.issues[0]?.message ?? 'Dados inválidos.' }
  const d = analise.data

  const supabase = criarClienteAdmin()
  const { error } = await supabase
    .from('configuracoes')
    .update({
      ...d,
      razao_social: d.razao_social || null,
      inscricao_estadual: so(d.inscricao_estadual) || null,
      fiscal_complemento: d.fiscal_complemento || null,
      fiscal_cep: so(d.fiscal_cep) || null,
      fiscal_municipio_ibge: so(d.fiscal_municipio_ibge),
      nfce_ncm_padrao: so(d.nfce_ncm_padrao),
      atualizado_em: new Date().toISOString(),
    })
    .eq('id', 1)
  if (error) return { ok: false, erro: 'Não consegui salvar os dados fiscais.' }

  revalidatePath('/admin', 'layout')
  return { ok: true }
}

/** Liga para a SEFAZ com o certificado e pergunta se o serviço está no ar. */
export async function testarSefazAction(): Promise<{ ok: boolean; mensagem: string }> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, mensagem: 'Só o dono pode fazer isso.' }
  }
  const { carregarCertificado } = await import('@/lib/nfce/certificado')
  const { statusServico } = await import('@/lib/nfce/sefaz')
  const { buscarConfiguracoes } = await import('@/lib/dados')
  try {
    const config = await buscarConfiguracoes()
    const ambiente = config.nfce_ambiente === 1 ? 1 : 2
    const r = await statusServico(ambiente, carregarCertificado())
    const nome = ambiente === 1 ? 'produção' : 'homologação (teste)'
    return r.cStat === '107'
      ? { ok: true, mensagem: `SEFAZ-BA em ${nome} respondeu: ${r.motivo}. Certificado aceito.` }
      : { ok: false, mensagem: `SEFAZ-BA (${nome}) respondeu ${r.cStat}: ${r.motivo}` }
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) }
  }
}

const esquemaComandaConfig = z.object({
  linhas: z
    .array(z.string().trim().max(22, 'Cada item cabe no máximo 22 letras.'))
    .max(20, 'No máximo 20 itens.')
    .transform((l) => l.filter(Boolean)),
  cabecalho: z.string().trim().max(96).optional(),
  rodape: z.string().trim().max(96).optional(),
  logo: z.boolean(),
  categoriasRefeicao: z.array(z.string().uuid()).max(50).default([]),
})

/** Itens, cabeçalho e rodapé da comanda de refeição impressa pelo sistema. */
export async function salvarComandaConfigAction(entrada: unknown): Promise<Resposta> {
  try {
    await exigirDono()
  } catch {
    return { ok: false, erro: 'Só o dono pode fazer isso. Se a sessão expirou, entre de novo.' }
  }
  const analise = esquemaComandaConfig.safeParse(entrada)
  if (!analise.success) return { ok: false, erro: analise.error.issues[0]?.message ?? 'Dados inválidos.' }
  const d = analise.data
  if (d.linhas.length === 0) return { ok: false, erro: 'Deixe pelo menos um item na comanda.' }

  const supabase = criarClienteAdmin()
  const { error } = await supabase
    .from('configuracoes')
    .update({
      comanda_linhas: d.linhas.map((l) => l.toUpperCase()),
      comanda_cabecalho: d.cabecalho || null,
      comanda_rodape: d.rodape || null,
      comanda_logo: d.logo,
      comanda_categorias_refeicao: d.categoriasRefeicao,
      atualizado_em: new Date().toISOString(),
    })
    .eq('id', 1)
  if (error) return { ok: false, erro: 'Não consegui salvar a comanda.' }

  revalidatePath('/admin', 'layout')
  return { ok: true }
}
