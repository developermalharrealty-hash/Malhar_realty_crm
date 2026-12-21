'use client'

import { useEffect, useRef } from 'react'

export default function CrmApp() {
  const booted = useRef(false)

  useEffect(() => {
    if (booted.current) return
    booted.current = true
    import('@/lib/crm/app.js')
  }, [])

  return (
    <>
      <div id="root">
        <div className="boot-splash">
          <div className="boot-logo">M</div>
          <div className="boot-name">MALHAR REALTY</div>
          <div className="boot-sub">Presales CRM</div>
        </div>
      </div>
      <div id="toast-root" aria-live="polite" />
    </>
  )
}
