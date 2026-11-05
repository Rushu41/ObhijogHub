---
version: alpha
colors:
  ink: "#073c43"
  teal: "#086b70"
  tealDark: "#034c52"
  mist: "#f4f9f8"
  paper: "#ffffff"
  gold: "#d59b2d"
  danger: "#9c2721"
typography:
  display:
    fontFamily: "Noto Sans Bengali, Hind Siliguri, Segoe UI, sans-serif"
    lineHeight: "1.17"
  body:
    fontFamily: "Noto Sans Bengali, Hind Siliguri, Segoe UI, sans-serif"
    lineHeight: "1.7"
  utility:
    fontFamily: "Segoe UI, Noto Sans Bengali, sans-serif"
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
    radius: "10px"
  panel:
    radius: "18px"
  field:
    radius: "8px"
---

# Obhijughub design context

## Overview

Obhijughub should feel like a private case folder in a calm support office: trustworthy, quiet, and explicit about who controls sensitive information. The product register leads on task clarity; the Three.js shield is the single expressive signature and stays on the public landing page. Identity, witness, and enforcement screens remain restrained.

## Colors

Deep teal carries trusted actions and headings. Mist and paper keep long forms readable. Gold marks attention and progress without implying danger. Danger red is reserved for confirmed errors, account suspension, and high-risk enforcement actions. Status meaning always includes text.

## Typography

Bangla is the default. Bengali-capable system fallbacks receive generous line height. Display type is used only for public and section headings; utility text covers IDs, hashes, and compact metadata.

## Layout

Public pages use the established 1280px shell. Authenticated forms use one centered task panel with a readable 780px maximum. Onboarding is a two-stage flow: document extraction, then citizen confirmation. At 850px the layout becomes one column; at 360px controls remain full width without horizontal scrolling.

## Elevation & Depth

Static product surfaces use a light border and one low-opacity shadow. Sensitive content does not use glass effects. The 3D hero is the only deep visual treatment.

## Shapes

Controls use 8–10px radii, work panels 18px, and status chips use pills. Danger controls keep the same geometry and are separated from safe primary actions.

## Components

Forms show visible labels, inline hints, stable busy states, and text errors. Native selects are accepted because platform-owned popups are acceptable. Upload controls state file types and limits before selection. Sensitive values are masked or partially displayed unless the signed-in owner must confirm them.

## Do's and Don'ts

- Do explain why identity or witness information is requested before collecting it.
- Do use Bangla-first, plain action labels.
- Do require explicit confirmation before recording a false-report finding or revealing witness contact.
- Do not place NID numbers in timelines, notifications, analytics, or staff queues.
- Do not imply that account suspension is a criminal finding or that police were contacted automatically.
