# Authoring and using workflow variables

Reviewed the designers’ Dribbble descriptions and the Make, Zapier, and n8n product guides on December 3, 2026.

## Authoring variables

Make’s example defines a variable named `City`, assigns it the value `Paris`, and selects `City` in a weather lookup. The distinction matters when editing a workflow. An operator can change the city in one place and still recognize its name wherever it is used. Make also lets the operator choose how long a scenario variable lives. [Make scenario variables](https://help.make.com/scenario-variables)

For Rebroid, group each workflow input’s key, type, and required state together. Show a default value for a text input and the existing saved-secret control for a secret input. Use the same key in the step editor so an operator can recognize the declaration they just created. These are run inputs, with their lifetime already defined by the workflow. [Workflow input settings](../../apps/web/src/features/automations/automations-page/editor/workflow-input-settings.tsx)

## Using a value in a step

- **Place the choice at the destination.** Classic Zapier places a plus button in eligible fields. Its selected reference shows the originating step and field. n8n reaches the same destination by letting the author drop an upstream field onto a node parameter, then generates the expression. Both designs let the author select a source by name. [Zapier field entry](https://help.zapier.com/hc/en-us/articles/31709122224653-Enter-data-in-Classic-Zap-fields) · [n8n UI mapper](https://docs.n8n.io/build/work-with-data/reference-data/use-the-ui-mapper.md)
- **Make the scope of selection clear.** Zapier supports combining text and mapped data in one field. In Rebroid a workflow input or step output supplies the **entire field**. Offer a field-local choice such as **Use variable**, show the source and key in place of the literal after selection, and provide an explicit way back to literal entry. A label such as “Insert at cursor” would imply unsupported text interpolation. [Zapier field entry](https://help.zapier.com/hc/en-us/articles/31709122224653-Enter-data-in-Classic-Zap-fields) · [Rebroid field binding](../../apps/web/src/features/automations/automations-page/steps/value-ref/automation-input-bindings.tsx)
- **Keep choices specific.** Group declared inputs separately from prior steps’ outputs, filter for the destination type, and show a secret input by key and type. For example, an assertion’s text field can select a declared secret, while a shell command cannot select that secret. Give references that lose their source an unavailable state with an action to choose a replacement. [Command binding policy](../../packages/automation-core/src/command-registry.ts) · [Rebroid field binding](../../apps/web/src/features/automations/automations-page/steps/value-ref/automation-input-bindings.tsx)

## Dribbble references

- Denis Turbin’s automation builder opens settings for the selected block, including its field mapping, while the workflow stays in view. For Rebroid, this favors opening the value picker next to the active step field and returning there after a selection. [Automation Workflow Builder](https://dribbble.com/shots/27877322-Web-App-Design-Automation-Workflow-Builder)
- Naimur Rahman’s node settings design puts incoming data, configuration, and results side by side. For Rebroid’s narrower step editor, the transferable detail is showing the source beside each option. “Workflow inputs → city” and “Read settings → value” communicate where two similar choices come from inside a single picker. [Workflow Automation Node Settings](https://dribbble.com/shots/27902443-Workflow-Automation-Node-Settings-UI-Input-Settings-Output)
