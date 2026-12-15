---
name: "GRGD Eventos — Governo Digital PE"
description: "Clean, trustworthy institutional design system for auto-generated public sector event pages on the Plataforma de Relacionamento do Governo Digital (GRGD)."
---

## Overview

GRGD Eventos is designed for public-sector digital government portals, balancing institutional credibility with modern clarity and effortless scannability. The interface uses a crisp, high-legibility light theme grounded in deep cobalt and navy accents, generous whitespace, and clear visual hierarchy so citizens and public servants can immediately grasp event details, location, and registration actions without visual clutter.

## Colors

The palette is anchored in a deep institutional navy primary (`#0A2558` / `#143A7B`) derived from the Governo Digital identity, paired with cool slate-tinted neutral surfaces (`#F5F7FB` and pure `#FFFFFF` cards) and an ultra-deep institutional navy (`#071A3F`) for the top government bar and hero accents.

- **Primary & Primary Container:** Drives primary CTAs ("Fazer inscrição"), active focus rings, and key interactive highlights.
- **Surface Hierarchy:** Uses subtle tonal contrast between the cool-tinted page canvas (`surface`) and crisp white elevated cards (`surface-container-lowest`), separated by soft `outline-variant` hairlines rather than heavy shadows.
- **Institutional Navy (`gov-navy`):** Reserved for the top Governo de Pernambuco bar and dark hero surfaces, paired with high-contrast white text (`on-gov-navy`).

```yaml
colors:
  gov-navy: "#071A3F"
  on-gov-navy: "#FFFFFF"
  accent-cyan: "#0891B2"
  on-accent-cyan: "#1E1E1E"
  light:
    primary: "#0A2558"
    on-primary: "#FFFFFF"
    primary-container: "#143A7B"
    on-primary-container: "#FFFFFF"
    secondary: "#475C9A"
    on-secondary: "#FFFFFF"
    secondary-container: "#DBE1FF"
    on-secondary-container: "#142C69"
    tertiary: "#943000"
    on-tertiary: "#FFFFFF"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F5F7FB"
    on-background: "#191B24"
    surface: "#F5F7FB"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EFF2FA"
    surface-container: "#E8ECF6"
    surface-container-high: "#E1E6F2"
    on-surface: "#191B24"
    on-surface-variant: "#434655"
    outline: "#737687"
    outline-variant: "#D5DAE6"
  dark:
    primary: "#B4C5FF"
    on-primary: "#002979"
    primary-container: "#155EEF"
    on-primary-container: "#E7EAFF"
    secondary: "#B4C5FF"
    on-secondary: "#142C69"
    secondary-container: "#314683"
    on-secondary-container: "#DBE1FF"
    tertiary: "#FFB59B"
    on-tertiary: "#5B1A00"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#11131B"
    on-background: "#E1E1EE"
    surface: "#11131B"
    surface-container-lowest: "#161822"
    surface-container-low: "#191B24"
    surface-container: "#1D1F28"
    surface-container-high: "#272A33"
    on-surface: "#E1E1EE"
    on-surface-variant: "#C3C6D8"
    outline: "#8D90A1"
    outline-variant: "#323644"
```

## Typography

A clean geometric-sans display and neo-grotesque body pairing ensures strong institutional authority with high legibility across all screen sizes and accessibility zoom levels. **Wix Madefor Display** commands event titles and section headers, **Instrument Sans** handles body copy, metadata, and form controls, and **Red Hat Mono** formats postal codes, timestamps, and structured identifiers.

```yaml
typography:
  display-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 48px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Wix Madefor Display"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-sm:
    fontFamily: "Wix Madefor Display"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Instrument Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

The event page uses a focused, centered single-column editorial container (`max-w-5xl` / `1024px`) for the main narrative, paired with a balanced two-column grid on desktop (`lg:grid-cols-12`) when pairing primary event details with a sticky registration/summary card or location map. All spacing adheres to a strict 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies primarily on tonal surface contrast (`surface` `#F5F7FB` behind `surface-container-lowest` `#FFFFFF` cards) and crisp `1px` `outline-variant` borders. Primary cards carry a subtle, diffused ambient shadow (`0 1px 3px rgba(10, 37, 88, 0.04), 0 8px 24px rgba(10, 37, 88, 0.04)`) without heavy drop shadows or decorative accent stripes.

## Shapes

Cards and hero banners use generous, modern rounded corners (`16px` / `20px`) to soften institutional formality, while buttons, badges, and inputs use crisp `8px`–`12px` radii or full pill shapes (`9999px`) for status chips.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp, purposeful, and understated. Interactive buttons and links respond immediately on hover and focus (`150ms`), while cards and interactive panels settle smoothly. All animations respect `prefers-reduced-motion` and animate only `transform`, `opacity`, and color properties.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Clear, welcoming, and institutional-modern in Brazilian Portuguese. Avoid bureaucratic jargon while preserving official accuracy (e.g., "Agência Estadual de Tecnologia da Informação", "Horário de Recife").
- **Capitalisation:** Sentence case across headings, buttons, and badges (e.g., "Sobre o evento", "Fazer inscrição", "Como chegar").
- **Button and action labels:** Action-oriented verb phrases ("Fazer inscrição", "Abrir no mapa", "Entrar em contato", "Adicionar à agenda").
- **Dates and locations:** Consistent Brazilian Portuguese formatting (`15 de dez. de 2026`, `08:00 às 12:00`, full street address with CEP in monospace or tabular numerals).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
