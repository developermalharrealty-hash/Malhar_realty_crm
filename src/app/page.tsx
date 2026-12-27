import CrmApp from '@/components/CrmApp'
import { currentBuild } from '@/server/core/build'

// Rendered per visit and never stored by browsers or networks: always the latest CRM.
export const dynamic = 'force-dynamic'

export default function HomePage() {
  return (
    <>
      <meta name="crm-build" content={currentBuild()} />
      <CrmApp />
    </>
  )
}
