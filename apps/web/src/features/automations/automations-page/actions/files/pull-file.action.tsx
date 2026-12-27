import { createTextAction } from '../shared/definition-builders'

export const pullFileAction = createTextAction({
  uses: 'android.pullFile',
  iconKey: 'file-export',
  field: 'path',
  fieldLabel: 'files.source',
  fieldDescription: 'files.pullDescription',
  placeholder: '/sdcard/Download/example.txt…'
})
