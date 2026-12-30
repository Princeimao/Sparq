# Workspace design

## Layout

Use the shared paper background, typography, colors and focus styles in [workspace.css](components/workspace.css). Newsreader sets headings and DM Sans sets controls, labels and data. The font files and licenses live in [public/type](public/type).

Services, customers and connections each have a different reading order. A service puts duration, availability of providers and price next to the booking action. A customer row leads to a profile. Connections group apps by the job they do, with status beside the name and controls on the right. Retain that order when the layout wraps.

For creation and connection setup, use [StudioEditor](components/StudioEditor.tsx). Keep the fields on the page background. Completed steps take the user back without clearing their draft. The photo field accepts a file picker or a drop. Leave space for validation and upload feedback.

[WorkspaceClock](components/WorkspaceClock.tsx) uses the business time zone with a device fallback. The dashboard and editor switch to the indigo landscape from 18:00 through 05:59. The clock checks every minute and when the tab becomes visible. The interface keeps the same contrast at night.

## Interaction

- Keep a button or keyboard path for every drag action. The agenda has week arrows. Month cells accept the arrow keys. With Block dates active, two selections define the range and selecting a date twice blocks one day.
- Reserve the space for date selection feedback. Moving the grid after pointer capture changes the date under the pointer.
- The segments respond to taps, dragging from the selected segment, arrow keys, Home and End. Keep external changes such as saving a closure behind an explicit action.
- Respect reduced motion. Selection, status and errors must remain visible with motion disabled.

## Scheduling

All-day entries use inclusive local dates in the request. The server persists the interval through the next local midnight, excluding that endpoint. A closure with both owner IDs empty applies to the business. A request for this scope must explicitly send `everyone: true`. Existing active bookings must be moved or cancelled before a conflicting closure can be saved.

## References

- [Paul Hudson’s SwiftUI Pro skill](https://github.com/twostraws/SwiftUI-Agent-Skill/tree/main/swiftui-pro/references) informed the shared style values, adaptive layouts and reduced-motion treatment.
- [W3C date picker example](https://github.com/w3c/aria-practices/blob/main/content/patterns/dialog-modal/examples/datepicker-dialog.html) informed calendar keyboard movement and focus.
- [Motion drag controls](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/gestures/drag/use-drag-controls.ts) informed drag initiation and touch handling.
