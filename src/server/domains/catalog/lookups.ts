// ===========================================================================
// Catalog snapshot used to resolve names (source, project, owner…) when
// presenting leads. Catalog collections are tiny, so a per-request snapshot is
// cheap and always consistent with renames.
// ===========================================================================
import 'server-only'
import { cols } from '../../db/mongo'
import type { PipelineDoc, ProjectDoc, SourceDoc, SubSourceDoc, UserDoc } from '../../db/types'

export interface Lookups {
  pipelines: Map<number, PipelineDoc>
  sources: Map<number, SourceDoc>
  subSources: Map<number, SubSourceDoc>
  projects: Map<number, ProjectDoc>
  users: Map<number, Pick<UserDoc, 'id' | 'name' | 'role' | 'active' | 'pipeline_id'>>
}

export async function loadLookups(): Promise<Lookups> {
  const c = await cols()
  const proj = { projection: { _id: 0 } }
  const [pipelines, sources, subSources, projects, users] = await Promise.all([
    c.pipelines.find({}, proj).toArray(),
    c.sources.find({}, proj).toArray(),
    c.subSources.find({}, proj).toArray(),
    c.projects.find({}, proj).toArray(),
    c.users.find({}, { projection: { _id: 0, id: 1, name: 1, role: 1, active: 1, pipeline_id: 1 } }).toArray(),
  ])
  return {
    pipelines: new Map(pipelines.map((x) => [x.id, x])),
    sources: new Map(sources.map((x) => [x.id, x])),
    subSources: new Map(subSources.map((x) => [x.id, x])),
    projects: new Map(projects.map((x) => [x.id, x])),
    users: new Map(users.map((x) => [x.id, x])),
  }
}

export function userName(lk: Lookups, id: number | null | undefined): string | null {
  if (!id) return null
  return lk.users.get(id)?.name || null
}
