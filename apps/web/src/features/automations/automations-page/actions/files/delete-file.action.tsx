import { createTextAction } from '../shared/definition-builders'

export const deleteFileAction = createTextAction({
  uses: 'android.deleteFile',
  iconKey: 'trash',
  field: 'path',
  fieldLabel: 'fields.androidFilePath',
  fieldDescription: 'files.deleteDescription',
  placeholder: '/sdcard/Download/example.txt…'
})
