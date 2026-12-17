# Lifecycle and resource controls

## References

- Google Cloud’s Compute Engine console lets operators drag the Cores and Memory sliders or enter values directly when configuring a custom VM. It also updates an estimated cost as those values change. The public documentation describes the interaction. The authenticated console layout was unavailable for inspection. [Google Cloud custom machine types](https://docs.cloud.google.com/compute/docs/instances/creating-instance-with-custom-machine-type)
- Dima Groshev’s price-range design on Dribbble places its comparison figure above the slider and its precise numeric fields below it. The design shows how a narrow form can give a slider its own row while keeping context and direct entry visible. [Day 034 — Price Range](https://dribbble.com/shots/19293145-Day-034-Price-Range-100-days-UI-challenge)
- Fazza Dwi Riandy’s private-cloud concept keeps provisioning feedback in a summary outside the configuration controls. Its storage form pairs a size slider with live feedback in that summary. [Frog VE](https://dribbble.com/shots/27285402-Private-Cloud-Environment-Panel-Frog-VE)

## Application to Rebroid

- Keep both ways to set RAM and CPU limits. On a narrow form, place the number and its unit above a full-width slider, with the two bounds aligned to the track. Preserve a clear label for both the numeric input and the slider. [Resource fields](../../apps/web/src/features/applications/components/app-resource-limit-fields.tsx) · [Web design system](../web-design-system.md#responsive-behavior-and-accessibility)
- Give each host total room to wrap in the field’s supporting text and keep it available in the numeric input’s accessible description. A host total describes physical capacity, while the slider end describes the highest selectable app limit. Each needs its own label and placement. [Host totals](../../apps/web/src/shared/ui/platform/host-resource-total.tsx) · [Resource fields](../../apps/web/src/features/applications/components/app-resource-limit-fields.tsx)
- Keep the timeout as one numeric input with a seconds unit and visible help explaining that `-1` keeps the app running. [Timeout field](../../apps/web/src/features/applications/components/app-inactivity-timeout-field.tsx)
