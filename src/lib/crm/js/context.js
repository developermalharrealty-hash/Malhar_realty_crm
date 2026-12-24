// ===========================================================================
// MALHAR REALTY CRM — shared app context
// ===========================================================================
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
  /** follow-up badge counts refreshed by app.js */
  fuCounts: { today: 0, upcoming: 0, overdue: 0 }
}
