# Responsive implementation

Choose breakpoints where the content fails. Document what changes in layout, reading order, type and image crop on each side of the breakpoint. Keep DOM and keyboard order meaningful.

| Viewport | Review |
| --- | --- |
| 1440 × 900 | Main focal point, maximum line length, large image quality and edge alignment |
| 768 × 1024 | Navigation fit, column changes, portrait media and tap access |
| 390 × 844 | First action, menu, image focal point, form controls and sticky elements |
| 320px wide and 200% zoom | Text wrapping, reflow, focused controls and clipping |

The first three sizes are automatic capture targets. Check the last row manually and drag through intermediate widths. Test a pixel either side of each breakpoint.

## Stress test every route

1. Double a headline, use a long business name and test an empty collection. Check long URLs and large prices. Restore the intended copy afterwards.
2. Check the primary journey with touch and keyboard. Aim for 44px touch targets and adequate spacing. Provide equivalent actions for hover and drag.
3. Open the menu, rotate the viewport and close it. Check focus and scroll restoration. Open a form with the on-screen keyboard and confirm the submit button is reachable.
4. Allow local scrolling for wide tables with a clear affordance. Fix the actual offending element when the page overflows. Avoid hiding overflow on the entire page.
5. Inspect the direct preview as well as the scaled inspector. Confirm the layout on a physical device when available. Report emulation and real-device results separately.
