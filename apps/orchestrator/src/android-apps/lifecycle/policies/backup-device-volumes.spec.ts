import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { backupDeviceVolumes } from './backup-device-volumes';

const app = {
  id: '98a530d6-1b2c-4e5f-8a9b-0c1d2e3f4a5b',
  networkName: 'rebroid-net-98a530d61b2c',
  volumeName: 'rebroid-data-98a530d61b2c-default',
  profileMode: ApplicationProfileMode.Persistent,
  profileName: null,
  savedProfilesJson: JSON.stringify([
    { mode: 'persistent', name: 'default' },
    { mode: 'persistent', name: 'Work' },
    { mode: 'persistent', name: 'work' },
    { mode: 'temporary', name: 'scratch' },
  ]),
};

describe('backupDeviceVolumes', () => {
  it('lists each persistent volume once with the profiles it serves', () => {
    expect(backupDeviceVolumes(app, 'other-prefix')).toEqual([
      {
        volumeName: 'rebroid-data-98a530d61b2c-default',
        profiles: ['default'],
        active: true,
      },
      {
        volumeName: 'rebroid-data-98a530d61b2c-work',
        profiles: ['Work', 'work'],
        active: false,
      },
    ]);
  });

  it('leaves out the temporary volume of a device running a temporary profile', () => {
    expect(
      backupDeviceVolumes(
        {
          ...app,
          profileMode: ApplicationProfileMode.Temporary,
          profileName: 'scratch',
          volumeName: 'rebroid-data-98a530d61b2c-scratch',
          savedProfilesJson: JSON.stringify([
            { mode: 'temporary', name: 'scratch' },
            { mode: 'persistent', name: 'default' },
          ]),
        },
        'rebroid',
      ),
    ).toEqual([
      {
        volumeName: 'rebroid-data-98a530d61b2c-default',
        profiles: ['default'],
        active: false,
      },
    ]);
  });
});
