// Runs once when the Next.js server starts. Node-only work lives in
// instrumentation-node.ts so it is never bundled for the edge runtime, and it
// is skipped during `next build`.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
    await import('./instrumentation-node')
  }
}
