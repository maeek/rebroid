import 'server-only'
import type { NamedAction } from '../named-actions'
import type { StepFieldFact, WorkflowFacet } from '../operation'

/** A disk is named by its storage and its own name, which a workflow writes as a whole. */
const recipe: Record<string, StepFieldFact> = { 'recipe.disk': 'written', 'recipe.cdrom': 'written' }

/** The address of a chat or a topic lets anybody who has it write there. */
const messageTarget: Record<string, StepFieldFact> = {
  target: 'plain',
  'target.chatId': 'plain',
  'target.url': 'secret',
  'target.token': 'secret',
  'target.botToken': 'secret',
  'target.authorization': 'secret'
}

/** Facts about steps whose operations do not say them in `workflow` themselves. */
const facts: Readonly<Record<string, WorkflowFacet>> = {
  'phone.listCandidates': { not: 'helps-writing' },
  'phone.checkAddress': { not: 'helps-writing' },
  'phone.pair': { not: 'needs-a-person' },
  'phone.add': { not: 'needs-a-person' },
  'phone.verify': { not: 'needs-a-person' },
  'phone.enterCode': { not: 'needs-a-person' },
  'phone.instructions': { not: 'needs-a-person' },
  'phone.disconnect': { heldMachine: 'ends' },
  'phone.remember': { rare: true, fields: { attachmentId: 'plain' } },
  'phone.forget': { heldMachine: 'ends' },
  'apk.createUpload': { not: 'answers-a-secret' },
  'apk.review': { lists: { items: 'apk' } },
  'apk.list': { lists: { items: 'apk' } },
  'vm.getCreateOptions': { not: 'helps-writing' },
  'vm.planImport': { not: 'helps-writing' },
  'vm.getRemovalPlan': { not: 'helps-writing' },
  'vm.previewXml': { not: 'helps-writing' },
  'vm.create': {
    done: 'at-once',
    creates: {
      output: 'machine',
      undo: { uses: 'rebroid.vm.delete', field: 'machine', with: { disks: 'own', forceOff: true } }
    },
    fields: recipe
  },
  'vm.import': {
    done: 'at-once',
    creates: {
      output: 'machine',
      undo: { uses: 'rebroid.vm.delete', field: 'machine', with: { disks: 'own', forceOff: true } }
    }
  },
  'vm.createFromTemplate': {
    done: 'at-once',
    creates: {
      output: 'machine',
      undo: { uses: 'rebroid.vm.delete', field: 'machine', with: { disks: 'own', forceOff: true } }
    }
  },
  'vm.createTemplate': {
    done: 'at-once',
    creates: { output: 'template', undo: { uses: 'rebroid.vm.deleteTemplate', field: 'template', with: {} } },
    fields: recipe
  },
  'vm.updateTemplate': { fields: recipe },
  'vm.delete': { heldMachine: 'ends' },
  'vm.listOwners': { lists: { items: 'user' } },
  'alertDestination.create': {
    done: 'at-once',
    creates: {
      output: 'destination',
      undo: { uses: 'rebroid.alertDestination.delete', field: 'destination', with: {} }
    },
    fields: messageTarget
  },
  'alertDestination.update': { fields: messageTarget }
}

export const workflowFactsOf = ({ name, workflow }: NamedAction) => workflow ?? facts[name]
