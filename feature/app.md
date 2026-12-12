# The app, screen by screen

Site Visit Copilot turns an address, site photos and conversations into a reviewed Reonic checklist. Open any gallery screenshot to view it full size.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../docs/media/app/hub.png">
    <source media="(prefers-color-scheme: dark)" srcset="../docs/media/app/tour-dark.gif">
    <img src="../docs/media/app/tour.gif" width="280" alt="App tour showing the 3D hub, address measurements, a photo retake with Lena, an electrical alert, the flagged photo, review, customer follow-up, and engineer handoff.">
  </picture>
</p>

[Start a visit](#start-a-visit) · [The six sections](#the-six-sections) · [Capture](#capture-and-lena) · [Review and hand off](#review-and-hand-off) · [Desktop and phone](#desktop-and-phone) · [One status language](#one-status-language) · [Beyond the main app](#beyond-the-main-app)

> Screens show the offline demo with fixture photos and the example house (geometry © LDBV, CC BY 4.0).

## Start a visit

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/projects.png"><img src="../docs/media/app/projects.png" width="230" alt="Projects screen"></a><br><b>Projects</b><br><sub>See each visit’s address, type, progress and review status.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/create.png"><img src="../docs/media/app/create.png" width="230" alt="Create a visit screen"></a><br><b>Create a visit</b><br><sub>Name the customer and pick <b>Solar PV</b>, <b>Heat Pump</b> or both.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/hub.png"><img src="../docs/media/app/hub.png" width="230" alt="Visit hub screen"></a><br><b>Visit hub</b><br><sub>See the 3D property, checklist progress, camera and Lena.</sub></td>
</tr>
</table>

## The six sections

The hub lists the sections that apply to the visit type in a recommended order. You can open any section. A link such as `#/visit/<id>/electrical` reopens the visit directly at that section. [Address measurements and map findings](../docs/media/app/address-maps.png)

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/address.png"><img src="../docs/media/app/address.png" width="230" alt="1 · Address screen"></a><br><b>1 · Address</b><br><sub>Pin the property and see map findings and alerts.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/customer.png"><img src="../docs/media/app/customer.png" width="230" alt="2 · Customer requirements screen"></a><br><b>2 · Customer requirements</b><br><sub>System size, timing, competing offers and customer wishes.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/roof.png"><img src="../docs/media/app/roof.png" width="230" alt="3 · Roof and existing solar screen"></a><br><b>3 · Roof and existing solar</b><br><sub>Review photo estimates for tile type, moss and roof condition.</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/electrical.png"><img src="../docs/media/app/electrical.png" width="230" alt="4 · Electrical and grid screen"></a><br><b>4 · Electrical and grid</b><br><sub>Check meter readings, cabinet warnings and photo retakes.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/heating.png"><img src="../docs/media/app/heating.png" width="230" alt="5 · Heating and hot water screen"></a><br><b>5 · Heating and hot water</b><br><sub>Review existing equipment and hot-water supply.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/placement.png"><img src="../docs/media/app/placement.png" width="230" alt="6 · Heat pump placement screen"></a><br><b>6 · Heat pump placement</b><br><sub>Check neighbour distance, access and outdoor placement.</sub></td>
</tr>
</table>

## Capture and Lena

Photos, voice notes and transcripts go through the same analysis pipeline. The sorter routes images, then the specialist agents interpret the available evidence in parallel. Suggestions below <b>0.70</b> confidence require a person to enter or select the answer.

Lena accepts spoken and typed notes. **Simulate a visit** runs the guided flow with sample photos. [Lena’s guided workflow](../docs/LENA_SITE_GUIDE.md)

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/capture.png"><img src="../docs/media/app/capture.png" width="230" alt="Capture screen"></a><br><b>Capture</b><br><sub>Take a photo, upload one, add a note or try an offline sample.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/lena.png"><img src="../docs/media/app/lena.png" width="230" alt="Lena, the guide screen"></a><br><b>Lena, the guide</b><br><sub>Get photo and retake guidance in English or German.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/lena-review.png"><img src="../docs/media/app/lena-review.png" width="230" alt="Lena reviews screen"></a><br><b>Lena reviews</b><br><sub>Confirm shown findings or say which field to correct.</sub></td>
</tr>
</table>

## Review and hand off

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/review.png"><img src="../docs/media/app/review.png" width="230" alt="Review queue screen"></a><br><b>Review queue</b><br><sub>Confirm shown findings at the top of their section or defer them.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/flagged-photo.png"><img src="../docs/media/app/flagged-photo.png" width="230" alt="Flagged photo showing a thumb covering the meter display"></a><br><b>Evidence</b><br><sub>Open the photo behind a flag or retake request.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/followup.png"><img src="../docs/media/app/followup.png" width="230" alt="Customer follow-up screen"></a><br><b>Customer follow-up</b><br><sub>Choose Lena’s questions. Customer answers return in blue for review.</sub></td>
</tr>
</table>

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/export.png"><img src="../docs/media/app/export.png" width="230" alt="Engineer handoff screen"></a><br><b>Engineer handoff</b><br><sub>Review open items, then copy or download the Reonic JSON.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/actions.png"><img src="../docs/media/app/actions.png" width="230" alt="Visit actions screen"></a><br><b>Visit actions</b><br><sub>Check progress, follow up, export JSON or submit the visit.</sub></td>
<td align="center" valign="top" width="33%"><a href="../docs/media/app/settings.png"><img src="../docs/media/app/settings.png" width="230" alt="Visit settings screen"></a><br><b>Visit settings</b><br><sub>Edit customer details or change the visit type to update the checklist.</sub></td>
</tr>
</table>

**Submit visit** saves a snapshot. Missing required answers, open conflicts and unacknowledged critical alerts show up as open items. The export counts AI estimates separately from human-verified answers.

## Desktop and phone

On a desktop browser the app opens inside an interactive iPhone frame. The <b>UI Kit</b> button shows the design tokens and components, and the QR button pairs a real phone over Wi-Fi or USB tethering.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../docs/media/app/desktop-preview-dark.png">
    <img src="../docs/media/app/desktop-preview.png" width="760" alt="The desktop preview shows the app inside an iPhone frame, with UI Kit and phone pairing controls beside it.">
  </picture>
</p>

## One status language

<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../docs/media/app/status-legend-mobile-dark.png">
    <source media="(max-width: 600px) and (prefers-color-scheme: light)" srcset="../docs/media/app/status-legend-mobile-light.png">
    <source media="(prefers-color-scheme: dark)" srcset="../docs/media/app/status-legend-dark.png">
    <img src="../docs/media/app/status-legend.png" width="640" alt="Checklist and photo statuses include To do, AI estimate, Confirmed, Conflict and Needs a retake.">
  </picture>
</p>

- **AI estimate** (amber) marks a suggested answer. **Confirmed** and **corrected** (green) mark human-verified answers.
- **Conflict** (red) means two sources disagree. The field stays empty and the candidates sit side by side. [Hot-water conflict example](../eval/cases/case_03_hot_water_conflict/)
- Evidence can be a photo with a marked region, a transcript quote or a map source.

## Beyond the main app

- **Agent Lab** shows sorter output, photo regions, electrical rules and resulting answers. Run `python -m copilot.lab`.
- **Guided electrical capture** runs the electrical agent in a step-by-step capture flow. Serve `copilot.guided.api:app`.
- **Maps viewer** opens the standalone address dossier and 3D roof view. Run `python -m uvicorn main:app`.
- **Roof tile proof of concept** has its own classifier UI. [Roof tile project](../roof_tiles_classifications/README.md)
- **Voice sandbox** is a Streamlit demo for voice and house walkthroughs. [Voice demo](../app/voice_demo.py)

[Back to the README](../README.md) · [Run it locally](../README.md#quick-start) · [Design system](../frontend/DESIGN_SYSTEM.md)
