import 'server-only'
import { ERROR_CODES, type ErrorCode } from '@/lib/api/error-codes'
import { setupCodeValid } from '@/lib/auth/setup-code'
import type { RegisterInput } from '@/lib/validation/user'
import {
  bindAuthUserToProfile,
  selectProfileIdByAuthUserId,
  selectRegistrationFields,
  type RegistrationFieldsRow,
} from '@/lib/data/profiles'
import { notifyAccountActivated } from './activation-notice'
import { createAuthUser, deleteAuthUser } from '@/lib/data/auth-accounts'
import { recordConsentAcceptance } from '@/lib/services/consents'
import { requiresGuardianConsent } from '@/lib/auth/minor'
import { logError } from '@/lib/observability/log'

/** Unauthenticated bootstrap: an allowlisted profile claiming its login. */

export type RegistrationTarget = RegistrationFieldsRow

export async function cleanupUnboundAuthSessionUser(authUserId: string): Promise<void> {
  const boundProfileId = await selectProfileIdByAuthUserId(authUserId)
  if (boundProfileId) return
  await deleteAuthUser(authUserId).catch((cleanupError) =>
    logError('auth.callback.deleteUnboundAuthUser', cleanupError, { authUserId }),
  )
}

/** Fields needed to validate a self-registration, by normalized email.
 *  Registration is unauthenticated bootstrap (rate-limited, uniform errors) -
 *  it keeps its own shape rather than taking an actor. */
async function getRegistrationTarget(email: string): Promise<RegistrationTarget | null> {
  return selectRegistrationFields(email)
}

/** Binds a freshly-created auth user to the profile and consumes the setup code.
 *
 *  Returns false when the invite is no longer the one that was validated - a concurrent
 *  claim took it, an admin revoked it, or its code was reissued - between the checks above
 *  and this write. The hash is passed through so the write can assert it, because the
 *  checks and the bind are separate statements and nothing holds the row in between. */
async function bindPasswordAccount(profileId: string, authUserId: string, setupCodeHash: string): Promise<boolean> {
  return bindAuthUserToProfile(profileId, authUserId, setupCodeHash)
}

export type RegisterResult = { ok: true } | { error: string; code: ErrorCode }

/** Completes unauthenticated password registration for an allowlisted profile.
 *  Validation/rate limiting stay at the action boundary; profile lookup, auth
 *  creation, race handling, and bootstrap binding belong to the user domain.
 *
 *  Every rejection returns the SAME message, so this can't be used to probe which
 *  emails are allowlisted. */
export async function completePasswordRegistration(input: RegisterInput): Promise<RegisterResult> {
  const invalid = {
    error: "That email or code isn't valid, or the account is already set up.",
    code: ERROR_CODES.invalidInput,
  } as const
  const target = await getRegistrationTarget(input.email)
  if (!target || target.status !== 'pending' || target.auth_user_id) return invalid
  // Hoisted so the non-null hash survives into the bind below, which asserts it. setupCodeValid
  // already rejects a null hash, so the extra test changes no behaviour - it makes the
  // guarantee visible to the type system rather than leaving the bind to assert it blindly.
  const codeHash = target.setup_code_hash
  if (!codeHash || !setupCodeValid(input.code, codeHash, target.setup_code_expires_at)) return invalid

  // Nobody gets an account without accepting the policies. Checked BEFORE creating the auth
  // account so a refusal leaves no orphan login behind. A distinct (non-uniform) message: this
  // is a genuine "what to do next", not a probe vector - it only fires once the email and code
  // have already validated.
  if (!input.policies_accepted) {
    return {
      error: 'Please agree to the Terms of Use and Privacy Policy to set up your account.',
      code: ERROR_CODES.invalidInput,
    }
  }
  // Whether that tick ALSO counts as guardian consent is decided HERE, never by the form: the
  // form cannot know who is registering, and the box is worded to cover the under-18 case
  // precisely so this decision can be made on the server (ADR-0009).
  const needsGuardian = requiresGuardianConsent(target)

  const created = await createAuthUser(input.email, input.password)
  if (!created) {
    return {
      error: 'Could not create your account. Please try again.',
      code: ERROR_CODES.internalError,
    }
  }

  let bound: boolean
  try {
    bound = await bindPasswordAccount(target.id, created.id, codeHash)
  } catch (error) {
    // The login exists but could not be bound. Left behind, its email is taken at the identity
    // provider, so every retry of this registration would be refused. Undo it, then fail.
    await deleteAuthUser(created.id).catch((cleanupError) =>
      logError('registration.deleteUnboundAuthUser', cleanupError, { profileId: target.id }),
    )
    throw error
  }
  if (!bound) {
    // Someone else claimed this profile between our check and our bind - undo the
    // login we just created so it can't linger unattached to any profile.
    try {
      await deleteAuthUser(created.id)
    } catch (cleanupError) {
      logError('registration.deleteUnboundAuthUser', cleanupError, { profileId: target.id })
      return {
        error: 'Could not finish setting up your account. Please try again.',
        code: ERROR_CODES.internalError,
      }
    }
    return {
      error: 'This account was just set up by someone else.',
      code: ERROR_CODES.invalidInput,
    }
  }

  // Record acceptance of the current Terms + Privacy Policy versions - the append-only
  // consent trail the privacy policy promises. Completing setup here is the acceptance
  // (the register form states it). Best-effort: the account is already bound, so a
  // consent-write hiccup must not fail registration - log it for follow-up instead.
  await recordConsentAcceptance(target.id, { guardianConsent: needsGuardian }).catch((e) =>
    console.error(`registration: consent record failed for profile ${target.id}`, e),
  )
  // The account is live now; tell the people who manage accounts, since nothing else does.
  await notifyAccountActivated(target.id)
  return { ok: true }
}
