'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { getBrowserAuthAvailability, updatePasswordClient } from '../../auth-client'
import { Field, PasswordInput } from '../../form'
import { useHydratedFlag } from '@/lib/ui/client-env'
import { AlertBanner } from '@/lib/ui'
import { PASSWORD_POLICY_HINT, formatPasswordFormValidationError, resetPasswordSchema } from '@/lib/validation/user'

export function ResetPasswordForm() {
  const router = useRouter()
  const authAvailability = getBrowserAuthAvailability()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const hydrated = useHydratedFlag()

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Read from the form, not from state: a value autofilled before this island
    // hydrated never reaches React state (see PasswordLoginForm for the full note).
    // Captured BEFORE any await - React nulls currentTarget once the handler yields.
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get('password') ?? '')
    const confirm = String(fields.get('confirm') ?? '')

    if (!authAvailability.ok) {
      setError(authAvailability.message)
      return
    }

    // Same strength rules as in-settings password change (without current_password).
    const parsed = resetPasswordSchema.safeParse({ password, confirm })
    if (!parsed.success) {
      setError(formatPasswordFormValidationError(parsed.error, 'Check your new password and confirmation.'))
      return
    }

    setBusy(true)
    setError(null)

    try {
      await updatePasswordClient(parsed.data.password)
      router.push('/dashboard')
      router.refresh()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update your password.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} method="post" className="space-y-3">
      <Field label="New password" hint={PASSWORD_POLICY_HINT}>
        <PasswordInput
          name="password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          autoComplete="new-password"
        />
      </Field>
      <Field label="Confirm password">
        <PasswordInput name="confirm" required placeholder="Re-enter your new password" autoComplete="new-password" />
      </Field>
      {!authAvailability.ok && <AlertBanner tone="warning">{authAvailability.message}</AlertBanner>}
      {error && <AlertBanner tone="warning">{error}</AlertBanner>}
      <button type="submit" disabled={busy || !hydrated || !authAvailability.ok} className="btn btn-primary w-full">
        {busy ? 'Updating...' : 'Update password'}
      </button>
    </form>
  )
}
