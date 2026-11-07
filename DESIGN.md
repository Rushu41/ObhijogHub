---
version: alpha
colors:
  ink: "#102a3a"
  midnight: "#04181f"
  primary: "#155fcc"
  teal: "#12b8a6"
  aqua: "#7dede2"
  mist: "#f2fbfa"
  paper: "#ffffff"
  danger: "#a92f49"
typography:
  display:
    fontFamily: "Bahnschrift, Aptos Display, Kalpurush, Nirmala UI, sans-serif"
    lineHeight: "1.08"
  body:
    fontFamily: "Aptos, Kalpurush, Nirmala UI, sans-serif"
    lineHeight: "1.65"
  utility:
    fontFamily: "Cascadia Sans, Bahnschrift, Nirmala UI, sans-serif"
rounded:
  control: "8px"
  panel: "18px"
  pill: "999px"
spacing:
  compact: "8px"
  normal: "16px"
  section: "32px"
components:
  button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    typography: "{typography.utility}"
    rounded: "{rounded.control}"
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
  field:
    backgroundColor: "{colors.mist}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
  hero:
    backgroundColor: "{colors.midnight}"
    textColor: "{colors.paper}"
    rounded: "{rounded.panel}"
  status:
    backgroundColor: "{colors.teal}"
    textColor: "{colors.midnight}"
    rounded: "{rounded.pill}"
  highlight:
    backgroundColor: "{colors.aqua}"
    textColor: "{colors.midnight}"
  destructive-button:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
---

# Obhijughub design context

## Overview

Obhijughub uses an “Aurora Vault” identity: a private digital evidence chamber for people documenting online harm. The public landing page may feel cinematic and technologically assured, while product workflows remain quiet and explicit about who controls sensitive information. The Three.js evidence shield and orbiting fragments are the single expressive signature.

## Colors

Deep ocean navy belongs to the public 3D stage. Electric blue carries trusted actions, teal indicates encryption and active protection, and aqua provides the luminous edge. Sea-mist and paper keep long forms readable. Warm color is reserved for genuine warnings and danger states. Status meaning always includes text.

## Typography

Bangla is the default. Display text uses a condensed technical stack led by Bahnschrift for Latin and Kalpurush/Nirmala UI for Bangla. Body copy uses Aptos with Bangla-specific fallbacks and generous line height. Utility text uses Cascadia Sans/Bahnschrift for IDs, hashes, and compact metadata. No remote font provider is used on this identity-sensitive service.

## Layout

Public pages use the established 1280px shell with a contained midnight hero stage and privacy cards that visually bridge into the light product canvas. Authenticated forms use one centered task panel with a readable 780px maximum. Onboarding is a two-stage flow: document extraction, then citizen confirmation. At 850px the hero becomes one column; at 360px controls remain full width without horizontal scrolling.

## Elevation & Depth

Static product surfaces use a cool blue-green border and one low-opacity ocean shadow. Sensitive content does not use translucent glass effects. The 3D hero alone uses luminous depth, volumetric color, orbital motion, and pointer parallax.

## Shapes

Controls use 10–12px radii, work panels 22px, the public hero uses a 34px frame, and status chips use pills. Danger controls keep the same geometry and are separated from safe primary actions.

## Components

`apps/web/src/theme.css` is the canonical runtime token layer (Model B); this file mirrors its accepted semantic values. Forms show visible labels, inline hints, stable busy states, and text errors. Native selects are accepted because platform-owned popups are acceptable. Upload controls state file types and limits before selection. Sensitive values are masked or partially displayed unless the signed-in owner must confirm them.

## Do's and Don'ts

- Do explain why identity or witness information is requested before collecting it.
- Do use Bangla-first, plain action labels.
- Do spend luminous color and 3D motion on the public trust story, then return to quiet paper-like product surfaces.
- Do require explicit confirmation before recording a false-report finding or revealing witness contact.
- Do not place NID numbers in timelines, notifications, analytics, or staff queues.
- Do not imply that account suspension is a criminal finding or that police were contacted automatically.
- Do not spread glassmorphism, neon glow, or decorative 3D into NID, witness, reviewer, or enforcement forms.
