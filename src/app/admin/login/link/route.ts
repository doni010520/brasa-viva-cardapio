import { NextResponse, type NextRequest } from 'next/server'
import { criarClienteServidor } from '@/lib/supabase/server'

/**
 * Entrada no painel por link de uso único (magic link do Supabase).
 *
 * O link é gerado pelo suporte com a chave de serviço (auth admin
 * generate_link) e vale UMA vez, por pouco tempo: o Supabase invalida o
 * token ao confirmar. Serve pra mandar alguém direto a uma tela sem digitar
 * senha. Fica sob /admin/login porque o proxy deixa essa rota aberta.
 */
export async function GET(request: NextRequest) {
  // atrás do proxy o request.url é o endereço interno (0.0.0.0:3000)
  const base = process.env.NEXT_PUBLIC_URL_BASE || request.nextUrl.origin
  const tokenHash = request.nextUrl.searchParams.get('token_hash') ?? ''
  const proximo = request.nextUrl.searchParams.get('proximo') ?? '/admin'
  const destino = proximo.startsWith('/admin') && !proximo.startsWith('//') ? proximo : '/admin'

  if (!/^[a-f0-9]{20,}$/i.test(tokenHash)) {
    return NextResponse.redirect(new URL('/admin/login', base))
  }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash })
  if (error) {
    // link já usado ou vencido: cai no login normal
    return NextResponse.redirect(new URL('/admin/login', base))
  }
  return NextResponse.redirect(new URL(destino, base))
}
