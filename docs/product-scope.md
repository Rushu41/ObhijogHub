# Product scope

Obhijughub helps a person in Bangladesh document online harassment and retain control of their identity. `OvijogHub_FR_NFR_Report.pdf` in the user's Downloads folder defines the product. `Nirapod_Report_Full_Project_Overview.pdf` supplies reusable engineering patterns where consistent with this scope.

## Privacy modes

1. **Anonymous:** no account or structured identity fields; case ID plus unrecoverable six-word passphrase. This alone does not initiate a formal case.
2. **Confidential:** phone OTP, encrypted identity, and case-specific consent before officer disclosure.
3. **Verified:** phone OTP and name; representative authorisation is a future workflow.

## Implemented local slice

Anonymous submission and tracking, development OTP upgrade, encrypted identity foundation, staff MFA and sessions, Bangla/English web shell, and static emergency information. The web app does not yet offer the identity-upgrade UI.

## Out of scope for the current slice

Evidence upload, extension capture, AI classification, reviewer decisions, police operations, legal drafts, report packs, and notifications. These remain planned work; the app must not imply they are active. No NID collection, public accusation pages, face recognition, automatic platform submission, or live police integration are planned for the MVP.

## Unresolved product decisions

- Legal rules need a signed-off Bangladesh legal source and reviewer.
- The remaining 5 labels in the proposed 16-type abuse taxonomy are unspecified.
- Police partner, consent wording, retention authority, and district support directory need owner approval.
- A real phone OTP provider and privacy review are required before Level 2/3 can be used outside a development demo.
