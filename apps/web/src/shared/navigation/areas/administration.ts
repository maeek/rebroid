import { IconLayoutDashboard } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const administrationArea = defineArea({
  access: forAdministrators,
  pages: {
    '/admin': { title: 'administration', nav: true, Icon: IconLayoutDashboard }
  }
})
