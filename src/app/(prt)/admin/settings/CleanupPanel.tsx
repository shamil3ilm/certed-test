'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  CLEANUP_ITEMS,
  CLEANUP_KEYS,
  normalizeCleanupPolicy,
  type CleanupKey,
  type CleanupPolicy,
} from '@/lib/cleanup/policy'
import type { CleanupRunSummary } from '@/lib/services/cleanup'
import { AlertBanner, Panel, SEGMENTED_GROUP, cx, segmentedButtonClass } from '@/lib/ui'
import { LocalTime } from '../../LocalTime'
import { useUI } from '../../Providers'
import { assertActionOk } from '../../action-client'
import { runMonthlyCleanupAction, saveCleanupPolicyAction } from './actions'

export function CleanupPanel({
  initialPolicy,
  initialLastCleanupAt,
}: {
  initialPolicy: CleanupPolicy
  initialLastCleanupAt: string | null
}) {
  const router = useRouter()
  const { confirm, toast } = useUI()
  const [policy, setPolicy] = useState<CleanupPolicy>(() => normalizeCleanupPolicy(initialPolicy))
  const [lastCleanupAt, setLastCleanupAt] = useState<string | null>(initialLastCleanupAt)
  const [summary, setSummary] = useState<CleanupRunSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'run' | null>(null)

  const selectedItems = CLEANUP_ITEMS.filter((item) => policy[item.key])

  function buildFormData(): FormData {
    const formData = new FormData()
    for (const key of CLEANUP_KEYS) {
      formData.set(key, policy[key] ? 'erase' : 'keep')
    }
    return formData
  }

  function setChoice(key: CleanupKey, erase: boolean) {
    setPolicy((prev) => ({ ...prev, [key]: erase }))
  }

  async function onSave() {
    setBusy('save')
    setError(null)
    try {
      assertActionOk(await saveCleanupPolicyAction(buildFormData()), 'Could not save cleanup preferences')
      toast('Cleanup preferences saved', 'success')
      router.refresh()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save cleanup preferences'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setBusy(null)
    }
  }

  async function onRunCleanup() {
    if (selectedItems.length === 0) return
    const confirmed = await confirm({
      title: 'Run monthly cleanup now?',
      message: `This will permanently erase: ${selectedItems.map((i) => i.label).join(', ')}. Financial records, class sessions, attendance, assignments, submissions, and audit logs are never touched.`,
      confirmLabel: 'Run cleanup',
      variant: 'danger',
    })
    if (!confirmed) return

    setBusy('run')
    setError(null)
    try {
      const res = await runMonthlyCleanupAction(buildFormData())
      if (!res.ok) throw new Error(res.error)
      setSummary(res.data)
      setLastCleanupAt(res.data.ranAt)
      toast(`Cleanup complete (${res.data.totalDeleted} removed)`, 'success')
      router.refresh()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not run cleanup'
      setError(msg)
      toast(msg, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel title="Monthly data cleanup" className="mt-8">
      <p className="text-sm text-slate-600">
        Choose what to keep and what to erase when running monthly cleanup. Session history, attendance, assignments,
        submissions, grades, financial documents, and audit logs are always kept.
      </p>
      {lastCleanupAt && (
        <p className="mt-1 text-xs text-slate-600">
          Last cleanup run: <LocalTime iso={lastCleanupAt} />
        </p>
      )}

      <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
        {CLEANUP_ITEMS.map((item) => {
          const erase = policy[item.key]
          return (
            <li key={item.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{item.label}</p>
                <p className="text-xs text-slate-600">{item.description}</p>
              </div>
              <div
                role="group"
                aria-label={item.label}
                className={cx(SEGMENTED_GROUP, 'shrink-0 self-start sm:self-auto')}
              >
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setChoice(item.key, false)}
                  className={segmentedButtonClass(!erase)}
                >
                  Keep
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setChoice(item.key, true)}
                  className={segmentedButtonClass(erase)}
                >
                  Erase
                </button>
              </div>
            </li>
          )
        })}
      </ul>

      {error && (
        <AlertBanner tone="warning" className="mt-4">
          {error}
        </AlertBanner>
      )}

      {summary && (
        <AlertBanner tone="success" className="mt-4">
          Cleanup complete: {summary.totalDeleted} {summary.totalDeleted === 1 ? 'record' : 'records'} erased (
          {CLEANUP_ITEMS.filter((item) => policy[item.key] || summary.counts[item.key] > 0)
            .map((item) => `${item.label}: ${summary.counts[item.key]}`)
            .join(', ')}
          ).
        </AlertBanner>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onSave} disabled={busy !== null} className="btn btn-primary">
          {busy === 'save' ? 'Saving...' : 'Save preferences'}
        </button>
        <button
          type="button"
          onClick={onRunCleanup}
          disabled={busy !== null || selectedItems.length === 0}
          className="btn btn-danger"
        >
          {busy === 'run' ? 'Running cleanup...' : 'Run cleanup now'}
        </button>
      </div>
    </Panel>
  )
}
