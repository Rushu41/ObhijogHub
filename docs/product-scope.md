# Product scope

Obhijughub helps a person in Bangladesh document online harassment and retain control of their identity. `OvijogHub_FR_NFR_Report.pdf` in the user's Downloads folder defines the product. `Nirapod_Report_Full_Project_Overview.pdf` supplies reusable engineering patterns where consistent with this scope.

## Privacy modes

1. **Legacy anonymous:** case ID plus unrecoverable six-word passphrase; new creation is disabled by default.
2. **Confidential:** registered citizen with encrypted contact/profile data and case-specific consent before officer disclosure.
3. **Verified:** first-login NID document and citizen-confirmed OCR candidate; NID is never disclosed through the case workflow.

## Implemented local slice

Citizen registration/login, mandatory first-login NID onboarding, local OCR, encrypted identity/document storage, unique keyed NID fingerprint, report tracking, evidence, witnesses, reviewer workflow, staff MFA, consent, draft/PDF generation, and the feature-flagged police pilot. Five separate reviewer-confirmed intentional false-report findings in a rolling 30 days suspend the citizen account, revoke sessions, and flag legal review; this is not an automatic finding of guilt or police report.

## Out of scope for the current slice

Public accusation pages, face recognition, automatic platform/police submission, and live police integration remain out of scope. Production identity storage, legal approval, rate limiting, real OTP, malware scanning, retention/appeal policy, and security review remain release blockers.

## Unresolved product decisions

- Legal rules need a signed-off Bangladesh legal source and reviewer.
- The remaining 5 labels in the proposed 16-type abuse taxonomy are unspecified.
- Police partner, consent wording, retention authority, and district support directory need owner approval.
- A real phone OTP provider and privacy review are required before Level 2/3 can be used outside a development demo.
