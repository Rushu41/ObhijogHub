# Obhijughub UX contract

## Authentication

- Citizen registration uses email and a project-specific password. Successful registration creates a one-hour revocable session and routes to onboarding.
- Returning citizens sign in with a generic invalid-credentials error. Suspended accounts receive a clear suspension message and cannot create reports.
- Staff authentication remains password plus TOTP. Citizen and staff sessions are separate server-side records.

## Citizen onboarding

1. Upload one PNG, JPEG, or PDF NID document, maximum 10 MB.
2. Local OCR extracts a possible NID number. The result is never treated as verified without citizen confirmation.
3. The citizen confirms the number and enters name, phone, date of birth, and district.
4. The server enforces a unique keyed NID fingerprint, encrypts profile fields and the document, and marks onboarding complete.

Failures preserve the selected workflow state where safe, explain correction, and never expose another account's identity.

## Reports and enforcement

- Creating a report requires an active citizen session and completed onboarding. Existing case ID/passphrase access remains available for viewing and appeal continuity.
- A reviewer may record one confirmed-false finding per case with an explicit reason and confirmation. Five such findings for the same citizen in the trailing 30 days suspend the account, revoke its sessions, and flag it for legal review.
- Suspension is a platform safety action, not a determination of criminal liability. No automatic police or legal submission occurs.

## Witnesses

- A case owner generates a one-time witness invitation token and shares it outside the platform.
- The witness sees minimal case context, writes their own statement, enters their own contact information, and chooses whether an assigned pilot officer may contact them.
- Reviewers may read submitted statements. Only an assigned officer in an enabled pilot unit may reveal contact details after witness consent; each reveal is audited.

## Canonical UI map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Form | `.work-panel` form system | `apps/web/src/styles.css` | auth / onboarding / case / witness | production build and strict UI audit |
| Select/Listbox | Native HTML select | `premium-ui.json` | platform-owned popup accepted | keyboard/browser inspection |
| Date | Native HTML date input | `premium-ui.json` | platform locale/geometry accepted; date-only storage | browser locale inspection |
| Upload | Native file input | `CitizenOnboarding.tsx`, `CaseWorkspace.tsx` | NID / evidence | type/size failure-path tests |
| Feedback | Inline ARIA status | shared workspace components | error / success / warning | screen-reader semantics and build |
| Buttons | `.primary`, `.secondary`, `.text-button` | `apps/web/src/styles.css` | destructive action uses `.danger` | keyboard/focus inspection |
| Scrollbar | Global CSS baseline | `apps/web/src/theme.css` | document and overflow panels | strict UI audit and browser inspection |

All authorization is enforced by the API. Client visibility is explanatory only.
