import { InstanceAdmissionService } from '../../../instance-admission/instance-admission.service';
import type { MultipartUploadRequest } from '../../../common/http-upload';
import { AndroidAppsRuntimeAccessService } from './android-apps-runtime-access.service';

describe('AndroidAppsRuntimeAccessService admission', () => {
  it('refuses runtime file uploads with the restore conflict once admission closes', async () => {
    const dataFiles = { uploadFile: jest.fn() };
    const downloadFiles = { uploadDownloadFile: jest.fn() };
    const admission = new InstanceAdmissionService();
    const runtime = new AndroidAppsRuntimeAccessService(
      dataFiles as never,
      downloadFiles as never,
      {} as never,
      {} as never,
      admission,
    );
    const request = {} as MultipartUploadRequest;
    await admission.close();
    const restoreConflict = expect.objectContaining({
      response: expect.objectContaining({ code: 'restore_in_progress' }),
    });

    await expect(
      runtime.uploadFile('app-1', request, '/sdcard'),
    ).rejects.toEqual(restoreConflict);
    await expect(runtime.uploadDownloadFile('app-1', request)).rejects.toEqual(
      restoreConflict,
    );

    expect(dataFiles.uploadFile).not.toHaveBeenCalled();
    expect(downloadFiles.uploadDownloadFile).not.toHaveBeenCalled();
  });

  it('passes an admitted upload through to the data volume', async () => {
    const uploaded = { path: '/sdcard/a.txt' };
    const dataFiles = { uploadFile: jest.fn(async () => uploaded) };
    const runtime = new AndroidAppsRuntimeAccessService(
      dataFiles as never,
      {} as never,
      {} as never,
      {} as never,
      new InstanceAdmissionService(),
    );
    const request = {} as MultipartUploadRequest;

    await expect(
      runtime.uploadFile('app-1', request, '/sdcard', true),
    ).resolves.toBe(uploaded);
    expect(dataFiles.uploadFile).toHaveBeenCalledWith(
      'app-1',
      request,
      '/sdcard',
      true,
      undefined,
    );
  });
});
