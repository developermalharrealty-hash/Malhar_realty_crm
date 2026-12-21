import { dispatch } from '@/server/router'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ slug: string[] }> }

async function handle(req: Request, context: Ctx) {
  const { slug } = await context.params
  return dispatch(req, slug || [])
}

export const GET = handle
export const POST = handle
export const PATCH = handle
export const PUT = handle
export const DELETE = handle
