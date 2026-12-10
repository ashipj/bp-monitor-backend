// Sends a push to the single registered viewer device. Failures are logged as
// errors (no values), which trip the bp-monitor-error-logs alarm. Never throws.
import type { PushMessage } from '../rules/notifications';
import { getDeviceToken } from './dynamo';
import { sendFcm } from './fcm';
import { errorName, log } from './log';

export async function notifyViewer(msg: PushMessage): Promise<boolean> {
  const type = msg.data.type ?? 'unknown';
  try {
    const token = await getDeviceToken();
    if (!token) {
      log.error('push_failed', { type, reason: 'no_device' });
      return false;
    }
    const result = await sendFcm(token, msg);
    if (!result.ok) {
      log.error('push_failed', { type, reason: result.reason, status: result.status });
      return false;
    }
    return true;
  } catch (err) {
    log.error('push_failed', { type, reason: 'exception', error: errorName(err) });
    return false;
  }
}
