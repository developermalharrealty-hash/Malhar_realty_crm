// ===========================================================================
// MALHAR REALTY CRM — shared app context
// ===========================================================================
import { state } from './api.js'

export const ctx = {
  /** re-render the current route (set by app.js) */
  _rerender: null,
  rerender() {
    if (this._rerender) this._rerender()
  },
  navigate(hash) {
    const target = hash.startsWith('#') ? hash : '#' + hash
    if (location.hash === target) {
      this.rerender()
    } else {
      location.hash = target
    }
  },
  /** silent reload of the open screen, set by each view; null = screen has nothing live */
  liveRefresh: null,
  /** pipeline_id query param for the current session (admins may switch) */
  pipelineParam() {
    if (!state.user || state.user.role !== 'admin') return null
    if (state.pipelineFilter === 'all') return 'all'
    if (state.pipelineFilter) return state.pipelineFilter
    return null
  },
  /** current pipeline display info */
  activePipeline() {
    const u = state.user
    let name = u.pipeline_name || 'Presales Pipeline'
    let code = u.pipeline_code || '—'
    let color = u.pipeline_color || '#157a6b'
    if (u.role === 'admin') {
      if (state.pipelineFilter === 'all') {
        return { name: 'All Pipelines', code: 'ALL', color: '#5b6488' }
      }
      if (state.pipelineFilter) {
        const p = (state.meta && state.meta.pipelines ? state.meta.pipelines : []).find(
          (x) => x.id === state.pipelineFilter
        )
        if (p) return { name: p.name, code: p.code, color: p.color || color }
      }
    }
    return { name, code, color }
  },
  /** follow-up badge counts refreshed by app.js */
  fuCounts: { today: 0, upcoming: 0, overdue: 0 }
}
