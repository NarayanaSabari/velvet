import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { List, ListItem } from '@astryxdesign/core/List'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'

import { api } from '../../lib/api'
import type { Membership, Project } from '../../lib/types'
import { Button } from '../../ui/Button'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { EmptyState } from '../../ui/EmptyState'
import { ErrorNote } from '../../ui/ErrorNote'
import { Heading } from '../../ui/Heading'
import { ErrorState, LoadingState } from '../../ui/QueryState'
import { RelativeTime } from '../../ui/RelativeTime'
import { SelectField } from '../../ui/fields'
import { CopyField } from '../onboarding/AgentSetup'

export interface McpConnection {
  id: string
  project_key: string
  project_name: string
  client_name: string
  created_at: string
}

/** The resource URL clients bookmark: one workspace and one project. */
export function mcpResourceUrl(baseUrl: string, workspaceSlug: string, projectKey: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/mcp/${encodeURIComponent(workspaceSlug)}/${encodeURIComponent(projectKey)}`
}

export function mcpConnectionsQuery(slug: string) {
  return {
    queryKey: ['mcp-connections', slug] as const,
    queryFn: () => api.get<{ connections: McpConnection[] }>(`/w/${encodeURIComponent(slug)}/mcp/connections`),
  }
}

function McpClientTabs({ workspaceSlug, projectKey, url }: { workspaceSlug: string; projectKey: string; url: string }) {
  const tabsId = useId()
  const serverName = `velvet-${workspaceSlug}-${projectKey}`
  const [selected, setSelected] = useState<'claude-code' | 'claude-app' | 'codex'>('claude-code')

  return (
    <div>
      <TabList
        role="tablist"
        value={selected}
        onChange={(value) => setSelected(value as typeof selected)}
        hasDivider
        aria-label="Choose an MCP client"
      >
        <Tab value="claude-code" label="Claude Code" panelId={`${tabsId}-panel`} />
        <Tab value="claude-app" label="Claude web or desktop" panelId={`${tabsId}-panel`} />
        <Tab value="codex" label="Codex" panelId={`${tabsId}-panel`} />
      </TabList>
      <div id={`${tabsId}-panel`} role="tabpanel" aria-label={selected === 'claude-code' ? 'Claude Code' : selected === 'claude-app' ? 'Claude web or desktop' : 'Codex'} className="space-y-3 pt-4">
        {selected === 'claude-code' ? (
          <>
            <Text as="p" color="secondary" display="block">
              Run this in the same folder where you start Claude Code.
            </Text>
            <CopyField
              label="Claude Code setup command"
              value={`claude mcp add --transport http --client-id https://claude.ai/oauth/claude-code-client-metadata ${serverName} ${url}`}
              testId="mcp-claude-code"
            />
            <Text as="p" type="supporting" color="secondary" display="block" className="[overflow-wrap:anywhere]">
              In Claude Code, run <code className="font-mono">/mcp</code>, choose <code className="font-mono">{serverName}</code>, and approve the request in your browser.
            </Text>
          </>
        ) : null}
        {selected === 'claude-app' ? (
          <>
            <Text as="p" color="secondary" display="block">
              In Claude, open <span className="font-medium">Customize &gt; Connectors</span>, add a custom connector, and paste this URL.
            </Text>
            <CopyField label="Claude MCP server URL" value={url} testId="mcp-claude-app" />
          </>
        ) : null}
        {selected === 'codex' ? (
          <>
            <Text as="p" color="secondary" display="block">
              Run these in a terminal. The login command opens your browser so you can approve the connection.
            </Text>
            <CopyField
              label="Codex add command"
              value={`codex mcp add ${serverName} --url ${url}`}
              testId="mcp-codex-add"
            />
            <CopyField
              label="Codex login command"
              value={`codex mcp login ${serverName}`}
              testId="mcp-codex-login"
            />
          </>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Hosted MCP setup for one active project in the current workspace. The URL
 * and commands hold no secret: each client asks the person to approve access,
 * and the connection can be revoked below or from that client.
 */
export function McpSetup({ workspace, baseUrl }: { workspace: Membership; baseUrl: string }) {
  const slug = workspace.workspace_slug
  const setupHeadingId = useId()
  const connectionsHeadingId = useId()
  const client = useQueryClient()
  const projects = useQuery({
    queryKey: ['projects', slug, false],
    queryFn: () => api.get<{ projects: Project[] }>(`/w/${encodeURIComponent(slug)}/projects`),
  })
  const connections = useQuery(mcpConnectionsQuery(slug))
  const active = (projects.data?.projects ?? []).filter((project) => project.status === 'active')
  const [chosenKey, setChosenKey] = useState('')
  const projectKey = active.some((project) => project.key === chosenKey) ? chosenKey : (active[0]?.key ?? '')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/w/${encodeURIComponent(slug)}/mcp/connections/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      setConfirmingId(null)
      await client.invalidateQueries({ queryKey: mcpConnectionsQuery(slug).queryKey })
    },
  })
  const listed = connections.data?.connections ?? []

  return (
    <section aria-labelledby={setupHeadingId} className="space-y-5" data-testid="mcp-setup">
      <div className="space-y-3">
        <div>
          <Heading level={4} accessibilityLevel={3} id={setupHeadingId}>Connect an AI agent</Heading>
          <Text as="p" color="secondary" display="block" className="mt-1">
            Connect a hosted MCP client to one active project in {workspace.workspace_name}. The commands hold no secret; each client asks you to approve access in your browser.
          </Text>
        </div>

        {projects.isPending ? (
          <LoadingState className="">Loading projects…</LoadingState>
        ) : projects.error ? (
          <ErrorState
            message="Could not load projects."
            onRetry={() => void projects.refetch()}
            retrying={projects.isRefetching}
          />
        ) : active.length === 0 ? (
          <Text as="p" color="secondary" display="block">
            No active project yet. Create one under Connect a repository, then choose it here.
          </Text>
        ) : (
          <div className="space-y-3">
            <SelectField
              label="Project"
              value={projectKey}
              onChange={setChosenKey}
              options={active.map((project) => ({ value: project.key, label: `${project.name} (${project.key})` }))}
            />
            <McpClientTabs workspaceSlug={slug} projectKey={projectKey} url={mcpResourceUrl(baseUrl, slug, projectKey)} />
          </div>
        )}
      </div>

      <div className="space-y-3">
        <Heading level={4} accessibilityLevel={3} id={connectionsHeadingId}>MCP connections</Heading>
        {connections.isPending ? (
          <LoadingState className="">Loading MCP connections…</LoadingState>
        ) : connections.error ? (
          <ErrorState
            message="Could not load MCP connections."
            onRetry={() => void connections.refetch()}
            retrying={connections.isRefetching}
          />
        ) : listed.length === 0 ? (
          <EmptyState compact title="No MCP connections yet." message="Connect an agent above and approve it in your browser." />
        ) : (
          <>
            {revoke.error ? <ErrorNote>{revoke.error.message}</ErrorNote> : null}
            <div className="border-y border-grey-200">
              <List hasDividers density="balanced" edge="flush" aria-label="MCP connections">
                {listed.map((connection) => (
                  <ListItem
                    key={connection.id}
                    itemKey={connection.id}
                    label={(
                      <div className="flex flex-wrap items-center gap-3 py-1">
                        <div className="min-w-0 flex-1">
                          <Text as="p" weight="medium" display="block" className="break-words">{connection.client_name}</Text>
                          <p className="break-words text-xs text-grey-700">
                            {connection.project_name} ({connection.project_key})
                          </p>
                          <p className="text-xs text-grey-500">
                            Connected <RelativeTime iso={connection.created_at} />
                          </p>
                        </div>
                        <Button
                          variant="danger"
                          aria-label={`Revoke ${connection.client_name}`}
                          disabled={revoke.isPending}
                          onClick={() => {
                            revoke.reset()
                            setConfirmingId(connection.id)
                          }}
                        >
                          Revoke
                        </Button>
                        <ConfirmDialog
                          open={confirmingId === connection.id}
                          onClose={() => { revoke.reset(); setConfirmingId(null) }}
                          title={`Revoke ${connection.client_name}?`}
                          description={`This disconnects ${connection.client_name} from ${connection.project_name}. The client will need to approve access again to use MCP.`}
                          actionLabel="Confirm revoke"
                          pending={revoke.isPending}
                          error={revoke.error ? `${revoke.error.message} Try again, or cancel.` : null}
                          onConfirm={() => revoke.mutate(connection.id)}
                        />
                      </div>
                    )}
                  />
                ))}
              </List>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
