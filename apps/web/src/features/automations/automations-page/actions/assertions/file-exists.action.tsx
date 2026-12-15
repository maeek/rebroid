import { createTextAction } from '../shared/definition-builders'

export const assertFileExistsAction = createTextAction({
  uses: 'assert.fileExists',
  category: 'Assertions',
  iconKey: 'file-check',
  field: 'path',
  fieldLabel: 'fields.androidFilePath',
  fieldDescription: 'assertions.fileDescription',
  placeholder: '/sdcard/Download/example.txt…'
})
