import { isRecord } from '../../../common/object-record';
export const parseArguments = (value: string) => {
  try {
    const parsed = JSON.parse(value || '{}') as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};
